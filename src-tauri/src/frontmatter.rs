// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

//! The frontmatter engine — the product's integrity layer.
//!
//! Files are the source of truth. basic-memory (and Henri, in any editor)
//! write frontmatter this app does not own: `permalink`, `type`, `created`,
//! `updated`, unknown keys, comments, quoting. The engine's contract:
//!
//! > parse → write reproduces every byte the app does not own, exactly.
//!
//! Only `tags` (the one key the app owns) and the body are ever rewritten.
//! Instead of re-serializing the whole YAML mapping — which normalizes
//! quoting, drops comments, and could reorder keys — [`render`] splices a
//! canonical `tags` block into the original frontmatter text. When the tags
//! are unchanged, the frontmatter passes through byte-for-byte.
//!
//! Delimiters are LF-only: a frontmatter block is a `---` first line, a
//! closing `---` line, and YAML between. A file without a closing fence is
//! treated as having no frontmatter at all (the whole file is body), matching
//! CommonMark frontmatter conventions.

use indexmap::IndexMap;
use serde::{Deserialize, Deserializer, Serialize};
use serde_yaml::Value;

const FENCE: &str = "---\n";
const TAGS_KEY: &str = "tags:";

/// The ordered frontmatter view: app-owned `tags` plus every other key in
/// document order.
///
/// `rest` is order-preserving ([`IndexMap`]) because the round-trip contract
/// is byte-level for keys this app does not own; nested mappings are
/// `serde_yaml::Mapping`, which is IndexMap-backed and order-preserving too.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct NoteDoc {
    /// The one key the app owns. Accepts a scalar (`tags: foo`) or a list so
    /// hand-edited notes still open; always written as a canonical list.
    #[serde(default, deserialize_with = "deserialize_tags")]
    pub tags: Vec<String>,
    /// Every non-`tags` key, in document order. Never rewritten by the app.
    #[serde(flatten)]
    pub rest: IndexMap<String, Value>,
}

/// The write payload for a note: the frontmatter view plus the body.
///
/// `frontmatter.rest` is honored only when creating a file that has no
/// frontmatter yet; for existing files the on-disk YAML wins and only `tags`
/// is applied — files are the source of truth, and a stale UI view must never
/// clobber what another tool just wrote.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct NoteWrite {
    pub frontmatter: NoteDoc,
    pub body: String,
}

/// A raw note as it lives on disk: the exact YAML text between the fences
/// (newline-terminated when non-empty) and the exact bytes below them.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct RawNote {
    pub frontmatter: Option<String>,
    pub body: String,
}

#[derive(Debug)]
pub enum FrontmatterError {
    /// The frontmatter is not valid YAML.
    Yaml(String),
    /// The `tags` value is formatted in a way the splice cannot safely
    /// replace (e.g. a multi-line flow sequence). Refuse instead of corrupt.
    UnsupportedTags,
}

impl std::fmt::Display for FrontmatterError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Yaml(msg) => write!(f, "invalid frontmatter YAML: {msg}"),
            Self::UnsupportedTags => write!(
                f,
                "tags value spans multiple flow lines; reformat it as a list, one tag per line"
            ),
        }
    }
}

impl std::error::Error for FrontmatterError {}

/// Split a raw file into frontmatter text and body. Either side may be empty;
/// a file that does not start with a `---` fence has no frontmatter.
pub fn split(raw: &str) -> RawNote {
    let not_frontmatter = || RawNote {
        frontmatter: None,
        body: raw.to_string(),
    };
    let Some(open_nl) = raw.find('\n') else {
        return not_frontmatter();
    };
    if raw[..open_nl].trim_end() != FENCE.trim_end() {
        return not_frontmatter();
    }

    let mut cursor = open_nl + 1;
    while cursor < raw.len() {
        let end = line_end(raw, cursor);
        let line = raw[cursor..end].trim_end();
        if line == FENCE.trim_end() {
            return RawNote {
                frontmatter: Some(raw[open_nl + 1..cursor].to_string()),
                // `line_end` already points past the fence's own newline.
                body: raw.get(end..).unwrap_or("").to_string(),
            };
        }
        cursor = end;
    }
    not_frontmatter()
}

/// Parse the YAML text between the fences into the ordered view.
pub fn parse(frontmatter: &str) -> Result<NoteDoc, FrontmatterError> {
    if frontmatter.trim().is_empty() {
        return Ok(NoteDoc::default());
    }
    // `null`/`~` frontmatter deserializes to None; anything else must be the
    // ordered mapping or the file is flagged, never silently reshaped.
    serde_yaml::from_str::<Option<NoteDoc>>(frontmatter)
        .map(|doc| doc.unwrap_or_default())
        .map_err(|e| FrontmatterError::Yaml(e.to_string()))
}

/// Write `doc` over a previously split raw note.
///
/// Tags unchanged → the frontmatter is passed through byte-for-byte. Tags
/// changed → only the tags block is replaced. No frontmatter yet → one is
/// generated from `doc.frontmatter` (tags + rest). Every result is re-parsed
/// before being returned: a render we cannot parse back is an error, never a
/// written file.
pub fn render(raw: &RawNote, doc: &NoteWrite) -> Result<String, FrontmatterError> {
    let file = match &raw.frontmatter {
        Some(fm) => {
            let existing = parse(fm)?;
            let spliced = match splice_tags(fm, &existing.tags, &doc.frontmatter.tags)? {
                Some(fm) => fm,
                None => fm.to_string(),
            };
            format!("{FENCE}{spliced}{FENCE}{}", doc.body)
        }
        None => {
            if doc.frontmatter.tags.is_empty() && doc.frontmatter.rest.is_empty() {
                doc.body.clone()
            } else {
                let yaml = serde_yaml::to_string(&doc.frontmatter)
                    .map_err(|e| FrontmatterError::Yaml(e.to_string()))?;
                format!("{FENCE}{yaml}{FENCE}{}", doc.body)
            }
        }
    };
    validate(&file)?;
    Ok(file)
}

fn validate(file: &str) -> Result<(), FrontmatterError> {
    let raw = split(file);
    if let Some(fm) = &raw.frontmatter {
        parse(fm).map(|_| ())?;
    }
    Ok(())
}

/// Replace (or append) the canonical `tags` block in frontmatter text.
///
/// Returns `None` when nothing app-owned changed, so the caller can pass the
/// original text through untouched. Tags-unchanged pass-through is what makes
/// the round-trip byte-identical for any input formatting, not just canonical.
fn splice_tags(
    fm: &str,
    old_tags: &[String],
    new_tags: &[String],
) -> Result<Option<String>, FrontmatterError> {
    if old_tags == new_tags {
        return Ok(None);
    }
    match find_tags_span(fm)? {
        Some((start, end)) => {
            let mut out = String::with_capacity(fm.len() + TAGS_KEY.len() + 16);
            out.push_str(&fm[..start]);
            out.push_str(&tags_block(new_tags)?);
            out.push_str(&fm[end..]);
            Ok(Some(out))
        }
        None => {
            if new_tags.is_empty() {
                return Ok(None);
            }
            let mut out = fm.to_string();
            if !out.is_empty() && !out.ends_with('\n') {
                out.push('\n');
            }
            out.push_str(&tags_block(new_tags)?);
            Ok(Some(out))
        }
    }
}

/// The canonical `tags` block, emitted through serde_yaml so the create path
/// and the edit path always agree on formatting (block list, `tags: []` when
/// empty).
fn tags_block(tags: &[String]) -> Result<String, FrontmatterError> {
    serde_yaml::to_string(&NoteDoc {
        tags: tags.to_vec(),
        rest: IndexMap::new(),
    })
    .map_err(|e| FrontmatterError::Yaml(e.to_string()))
}

/// Byte range of the top-level `tags` construct (key line plus any block
/// continuation lines), or `None` when the key is absent.
fn find_tags_span(fm: &str) -> Result<Option<(usize, usize)>, FrontmatterError> {
    let mut cursor = 0;
    while cursor < fm.len() {
        let end = line_end(fm, cursor);
        let line = fm[cursor..end].trim_end();
        if is_top_level_tags_key(line) {
            let inline = line[TAGS_KEY.len()..].trim();
            if inline.is_empty() || inline.starts_with('#') {
                // Block value: consume indented or `-`-prefixed continuation
                // lines. A blank or col-0 non-dash line ends the block.
                let mut span_end = end;
                let mut probe = span_end;
                while probe < fm.len() {
                    let probe_end = line_end(fm, probe);
                    let probe_line = fm[probe..probe_end].trim_end();
                    if probe_line.starts_with([' ', '\t']) || probe_line.starts_with('-') {
                        span_end = probe_end;
                        probe = probe_end;
                    } else {
                        break;
                    }
                }
                return Ok(Some((cursor, span_end)));
            }
            if flow_depth(inline) != 0 {
                return Err(FrontmatterError::UnsupportedTags);
            }
            return Ok(Some((cursor, end)));
        }
        cursor = end;
    }
    Ok(None)
}

/// `tags:` at column 0, followed by a space, a tab, or end of line.
/// (`tagsfoo:` and `tags:x` are plain scalars, not this key.)
fn is_top_level_tags_key(line: &str) -> bool {
    match line.strip_prefix(TAGS_KEY) {
        Some(rest) => rest.is_empty() || rest.starts_with([' ', '\t']),
        None => false,
    }
}

/// Net depth of flow indicators (`[`, `{`) in an inline value; non-zero means
/// the value continues on later lines, which the splice refuses to touch.
/// Brackets inside quoted strings can trip this — the failure mode is a
/// refusal to write, never corruption.
fn flow_depth(value: &str) -> i32 {
    let mut depth = 0;
    for c in value.chars() {
        match c {
            '[' | '{' => depth += 1,
            ']' | '}' => depth -= 1,
            _ => {}
        }
    }
    depth
}

/// Index just past the next `\n`, or end of text for a final line without one.
fn line_end(text: &str, from: usize) -> usize {
    text[from..].find('\n').map_or(text.len(), |i| from + i + 1)
}

/// Tags accept a scalar, a sequence of strings, or null; anything else is an
/// honest deserialize error rather than a silently dropped value.
fn deserialize_tags<'de, D>(deserializer: D) -> Result<Vec<String>, D::Error>
where
    D: Deserializer<'de>,
{
    struct TagsVisitor;

    impl<'de> serde::de::Visitor<'de> for TagsVisitor {
        type Value = Vec<String>;

        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("a list of tags or a single tag string")
        }

        fn visit_str<E: serde::de::Error>(self, tag: &str) -> Result<Self::Value, E> {
            Ok(vec![tag.to_string()])
        }

        fn visit_unit<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(Vec::new())
        }

        fn visit_none<E: serde::de::Error>(self) -> Result<Self::Value, E> {
            Ok(Vec::new())
        }

        fn visit_seq<A: serde::de::SeqAccess<'de>>(
            self,
            mut seq: A,
        ) -> Result<Self::Value, A::Error> {
            let mut tags = Vec::new();
            while let Some(tag) = seq.next_element::<String>()? {
                tags.push(tag);
            }
            Ok(tags)
        }
    }

    deserializer.deserialize_any(TagsVisitor)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASIC_MEMORY_NOTE: &str = include_str!("../fixtures/basic-memory-note.md");
    const UNKNOWN_KEYS: &str = include_str!("../fixtures/unknown-keys-and-comments.md");
    const NO_FRONTMATTER: &str = include_str!("../fixtures/no-frontmatter.md");
    const EMPTY_FRONTMATTER: &str = include_str!("../fixtures/empty-frontmatter.md");

    /// parse → write with nothing app-owned changed: the raw bytes must come
    /// back untouched, whatever their formatting.
    fn round_trip(raw: &str) -> String {
        let raw_note = split(raw);
        let doc = parse(raw_note.frontmatter.as_deref().unwrap_or("")).expect("fixture parses");
        render(
            &raw_note,
            &NoteWrite {
                frontmatter: doc,
                body: raw_note.body.clone(),
            },
        )
        .expect("render succeeds")
    }

    #[test]
    fn fixtures_round_trip_byte_for_byte() {
        for (name, raw) in [
            ("basic-memory-note", BASIC_MEMORY_NOTE),
            ("unknown-keys-and-comments", UNKNOWN_KEYS),
            ("no-frontmatter", NO_FRONTMATTER),
            ("empty-frontmatter", EMPTY_FRONTMATTER),
        ] {
            assert_eq!(round_trip(raw), raw, "fixture {name} must round-trip");
        }
    }

    #[test]
    fn unknown_keys_keep_document_order() {
        let raw_note = split(BASIC_MEMORY_NOTE);
        let doc = parse(raw_note.frontmatter.as_deref().unwrap()).expect("parses");
        let keys: Vec<&str> = doc.rest.keys().map(String::as_str).collect();
        assert_eq!(keys, ["title", "permalink", "type", "created", "updated"]);
        assert_eq!(doc.tags, ["decisions", "auth"]);
    }

    #[test]
    fn unchanged_flow_style_tags_pass_through() {
        let raw = "---\npermalink: x\ntags: [alpha, beta]\n---\nbody\n";
        assert_eq!(round_trip(raw), raw);
    }

    #[test]
    fn retag_replaces_only_the_tags_block() {
        let raw = "---\npermalink: keep-me\ntags:\n- old\ncreated: '2026-01-01T00:00:00Z'\n---\nold body\n";
        let raw_note = split(raw);
        let doc = parse(raw_note.frontmatter.as_deref().unwrap()).expect("parses");
        let out = render(
            &raw_note,
            &NoteWrite {
                frontmatter: NoteDoc {
                    tags: vec!["new".into(), "two".into()],
                    rest: doc.rest,
                },
                body: "new body\n".into(),
            },
        )
        .expect("render succeeds");
        assert_eq!(
            out,
            "---\npermalink: keep-me\ntags:\n- new\n- two\ncreated: '2026-01-01T00:00:00Z'\n---\nnew body\n"
        );
    }

    #[test]
    fn retag_appends_block_when_tags_key_absent() {
        let raw = "---\npermalink: keep-me\n---\nbody\n";
        let raw_note = split(raw);
        let doc = parse(raw_note.frontmatter.as_deref().unwrap()).expect("parses");
        let out = render(
            &raw_note,
            &NoteWrite {
                frontmatter: NoteDoc {
                    tags: vec!["solo".into()],
                    rest: doc.rest,
                },
                body: raw_note.body.clone(),
            },
        )
        .expect("render succeeds");
        assert_eq!(out, "---\npermalink: keep-me\ntags:\n- solo\n---\nbody\n");
    }

    #[test]
    fn multiline_flow_tags_are_refused_not_corrupted() {
        let raw = "---\ntags: [a,\n  b]\n---\nbody\n";
        let raw_note = split(raw);
        // Unchanged tags still pass through untouched.
        assert_eq!(round_trip(raw), raw);
        // Changing them refuses to write rather than guessing at the span.
        let doc = parse(raw_note.frontmatter.as_deref().unwrap()).expect("parses");
        let out = render(
            &raw_note,
            &NoteWrite {
                frontmatter: NoteDoc {
                    tags: vec!["c".into()],
                    rest: doc.rest,
                },
                body: raw_note.body.clone(),
            },
        );
        assert!(matches!(out, Err(FrontmatterError::UnsupportedTags)));
    }

    #[test]
    fn scalar_tags_coerce_to_a_list() {
        let doc = parse("tags: solo\n").expect("parses");
        assert_eq!(doc.tags, ["solo"]);
    }

    #[test]
    fn invalid_yaml_is_an_error_not_a_silent_drop() {
        let raw_note = split("---\npermalink: {unclosed\n---\nbody\n");
        let fm = raw_note.frontmatter.expect("frontmatter found");
        assert!(parse(&fm).is_err());
    }

    #[test]
    fn lone_open_fence_is_body_not_frontmatter() {
        let raw = "---\nno closing fence here\n";
        let raw_note = split(raw);
        assert!(raw_note.frontmatter.is_none());
        assert_eq!(raw_note.body, raw);
    }

    #[test]
    fn create_path_generates_canonical_frontmatter() {
        let mut rest = IndexMap::new();
        rest.insert("permalink".to_string(), Value::String("x".into()));
        rest.insert("type".to_string(), Value::String("note".into()));
        let out = render(
            &RawNote::default(),
            &NoteWrite {
                frontmatter: NoteDoc {
                    tags: vec!["a".into()],
                    rest,
                },
                body: "hello\n".into(),
            },
        )
        .expect("render succeeds");
        assert_eq!(
            out,
            "---\ntags:\n- a\npermalink: x\ntype: note\n---\nhello\n"
        );
    }
}
