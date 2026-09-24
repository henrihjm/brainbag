//! The note model and parser — files are the source of truth.
//!
//! The engine reads plain Markdown the way basic-memory writes it and Henri
//! edits it: YAML frontmatter between `---` fences, then a free-form body.
//!
//! Byte preservation is the contract: the engine owns only the body, which a
//! later accept step may wrap in `[[wikilinks]]`. Everything above the body —
//! fences, YAML, comments, unknown keys, whatever line endings — passes
//! through untouched. The stored `permalink` is authoritative and is never
//! re-derived or rewritten (the repo's `AGENTS.md` and the upstream docs
//! disagree on derivation; reading what is stored sidesteps the dispute).
//! The pattern follows the byte-preserving frontmatter engine proven in
//! `src-tauri/src/frontmatter.rs` (PR #20), duplicated per that file's own
//! precedent rather than shared across crates.
//!
//! A file without a closing fence is treated as having no frontmatter at all
//! (the whole file is body), matching CommonMark frontmatter conventions.

use serde::{Deserialize, Serialize};

use super::NoteRef;

/// A raw note as it lives on disk, split at the body boundary.
///
/// `head` holds every byte above the body — open fence, frontmatter text,
/// closing fence, exactly as on disk, with whatever line endings the file
/// uses — so [`RawNote::render`] is byte-exact even for CRLF files. A note
/// without frontmatter has an empty `head`.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct RawNote {
    /// Every byte above the body, never rewritten by the engine.
    pub head: String,
    /// The exact bytes below the closing fence — the body the engine may edit.
    pub body: String,
    /// The frontmatter YAML text between the fences (newline-terminated when
    /// non-empty), `None` when the file has no frontmatter block.
    pub frontmatter: Option<String>,
}

impl RawNote {
    /// Reassemble the file with `body` below the original head bytes.
    ///
    /// The head passes through byte-for-byte: an accepted link wrap touches
    /// the body and nothing else, whatever frontmatter it sat under.
    pub fn render(&self, body: &str) -> String {
        format!("{}{body}", self.head)
    }
}

/// A file split into head and body. Either side may be empty; a file that
/// does not start with a `---` fence has no frontmatter.
pub fn split(raw: &str) -> RawNote {
    let not_frontmatter = || RawNote {
        head: String::new(),
        body: raw.to_string(),
        frontmatter: None,
    };
    let Some(open_nl) = raw.find('\n') else {
        return not_frontmatter();
    };
    if raw[..open_nl].trim_end() != "---" {
        return not_frontmatter();
    }

    let mut cursor = open_nl + 1;
    while cursor < raw.len() {
        let end = line_end(raw, cursor);
        if raw[cursor..end].trim_end() == "---" {
            return RawNote {
                // Everything through the closing fence's own newline.
                head: raw[..end].to_string(),
                // `line_end` already points past the fence's newline.
                body: raw.get(end..).unwrap_or("").to_string(),
                frontmatter: Some(raw[open_nl + 1..cursor].to_string()),
            };
        }
        cursor = end;
    }
    not_frontmatter()
}

/// The frontmatter fields the engine reads, extracted from the YAML text.
///
/// These are views over the stored bytes, never re-serialized: a field that
/// is missing, null, or a non-string scalar stays `None` and the filename
/// stem covers it downstream. The lint contract owns typing violations; the
/// suggester only needs identities.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Frontmatter {
    /// Stored `title`, if the frontmatter holds one.
    pub title: Option<String>,
    /// Stored `permalink`, if the frontmatter holds one.
    pub permalink: Option<String>,
}

/// One `- [category] content` observation line in the body.
///
/// Tags and context stay embedded in `content` — the grammar is
/// `- [category] content #tags (optional context)`, and nothing downstream
/// needs them split. Checkbox and timestamp-shaped brackets are excluded
/// (upstream parser rules), as are lines inside fenced code blocks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Observation {
    pub category: String,
    pub content: String,
}

/// A parsed note: identity plus parsed views over bytes the engine will not
/// touch until an accept wraps a span.
#[derive(Debug, Clone, PartialEq)]
pub struct Note {
    /// Path relative to the store root, `/`-separated, so identities survive
    /// the store's git-sync across machines (`~` differs, relative paths do not).
    pub path: String,
    pub raw: RawNote,
    pub frontmatter: Frontmatter,
    pub observations: Vec<Observation>,
}

impl Note {
    /// The engine identity for this note: stored `title` and `permalink`,
    /// with the filename stem as the fallback for either. The stored values
    /// are authoritative; the stem is a fallback identity, never a rewrite.
    pub fn reference(&self) -> NoteRef {
        let stem = filename_stem(&self.path);
        NoteRef {
            path: self.path.clone(),
            title: self
                .frontmatter
                .title
                .clone()
                .unwrap_or_else(|| stem.clone()),
            permalink: self.frontmatter.permalink.clone().unwrap_or(stem),
        }
    }
}

/// Parse a note: split frontmatter from body, extract the identity fields,
/// and collect observations. `path` is the store-relative path.
///
/// Invalid frontmatter YAML is a loud error, never a silently skipped note:
/// a note the engine cannot read would quietly drop candidates and matches,
/// which is the failure mode this engine exists to avoid.
pub fn parse(path: &str, raw: &str) -> Result<Note, ParseError> {
    let raw_note = split(raw);
    let frontmatter = match &raw_note.frontmatter {
        Some(fm) => parse_frontmatter(fm)?,
        None => Frontmatter::default(),
    };
    Ok(Note {
        path: path.to_string(),
        observations: observations(&raw_note.body),
        raw: raw_note,
        frontmatter,
    })
}

/// Why a note file failed to parse.
#[derive(Debug)]
pub enum ParseError {
    /// The frontmatter is not valid YAML, or is not a YAML mapping.
    Frontmatter(String),
}

impl std::fmt::Display for ParseError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Frontmatter(msg) => write!(f, "invalid frontmatter YAML: {msg}"),
        }
    }
}

impl std::error::Error for ParseError {}

/// Extract `title` and `permalink` from the YAML between the fences.
fn parse_frontmatter(fm: &str) -> Result<Frontmatter, ParseError> {
    if fm.trim().is_empty() {
        return Ok(Frontmatter::default());
    }
    let value: serde_yaml::Value =
        serde_yaml::from_str(fm).map_err(|e| ParseError::Frontmatter(e.to_string()))?;
    let fields = match value {
        serde_yaml::Value::Null => Frontmatter::default(),
        serde_yaml::Value::Mapping(mapping) => Frontmatter {
            title: scalar_string(&mapping, "title"),
            permalink: scalar_string(&mapping, "permalink"),
        },
        // A scalar or sequence where a mapping belongs is malformed, not an
        // empty frontmatter — fail loudly rather than guess at identities.
        _ => {
            return Err(ParseError::Frontmatter(
                "frontmatter is not a YAML mapping".to_string(),
            ))
        }
    };
    Ok(fields)
}

/// The stored string for `key`: a YAML string scalar only. Missing, null,
/// and non-string scalars (numbers, booleans, nested maps) all read as
/// absent — the filename stem covers them downstream.
fn scalar_string(mapping: &serde_yaml::Mapping, key: &str) -> Option<String> {
    match mapping.get(serde_yaml::Value::String(key.to_string())) {
        Some(serde_yaml::Value::String(value)) => Some(value.clone()),
        _ => None,
    }
}

/// Observation list items in a body, in document order.
///
/// Unordered list items anywhere in the body count (`- [category] …`,
/// `* [category] …`), matching the upstream grammar where observations are
/// list items rather than a section. Lines inside fenced code blocks are
/// skipped — a fenced example is not an observation.
pub fn observations(body: &str) -> Vec<Observation> {
    let mut out = Vec::new();
    let mut fenced = false;
    for line in body.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            fenced = !fenced;
            continue;
        }
        if fenced {
            continue;
        }
        if let Some(observation) = parse_observation_line(trimmed) {
            out.push(observation);
        }
    }
    out
}

/// Parse one line as `- [category] content`; `None` when it is not an
/// observation (wrong list marker, checkbox, timestamp prefix, no content).
fn parse_observation_line(line: &str) -> Option<Observation> {
    let rest = line
        .strip_prefix("- ")
        .or_else(|| line.strip_prefix("* "))?
        .trim_start();
    let inner = rest.strip_prefix('[')?;
    // `[[…]]` is a wikilink, not an observation: a category never starts
    // with another bracket (bare `- [[Target]]` relations, upstream grammar).
    if inner.starts_with('[') {
        return None;
    }
    let close = inner.find(']')?;
    let category = inner[..close].trim();
    if excluded_marker(category) {
        return None;
    }
    let content = inner[close + 1..].trim();
    if content.is_empty() {
        return None;
    }
    Some(Observation {
        category: category.to_string(),
        content: content.to_string(),
    })
}

/// Brackets that are not observation categories: task-list checkboxes
/// (`[ ]`, `[x]`, `[X]`, `[-]`, `[/]`, `[>]`, `[?]`) and timestamp-shaped
/// transcript prefixes (`[00:15]`, `[1:02:33]`) — the upstream parser's
/// exclusions, mirrored here so a checklist line never becomes an observation.
fn excluded_marker(category: &str) -> bool {
    matches!(category, "" | "-" | "/" | ">" | "?" | "x" | "X")
        || (category.contains(|c: char| c.is_ascii_digit())
            && category
                .chars()
                .all(|c| c.is_ascii_digit() || c == ':' || c == '.'))
}

/// The stem of a `/`-separated path: the basename without its `.md` suffix.
fn filename_stem(path: &str) -> String {
    let base = path.rsplit('/').next().unwrap_or(path);
    base.strip_suffix(".md").unwrap_or(base).to_string()
}

/// Index just past the next `\n`, or end of text for a final line without one.
fn line_end(text: &str, from: usize) -> usize {
    text[from..].find('\n').map_or(text.len(), |i| from + i + 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The repo's own conformance fixture pins the real note shape the
    /// engine must parse (language-neutral corpus, store-format/fixtures).
    const FULL_V1: &str = include_str!("../../../store-format/fixtures/valid/full-v1.md");

    const NOTE: &str = "---\ntitle: Authentication Design\npermalink: authentication-design\ntype: note\ntags: [auth, security]\ncreated: 2026-08-01T14:30:00Z\n---\n\n# Authentication Design\n\n- [decision] Using JWT tokens #security (based on audit)\n- [status] Implementation complete\n";

    // --- split / render: byte preservation ---------------------------------

    #[test]
    fn split_separates_frontmatter_and_body() {
        let raw_note = split(NOTE);
        assert_eq!(
            raw_note.frontmatter.as_deref(),
            Some("title: Authentication Design\npermalink: authentication-design\ntype: note\ntags: [auth, security]\ncreated: 2026-08-01T14:30:00Z\n")
        );
        assert!(raw_note.body.starts_with("\n# Authentication Design"));
    }

    #[test]
    fn render_with_unchanged_body_reproduces_every_byte() {
        for raw in [
            NOTE,
            "---\npermalink: x\n---\nbody\n",
            "---\n---\nbody\n",
            "just a body\n",
            "---\nno closing fence\n",
            "---\ntitle: 'quoted'\n# a comment\nunknown: {a: 1}\n---\nbody\n",
        ] {
            let raw_note = split(raw);
            assert_eq!(
                raw_note.render(&raw_note.body),
                raw,
                "must round-trip: {raw:?}"
            );
        }
    }

    #[test]
    fn render_replaces_only_the_body() {
        let raw_note = split(NOTE);
        let out = raw_note.render("new body\n");
        assert_eq!(out, format!("{}new body\n", raw_note.head));
        // CRLF fences stay byte-exact — nothing above the body is normalized.
        let crlf = "---\r\ntitle: x\r\n---\r\nold body\r\n";
        let raw_note = split(crlf);
        assert_eq!(
            raw_note.render("new\r\n"),
            "---\r\ntitle: x\r\n---\r\nnew\r\n"
        );
    }

    #[test]
    fn no_open_fence_is_all_body() {
        let raw_note = split("just a body\n");
        assert_eq!(raw_note.frontmatter, None);
        assert_eq!(raw_note.head, "");
        assert_eq!(raw_note.body, "just a body\n");
    }

    #[test]
    fn lone_open_fence_is_all_body() {
        let raw_note = split("---\ntitle: x\n");
        assert_eq!(raw_note.frontmatter, None);
        assert_eq!(raw_note.body, "---\ntitle: x\n");
    }

    // --- frontmatter extraction -------------------------------------------

    #[test]
    fn extracts_stored_title_and_permalink() {
        let note = parse("a.md", NOTE).expect("parses");
        assert_eq!(
            note.frontmatter.title.as_deref(),
            Some("Authentication Design")
        );
        assert_eq!(
            note.frontmatter.permalink.as_deref(),
            Some("authentication-design")
        );
    }

    #[test]
    fn quoted_values_arrive_unquoted() {
        let note = parse(
            "a.md",
            "---\ntitle: 'Quoted Title'\npermalink: \"quoted-permalink\"\n---\nbody\n",
        )
        .expect("parses");
        assert_eq!(note.frontmatter.title.as_deref(), Some("Quoted Title"));
        assert_eq!(
            note.frontmatter.permalink.as_deref(),
            Some("quoted-permalink")
        );
    }

    #[test]
    fn missing_null_and_non_string_fields_fall_back_to_none() {
        let note = parse(
            "a.md",
            "---\ntitle:\npermalink: 123\nother: true\n---\nbody\n",
        )
        .expect("parses");
        assert_eq!(note.frontmatter.title, None);
        assert_eq!(note.frontmatter.permalink, None);
    }

    #[test]
    fn empty_and_null_frontmatter_parse_to_defaults() {
        for raw in ["---\n---\nbody\n", "---\nnull\n---\nbody\n"] {
            let note = parse("a.md", raw).expect("parses");
            assert_eq!(note.frontmatter, Frontmatter::default());
        }
    }

    #[test]
    fn invalid_yaml_is_a_loud_error() {
        let error =
            parse("a.md", "---\npermalink: {unclosed\n---\nbody\n").expect_err("must not parse");
        assert!(matches!(error, ParseError::Frontmatter(_)));
    }

    #[test]
    fn non_mapping_frontmatter_is_a_loud_error() {
        let error =
            parse("a.md", "---\n- just\n- a list\n---\nbody\n").expect_err("must not parse");
        assert!(matches!(error, ParseError::Frontmatter(_)));
    }

    // --- reference: identity with filename-stem fallback --------------------

    #[test]
    fn reference_prefers_stored_values() {
        let note = parse("notes/auth.md", NOTE).expect("parses");
        assert_eq!(
            note.reference(),
            NoteRef {
                path: "notes/auth.md".to_string(),
                title: "Authentication Design".to_string(),
                permalink: "authentication-design".to_string(),
            }
        );
    }

    #[test]
    fn reference_falls_back_to_filename_stem() {
        let note = parse("notes/v60-technique.md", "---\ntype: note\n---\nbody\n").expect("parses");
        let reference = note.reference();
        assert_eq!(reference.title, "v60-technique");
        assert_eq!(reference.permalink, "v60-technique");
    }

    // --- observations -------------------------------------------------------

    #[test]
    fn parses_categories_and_keeps_content_whole() {
        let body =
            "- [decision] Chose basic-memory #infra (cost)\n- [tip] Grind medium-fine for V60\n";
        assert_eq!(
            observations(body),
            [
                Observation {
                    category: "decision".to_string(),
                    content: "Chose basic-memory #infra (cost)".to_string(),
                },
                Observation {
                    category: "tip".to_string(),
                    content: "Grind medium-fine for V60".to_string(),
                },
            ]
        );
    }

    #[test]
    fn star_list_marker_counts_as_an_observation() {
        assert_eq!(observations("* [idea] try it").len(), 1);
    }

    #[test]
    fn checkbox_lines_never_become_observations() {
        let body = "- [ ] open task\n- [x] done task\n- [X] done task\n- [-] cancelled\n- [/] in progress\n- [>] forwarded\n- [?] question\n";
        assert!(observations(body).is_empty(), "checkboxes must be excluded");
    }

    #[test]
    fn timestamp_prefixes_never_become_observations() {
        let body = "- [00:15] speaker opens\n- [1:02:33.5] next remark\n";
        assert!(observations(body).is_empty(), "timestamps must be excluded");
    }

    #[test]
    fn observations_inside_fences_are_skipped() {
        let body = "```\n- [decision] inside a fence\n```\n- [decision] outside\n";
        assert_eq!(observations(body).len(), 1);
        assert_eq!(observations(body)[0].content, "outside");
    }

    #[test]
    fn prose_relations_and_empty_content_are_not_observations() {
        let body = "- relates_to [[Other Note]]\n- [[Bare Target]]\n- [note]\nsome prose line\n1. [note] ordered list\n";
        assert!(observations(body).is_empty());
    }

    // --- the real conformance fixture ----------------------------------------

    #[test]
    fn full_v1_fixture_parses() {
        let note = parse("valid/full-v1.md", FULL_V1).expect("parses");
        let reference = note.reference();
        assert_eq!(reference.title, "Full V1");
        assert_eq!(reference.permalink, "full-v1");
        assert_eq!(note.observations.len(), 2);
        assert_eq!(note.observations[0].category, "decision");
        assert_eq!(note.observations[1].category, "learning");
        // Relations are not observations.
        assert!(note.observations.iter().all(|o| !o.content.contains("[[")));
    }
}
