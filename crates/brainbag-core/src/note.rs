//! The note model: Markdown + frontmatter parsing and serialization.
//!
//! Parsing follows the basic-memory 0.23.2 format (upstream `NOTE-FORMAT.md`):
//!
//! - Observations: `- [category] content #tag (context)` — list items with a
//!   non-checkbox `[category]`; checkboxes (`[ ]`, `[x]`, `[-]`) and markdown
//!   links (`- [text](url)`) are excluded; a tagged list item without a
//!   category gets category `Note`.
//! - Relations: `- type [[target]] (context)` list items; the type defaults to
//!   `relates_to` when omitted; a multi-word unquoted label means the line is
//!   prose, not a relation (upstream `plugins.py` semantics).
//! - Wikilinks `[[target]]` anywhere else in the body are prose links
//!   (upstream turns them into `links_to` relations).

use std::path::PathBuf;

use crate::frontmatter::{mapping_to_yaml, parse_yaml_mapping, Frontmatter};

/// What shape the note's frontmatter block was in when parsed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrontmatterState {
    /// A fenced block parsed into a structured mapping.
    Parsed,
    /// No `---` fenced block in the file.
    Missing,
    /// A block exists but is not parseable YAML (or not a mapping).
    Malformed,
}

/// Why a note's frontmatter is not safely structured.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FrontmatterError {
    /// The file has no `---` fenced block at all.
    Missing,
    /// The block is not parseable YAML, is not a mapping, or carries fields
    /// the engine cannot honor (e.g. unparseable timestamps).
    Malformed(String),
}

impl std::fmt::Display for FrontmatterError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Missing => write!(f, "no frontmatter block"),
            Self::Malformed(msg) => write!(f, "malformed frontmatter: {msg}"),
        }
    }
}

/// A categorized observation line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Observation {
    pub category: String,
    pub content: String,
    pub tags: Vec<String>,
    pub context: Option<String>,
}

/// A relation line pointing at another note.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Relation {
    /// Relation type, e.g. `relates_to` (the upstream default).
    pub relation_type: String,
    /// Raw wikilink target text (before any `|` alias).
    pub target: String,
    pub context: Option<String>,
}

/// Where a wikilink occurs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkKind {
    /// Part of a `- type [[target]]` relation line.
    Relation,
    /// Any other occurrence (prose, headings, etc.).
    Prose,
}

/// A wikilink occurrence in the body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Link {
    /// Raw target text between `[[` and `]]` (before any `|` alias).
    pub target: String,
    /// 1-indexed body line where the link occurs.
    pub line: usize,
    pub kind: LinkKind,
}

/// One parsed note. `path` is relative to the store root.
#[derive(Debug, Clone, PartialEq)]
pub struct Note {
    pub path: PathBuf,
    pub title: String,
    pub permalink: Option<String>,
    pub note_type: Option<String>,
    pub tags: Vec<String>,
    pub frontmatter: Frontmatter,
    /// Whether the engine structurally parsed the frontmatter — this governs
    /// what the engine may do with the note (only `Parsed` notes round-trip).
    pub frontmatter_state: FrontmatterState,
    /// The health-panel problem report: missing block, unparseable YAML, or
    /// fields the engine could not honor (e.g. unparseable timestamps). The
    /// note still opens (with a warning badge) either way.
    pub frontmatter_error: Option<FrontmatterError>,
    pub body: String,
    /// SHA-256 of the raw file bytes at parse time — the conflict baseline.
    pub hash: [u8; 32],
    pub mtime: std::time::SystemTime,
    /// Frontmatter `created`, else the file mtime.
    pub created: std::time::SystemTime,
    /// Frontmatter `modified`, else the file mtime.
    pub modified: std::time::SystemTime,
    pub observations: Vec<Observation>,
    /// Explicit relation lines (list items whose tail is a wikilink).
    pub relations: Vec<Relation>,
    /// Every wikilink occurrence in the body, relations included.
    pub links: Vec<Link>,
}

/// Parse raw note file content.
///
/// `rel_path` is the note's path relative to the store root (drives the
/// fallback title); `mtime` is the file's modification time.
pub fn parse_note(rel_path: PathBuf, raw: &str, mtime: std::time::SystemTime) -> Note {
    let hash = crate::write::hash_bytes(raw.as_bytes());
    let (frontmatter, state, body) = split_frontmatter(raw);

    let stem = rel_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let title = frontmatter.title().map(str::to_string).unwrap_or(stem);

    let (observations, relations, links) = parse_body(&body);
    // Unparseable created/modified fall back to mtime and surface through the
    // frontmatter error — never a silent drop.
    let (created, modified, ts_errors) = timestamps(&frontmatter, mtime);
    let frontmatter_error = match (&state, ts_errors) {
        (FrontmatterState::Parsed, ts) if !ts.is_empty() => Some(FrontmatterError::Malformed(ts)),
        (FrontmatterState::Parsed, _) => None,
        (FrontmatterState::Missing, _) => Some(FrontmatterError::Missing),
        (FrontmatterState::Malformed, _) => Some(FrontmatterError::Malformed(
            "frontmatter is not parseable YAML".to_string(),
        )),
    };

    Note {
        path: rel_path,
        title,
        permalink: frontmatter.permalink().map(str::to_string),
        note_type: frontmatter.note_type().map(str::to_string),
        tags: frontmatter.tags(),
        frontmatter_error,
        body,
        hash,
        mtime,
        created,
        modified,
        observations,
        relations,
        links,
        frontmatter,
        frontmatter_state: state,
    }
}

impl Note {
    /// Serialize back to Markdown. Only notes whose frontmatter was
    /// structurally parsed may round-trip: there is no faithful
    /// serialization of what was never parsed, so missing/malformed notes
    /// must be edited from raw text instead.
    pub fn to_markdown(&self) -> Result<String, FrontmatterError> {
        if self.frontmatter_state != FrontmatterState::Parsed {
            return Err(self
                .frontmatter_error
                .clone()
                .unwrap_or(FrontmatterError::Missing));
        }
        let mut out = String::new();
        if !self.frontmatter.is_empty() {
            out.push_str("---\n");
            out.push_str(&mapping_to_yaml(self.frontmatter.raw()));
            out.push_str("---\n\n");
        }
        out.push_str(&self.body);
        if !out.ends_with('\n') {
            out.push('\n');
        }
        Ok(out)
    }

    /// Body word count.
    pub fn word_count(&self) -> usize {
        self.body.split_whitespace().count()
    }

    /// A single-line snippet around the first (case-insensitive) occurrence
    /// of `query`, or the body opening when there is no match.
    pub fn snippet(&self, query: &str) -> String {
        let flat = self.body.split_whitespace().collect::<Vec<_>>().join(" ");
        let lower = flat.to_lowercase();
        let q = query.trim().to_lowercase();
        let hit = if q.is_empty() { None } else { lower.find(&q) };
        let (started_mid, text) = match hit {
            Some(idx) => {
                let start = floor_char_boundary(&flat, idx.saturating_sub(40));
                (start > 0, flat[start..].to_string())
            }
            None => (false, flat.chars().take(120).collect::<String>()),
        };
        let mut snippet: String = text.chars().take(160).collect();
        if text.chars().count() > 160 {
            snippet.push('…');
        }
        if started_mid {
            snippet = format!("…{snippet}");
        }
        snippet
    }
}

fn floor_char_boundary(s: &str, mut i: usize) -> usize {
    while i > 0 && !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

/// Split raw content into (frontmatter, state, body).
fn split_frontmatter(raw: &str) -> (Frontmatter, FrontmatterState, String) {
    let raw = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let trimmed_start = raw.trim_start();
    if !trimmed_start.starts_with("---\n") && !trimmed_start.starts_with("---\r\n") {
        return (
            Frontmatter::empty(),
            FrontmatterState::Missing,
            strip_leading_blank_lines(raw),
        );
    }
    let indent = raw.len() - trimmed_start.len();
    let after_open = &raw[indent + 4..];

    // Byte offset of the closing fence line within `after_open`.
    let mut scan = 0usize;
    let mut yaml_end = None;
    for line in after_open.lines() {
        if line.trim_end_matches('\r') == "---" || line.trim_end_matches('\r') == "..." {
            yaml_end = Some(scan);
            break;
        }
        scan += line.len() + 1;
    }
    let Some(fence_at) = yaml_end else {
        return (
            Frontmatter::empty(),
            FrontmatterState::Malformed,
            String::new(),
        );
    };
    let yaml_text = &after_open[..fence_at];
    let body_raw = &after_open[fence_at + 3..]; // skip the closing fence itself

    match parse_yaml_mapping(yaml_text) {
        Ok(map) => (
            Frontmatter::from_mapping(map),
            FrontmatterState::Parsed,
            strip_leading_blank_lines(body_raw),
        ),
        Err(_) => (
            Frontmatter::empty(),
            FrontmatterState::Malformed,
            strip_leading_blank_lines(body_raw),
        ),
    }
}

fn strip_leading_blank_lines(s: &str) -> String {
    s.trim_start_matches(['\n', '\r']).to_string()
}

/// Parse the body into observations, relation lines, and every wikilink.
fn parse_body(body: &str) -> (Vec<Observation>, Vec<Relation>, Vec<Link>) {
    let mut observations = Vec::new();
    let mut relations = Vec::new();
    let mut links = Vec::new();

    for (idx, line) in body.lines().enumerate() {
        let line_no = idx + 1;
        let trimmed = line.trim_start();
        let item = trimmed.strip_prefix("- ");
        let handled = if let Some(item) = item {
            if item.contains("[[") {
                if let Some(rel) = parse_relation_item(item) {
                    links.extend(wikilink_targets(item).into_iter().map(|target| Link {
                        target,
                        line: line_no,
                        kind: LinkKind::Relation,
                    }));
                    relations.push(rel);
                    true
                } else {
                    false
                }
            } else if let Some(obs) = parse_observation_item(item) {
                observations.push(obs);
                true
            } else {
                false
            }
        } else {
            false
        };
        if handled {
            continue;
        }
        // Prose (or a non-relation list item): every wikilink is a links_to edge.
        links.extend(wikilink_targets(trimmed).into_iter().map(|target| Link {
            target,
            line: line_no,
            kind: LinkKind::Prose,
        }));
    }

    (observations, relations, links)
}

/// `- type [[target]] (context)` — the type is whatever precedes the first
/// `[[`, defaulting to `relates_to`. A multi-word unquoted label or a prose
/// tail after `]]` means the line is a sentence containing a link, not a
/// relation (mirrors upstream `plugins.py`).
fn parse_relation_item(item: &str) -> Option<Relation> {
    let start = item.find("[[")? + 2;
    let end = item[start..].find("]]")? + start;
    let before = item[..start - 2].trim();
    let after = item[end + 2..].trim();

    let context = if let Some(ctx) = after.strip_prefix('(').and_then(|s| s.strip_suffix(')')) {
        Some(ctx.trim().to_string())
    } else if !after.is_empty() {
        return None;
    } else {
        None
    };

    // Quoted labels may contain spaces ("some type"); bare ones may not.
    let relation_type = if before.len() >= 2
        && (before.starts_with('"') && before.ends_with('"')
            || before.starts_with('\'') && before.ends_with('\''))
    {
        &before[1..before.len() - 1]
    } else if before.contains(char::is_whitespace) {
        return None;
    } else {
        before
    };

    Some(Relation {
        relation_type: if relation_type.is_empty() {
            "relates_to".to_string()
        } else {
            relation_type.to_string()
        },
        target: item[start..end].trim().to_string(),
        context,
    })
}

/// Extract the raw targets of every `[[...]]` occurrence in a line.
fn wikilink_targets(line: &str) -> Vec<String> {
    let mut targets = Vec::new();
    let mut rest = line;
    while let Some(start) = rest.find("[[") {
        let after = &rest[start + 2..];
        match after.find("]]") {
            Some(end) => {
                let raw = &after[..end];
                // Alias syntax: the text before `|` is the target.
                let target = raw.split('|').next().unwrap_or(raw).trim().to_string();
                if !target.is_empty() {
                    targets.push(target);
                }
                rest = &after[end + 2..];
            }
            None => break,
        }
    }
    targets
}

/// `- [category] content #tags (context)` with the upstream exclusions.
fn parse_observation_item(item: &str) -> Option<Observation> {
    if !item.starts_with('[') {
        return None;
    }
    let close = item.find(']')?;
    if close < 2 {
        return None; // "[]" or "]" with nothing inside
    }
    let category = item[1..close].trim();
    let rest_all = &item[close + 1..];

    // Checkboxes and markdown links are not observations.
    if category.is_empty()
        || category.eq_ignore_ascii_case("x")
        || category == "-"
        || rest_all.trim_start().starts_with('(')
    {
        return None;
    }

    let mut rest = rest_all.trim();
    let mut context = None;
    if rest.ends_with(')') {
        if let Some(open) = rest.rfind(" (") {
            context = Some(rest[open + 2..rest.len() - 1].trim().to_string());
            rest = rest[..open].trim();
        }
    }

    // Inline #tags lift out of the content into the tag list.
    let mut tags = Vec::new();
    let mut words: Vec<&str> = Vec::new();
    for word in rest.split_whitespace() {
        if word.len() > 1 && word.starts_with('#') && word[1..].chars().all(is_tag_char) {
            tags.push(word[1..].to_string());
        } else {
            words.push(word);
        }
    }

    Some(Observation {
        category: category.to_string(),
        content: words.join(" "),
        tags,
        context,
    })
}

fn is_tag_char(c: char) -> bool {
    c.is_alphanumeric() || c == '-' || c == '_' || c == '/'
}

/// Resolve frontmatter timestamps; returns (created, modified, error text).
fn timestamps(
    fm: &Frontmatter,
    mtime: std::time::SystemTime,
) -> (std::time::SystemTime, std::time::SystemTime, String) {
    let mut errors: Vec<String> = Vec::new();
    let mut parse = |field: &str| -> Option<std::time::SystemTime> {
        let raw = fm.get(field)?;
        let s = raw.as_str()?;
        match crate::datetime::parse_iso8601_epoch(s) {
            Some(secs) => std::time::UNIX_EPOCH
                .checked_add(std::time::Duration::from_secs(secs.max(0) as u64)),
            None => {
                errors.push(format!("unparseable {field} timestamp: {s:?}"));
                None
            }
        }
    };
    let created = parse("created").unwrap_or(mtime);
    let modified = parse("modified").unwrap_or(mtime);
    (created, modified, errors.join("; "))
}

/// Kebab-case permalink derivation per the store's conventions
/// (`Coffee Brewing Methods` → `coffee-brewing-methods`).
pub fn derive_permalink(title: &str) -> String {
    let mut out = String::new();
    let mut prev_sep = true; // swallow leading separators
    for c in title.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
            prev_sep = false;
        } else if !prev_sep {
            out.push('-');
            prev_sep = true;
        }
    }
    out.trim_matches('-').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::UNIX_EPOCH;

    const MTIME: std::time::SystemTime = UNIX_EPOCH;

    fn parse(s: &str) -> Note {
        parse_note(PathBuf::from("test-note.md"), s, MTIME)
    }

    #[test]
    fn parses_full_note() {
        let raw = "---\ntitle: Coffee Brewing\ntype: note\npermalink: coffee-brewing\ntags:\n- coffee\n---\n\n# Coffee Brewing\n\n## Observations\n- [method] Pour over provides clarity #brewing (personal experience)\n- [x] not an observation\n- [ ] neither is this\n- [text](https://example.com) markdown link\n\n## Relations\n- relates_to [[Tea Brewing]]\n- [[Some Entity]]\n\nProse mention of [[Some Other]] here.\n";
        let note = parse(raw);
        assert_eq!(note.title, "Coffee Brewing");
        assert_eq!(note.permalink.as_deref(), Some("coffee-brewing"));
        assert_eq!(note.tags, vec!["coffee"]);
        assert_eq!(note.observations.len(), 1);
        let obs = &note.observations[0];
        assert_eq!(obs.category, "method");
        assert_eq!(obs.content, "Pour over provides clarity");
        assert_eq!(obs.tags, vec!["brewing"]);
        assert_eq!(obs.context.as_deref(), Some("personal experience"));
        assert_eq!(note.relations.len(), 2);
        assert_eq!(note.relations[0].relation_type, "relates_to");
        assert_eq!(note.relations[0].target, "Tea Brewing");
        // Bare wikilink list item defaults to relates_to.
        assert_eq!(note.relations[1].relation_type, "relates_to");
        assert_eq!(note.relations[1].target, "Some Entity");
        // Two relation targets + one prose link.
        assert_eq!(note.links.len(), 3);
        assert_eq!(note.links[2].kind, LinkKind::Prose);
    }

    #[test]
    fn multi_word_unquoted_label_is_prose() {
        let note =
            parse("no frontmatter\n- some other thing [[Target]]\n- \"some type\" [[Quoted]]\n");
        assert!(note
            .relations
            .iter()
            .all(|r| r.relation_type != "some other thing"));
        assert_eq!(note.relations.len(), 1);
        assert_eq!(note.relations[0].relation_type, "some type");
        assert_eq!(note.relations[0].target, "Quoted");
        // The prose line's link still counts as a prose link.
        assert_eq!(
            note.links
                .iter()
                .filter(|l| l.kind == LinkKind::Prose)
                .count(),
            1
        );
    }

    #[test]
    fn missing_frontmatter_falls_back_to_stem() {
        let note = parse("Just a body, no frontmatter.\n");
        assert_eq!(note.frontmatter_error, Some(FrontmatterError::Missing));
        assert_eq!(note.title, "test-note");
        assert_eq!(note.body, "Just a body, no frontmatter.\n");
    }

    #[test]
    fn malformed_yaml_is_flagged() {
        let note = parse("---\ntitle: [unclosed\n---\n\nbody\n");
        assert!(matches!(
            note.frontmatter_error,
            Some(FrontmatterError::Malformed(_))
        ));
        assert_eq!(note.body, "body\n");
    }

    #[test]
    fn unclosed_frontmatter_block_is_flagged() {
        let note = parse("---\ntitle: Never Closed\n");
        assert_eq!(note.frontmatter_state, FrontmatterState::Malformed);
        assert!(matches!(
            note.frontmatter_error,
            Some(FrontmatterError::Malformed(_))
        ));
    }

    #[test]
    fn round_trip_preserves_unknown_fields() {
        let raw = "---\ntitle: T\ntype: note\npermalink: t\ntags:\n- a\ncreated: 2026-09-24T10:00:00+00:00\nmodified: 2026-09-24T12:00:00+00:00\nstatus: active\nsource: wikipedia\ncount: 42\n---\n\nBody.\n";
        let note = parse(raw);
        let out = note.to_markdown().unwrap();
        let reparsed = parse(&out);
        assert_eq!(reparsed.frontmatter.raw(), note.frontmatter.raw());
        assert_eq!(reparsed.body, "Body.\n");
        assert_eq!(
            reparsed.frontmatter.get("status"),
            Some(&serde_yaml::Value::String("active".into()))
        );
        assert_eq!(
            reparsed.frontmatter.get("count"),
            Some(&serde_yaml::Value::Number(42.into()))
        );
    }

    #[test]
    fn round_trip_is_byte_identical_for_canonical_form() {
        let raw =
            "---\ntitle: T\ntype: note\npermalink: t\ntags:\n- a\nstatus: active\n---\n\nBody.\n";
        let note = parse(raw);
        assert_eq!(note.to_markdown().unwrap(), raw);
    }

    #[test]
    fn unparseable_timestamp_falls_back_to_mtime_and_is_flagged() {
        let raw = "---\ntitle: T\ncreated: not-a-date\n---\n\nB\n";
        let note = parse(raw);
        assert_eq!(note.created, MTIME);
        assert!(matches!(
            note.frontmatter_error,
            Some(FrontmatterError::Malformed(ref msg)) if msg.contains("unparseable created")
        ));
        // The YAML itself parsed, so a round-trip is still safe.
        assert!(note.to_markdown().is_ok());
    }

    #[test]
    fn derive_permalink_kebab_cases() {
        assert_eq!(
            derive_permalink("Coffee Brewing Methods"),
            "coffee-brewing-methods"
        );
        assert_eq!(derive_permalink("  What / Why?! -- 2x "), "what-why-2x");
        assert_eq!(derive_permalink(""), "");
    }

    #[test]
    fn snippet_windows_around_match() {
        let mut note = parse("no frontmatter");
        note.body = format!("{}needle{}", "word ".repeat(200), " word".repeat(200));
        let s = note.snippet("needle");
        assert!(s.contains("needle"));
        assert!(s.starts_with('…'));
        // 160 chars of text plus a leading and/or trailing ellipsis.
        assert!(s.chars().count() <= 162);
    }

    #[test]
    fn snippet_without_match_takes_opening() {
        let note = parse("no frontmatter");
        let s = note.snippet("zzz");
        assert!(!s.starts_with('…'));
    }
}
