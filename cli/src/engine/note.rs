//! The per-note model: one Markdown file split into YAML front matter and body.

use serde_yaml::{Mapping, Value};

/// A note whose front matter parsed. `path` is relative to the store root
/// with POSIX separators — the form findings and reports use.
#[derive(Debug)]
pub struct Note {
    pub path: String,
    pub front_matter: Mapping,
    /// Raw front-matter lines between the delimiters, for key-line lookups.
    front_matter_lines: Vec<String>,
    /// Everything after the closing delimiter. Unread by the v1 rule catalog;
    /// the link rules (wikilink scan) consume it next.
    #[allow(dead_code)]
    pub body: String,
}

/// A note that failed to parse; the `frontmatter.parse` rule reports it and
/// every other rule skips it — nothing meaningful can be evaluated there.
#[derive(Debug)]
pub struct UnparseableNote {
    pub path: String,
    /// 1-based file line, when the failure is locatable.
    pub line: Option<usize>,
    pub reason: String,
}

/// The contract version a note claims.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FormatVersion {
    /// No `format_version` field: the grandfathered v0 state.
    Absent,
    /// `format_version: 0`: explicitly grandfathered.
    V0,
    /// `format_version: 1`: the current contract.
    V1,
    /// Present but outside the registry — a version this tool refuses to judge.
    Unsupported(String),
}

impl FormatVersion {
    /// Only v1 notes are judged by the v1 rule set. v0 notes are grandfathered
    /// (the `note.version-missing` warning alone) and unsupported versions
    /// produce `version.unknown-future` and skip v1 checks.
    pub fn is_v1(&self) -> bool {
        matches!(self, FormatVersion::V1)
    }
}

/// Splits a note file into front matter and body, or explains the failure.
///
/// Front matter must open the file with a `---` line and close with one;
/// anything else (missing delimiters, malformed YAML, a non-mapping document)
/// is a `frontmatter.parse` failure.
pub fn parse_note(path: String, bytes: &[u8]) -> Result<Note, UnparseableNote> {
    let failure = |line: Option<usize>, reason: &str| UnparseableNote {
        path: path.clone(),
        line,
        reason: reason.to_string(),
    };
    let text = match std::str::from_utf8(bytes) {
        Ok(text) => text,
        Err(_) => return Err(failure(None, "file is not valid UTF-8")),
    };
    // A leading BOM is not part of the front-matter grammar.
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let lines: Vec<&str> = text.lines().collect();
    match lines.first() {
        Some(first) if first.trim_end() == "---" => {}
        _ => {
            return Err(failure(
                None,
                "no front matter block: a note must open with `---`",
            ))
        }
    }
    let close = match lines[1..].iter().position(|line| line.trim() == "---") {
        Some(index) => index + 1,
        None => {
            return Err(failure(
                None,
                "unclosed front matter block: no closing `---`",
            ))
        }
    };
    let yaml_text = lines[1..close].join("\n");
    let front_matter = match serde_yaml::from_str::<Value>(&yaml_text) {
        Ok(Value::Mapping(mapping)) => mapping,
        Ok(_) => return Err(failure(None, "front matter is not a mapping")),
        Err(error) => {
            // YAML line 1 is file line 2: the opening delimiter owns line 1.
            let line = error.location().map(|location| location.line() + 1);
            return Err(failure(line, &format!("invalid YAML: {error}")));
        }
    };
    Ok(Note {
        path,
        front_matter,
        front_matter_lines: lines[1..close]
            .iter()
            .map(|line| (*line).to_string())
            .collect(),
        body: lines[close + 1..].join("\n"),
    })
}

impl Note {
    /// A top-level front-matter field, when present.
    pub fn field(&self, key: &str) -> Option<&Value> {
        self.front_matter.get(Value::String(key.to_string()))
    }

    /// A top-level field's raw string value, when it is a YAML string.
    pub fn string_field(&self, key: &str) -> Option<&str> {
        self.field(key).and_then(Value::as_str)
    }

    /// The 1-based file line of a top-level key's spelling, when the front
    /// matter writes the key out. Findings for absent fields have no line to
    /// point at.
    pub fn line_of_key(&self, key: &str) -> Option<usize> {
        self.front_matter_lines
            .iter()
            .position(|line| top_level_key_is(line, key))
            .map(|index| index + 2) // front matter starts at file line 2
    }

    /// The contract version the note claims.
    pub fn format_version(&self) -> FormatVersion {
        match self.field("format_version") {
            None => FormatVersion::Absent,
            Some(value) => match value.as_i64() {
                Some(0) => FormatVersion::V0,
                Some(1) => FormatVersion::V1,
                _ => FormatVersion::Unsupported(version_display(value)),
            },
        }
    }
}

/// Whether a front-matter line spells out a top-level `key:` field. Indented
/// lines belong to nested structures or block scalars and never match; quoted
/// keys are not matched (the engine's writer never emits them).
fn top_level_key_is(line: &str, key: &str) -> bool {
    if line.starts_with(' ') || line.starts_with('\t') {
        return false;
    }
    line.strip_prefix(key)
        .is_some_and(|rest| rest.trim_start().starts_with(':'))
}

/// The raw form of a `format_version` value that is not a registry integer,
/// for the `version.unknown-future` message.
fn version_display(value: &Value) -> String {
    match value {
        Value::String(raw) => raw.clone(),
        other => serde_json::to_string(other).unwrap_or_else(|_| format!("{other:?}")),
    }
}

#[cfg(test)]
mod tests {
    use super::{parse_note, FormatVersion};

    fn note_of(text: &str) -> super::Note {
        parse_note("test.md".to_string(), text.as_bytes()).expect("test text parses")
    }

    #[test]
    fn splits_front_matter_and_body() {
        let note = note_of("---\ntitle: X\n---\nbody line\n");
        assert_eq!(note.string_field("title"), Some("X"));
        assert_eq!(note.body, "body line");
        assert_eq!(note.path, "test.md");
    }

    #[test]
    fn accepts_crlf_and_bom() {
        let note = note_of("\u{feff}---\r\ntitle: X\r\n---\r\nbody\r\n");
        assert_eq!(note.string_field("title"), Some("X"));
    }

    #[test]
    fn missing_block_is_a_parse_failure() {
        let failure =
            parse_note("x.md".into(), "plain text\n".as_bytes()).expect_err("no front matter");
        assert!(failure.reason.contains("no front matter"));
        assert_eq!(failure.line, None);
    }

    #[test]
    fn unclosed_block_is_a_parse_failure() {
        let failure =
            parse_note("x.md".into(), "---\ntitle: X\n".as_bytes()).expect_err("unclosed");
        assert!(failure.reason.contains("unclosed"));
    }

    #[test]
    fn non_mapping_front_matter_is_a_parse_failure() {
        let failure =
            parse_note("x.md".into(), "---\n- a\n- b\n---\n".as_bytes()).expect_err("list");
        assert!(failure.reason.contains("not a mapping"));
    }

    #[test]
    fn malformed_yaml_is_a_parse_failure() {
        let failure = parse_note("x.md".into(), "---\ntitle: \"broken\n---\n".as_bytes())
            .expect_err("bad yaml");
        assert!(failure.reason.contains("invalid YAML"));
    }

    #[test]
    fn empty_front_matter_is_a_parse_failure() {
        let failure = parse_note("x.md".into(), "---\n---\nbody\n".as_bytes()).expect_err("empty");
        assert!(failure.reason.contains("not a mapping"));
    }

    #[test]
    fn key_lines_point_at_file_lines() {
        let note = note_of("---\ntitle: X\npermalink: x\n---\n");
        assert_eq!(note.line_of_key("permalink"), Some(3));
        assert_eq!(note.line_of_key("title"), Some(2));
        assert_eq!(note.line_of_key("absent"), None);
    }

    #[test]
    fn indented_lookalike_keys_do_not_match() {
        let note = note_of("---\ndescription: >\n  permalink: nested\npermalink: real\n---\n");
        assert_eq!(note.line_of_key("permalink"), Some(4));
    }

    #[test]
    fn version_reading() {
        assert_eq!(
            note_of("---\ntype: note\n---\n").format_version(),
            FormatVersion::Absent
        );
        assert_eq!(
            note_of("---\nformat_version: 0\n---\n").format_version(),
            FormatVersion::V0
        );
        assert_eq!(
            note_of("---\nformat_version: 1\n---\n").format_version(),
            FormatVersion::V1
        );
        assert!(matches!(
            note_of("---\nformat_version: 99\n---\n").format_version(),
            FormatVersion::Unsupported(_)
        ));
        assert!(matches!(
            note_of("---\nformat_version: \"1\"\n---\n").format_version(),
            FormatVersion::Unsupported(_)
        ));
        assert!(matches!(
            note_of("---\nformat_version: -1\n---\n").format_version(),
            FormatVersion::Unsupported(_)
        ));
    }
}
