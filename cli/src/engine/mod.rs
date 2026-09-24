//! The auto-linker engine — the seam every suggestion surface shares.
//!
//! Foundation (this module today): the suggestion and decision types, the
//! note parser, and the direct-Markdown store adapter. Later subtasks build
//! on it: the matcher (title / permalink / filename-stem / alias candidates
//! over a store snapshot), the decision lifecycle (append-only
//! `.brainbag/decisions.jsonl`), and the labeled-set precision evaluation.
//! The normative source is the auto-linker spec; the lint rule catalog and
//! migration registry remain their own reserved work (see `migrate`).
//!
//! Pure Rust — no tokio, no Tauri, and no import of the AGPL `basic_memory`
//! package: the store is plain Markdown and is read directly.

pub mod note;
pub mod store;

use serde::{Deserialize, Serialize};

pub use note::{Frontmatter, Note, Observation, ParseError, RawNote};
pub use store::{Store, StoreError};

/// A candidate link target: the engine's identity for a note in the store.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NoteRef {
    /// Path relative to the store root, `/`-separated.
    pub path: String,
    /// Stored title (filename stem when the frontmatter has none).
    pub title: String,
    /// Stored permalink (filename stem when the frontmatter has none) —
    /// authoritative, never re-derived.
    pub permalink: String,
}

/// Why a span was proposed. V1 knows two reasons: the span matched a
/// candidate's title form, or one of its case-insensitive `_`/`-` alias forms.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    Title,
    Alias,
}

/// A proposed `[[wikilink]]`: wrap `span` (at `start`, a char offset into the
/// note's body) as `[[target_title]]`.
///
/// `id` is the suggestion's stable identity — `sha256(notePath |
/// targetPermalink | span | occurrenceIndex)` once the matcher computes it —
/// and is the key the decisions log suppresses by. A re-proposed span whose
/// id is already decided is never surfaced again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Suggestion {
    pub id: String,
    pub note_path: String,
    /// Exact text to wrap, e.g. "authentication design".
    pub span: String,
    /// Char offset of the span into the file body.
    pub start: usize,
    pub target_permalink: String,
    pub target_title: String,
    pub reason: Reason,
}

/// What a human decided about a suggestion.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Accept,
    Reject,
}

/// One appended line of the decisions log: the only memory between scans.
/// `at` is an RFC 3339 timestamp provided by the surface that records it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Decision {
    pub id: String,
    pub action: Action,
    pub at: String,
}

/// One row of the labeled set (`labels.jsonl`). `target: None` marks a span
/// that must NOT be suggested — negative labels are what keep precision
/// honest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LabelRow {
    pub fixture: String,
    pub note: String,
    pub span: String,
    pub target: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn label_row_deserializes_null_target_as_must_not_suggest() {
        let row: LabelRow = serde_json::from_str(
            r#"{"fixture":"aliases","note":"v60.md","span":"proper grinding technique","target":null}"#,
        )
        .expect("parses");
        assert_eq!(row.target, None);
        assert_eq!(row.fixture, "aliases");
    }

    #[test]
    fn decision_round_trips_through_the_decisions_log_shape() {
        let json = r#"{"id":"abc123","action":"reject","at":"2026-09-24T10:00:00Z"}"#;
        let decision: Decision = serde_json::from_str(json).expect("parses");
        assert_eq!(decision.action, Action::Reject);
        assert_eq!(serde_json::to_string(&decision).unwrap(), json);
    }

    #[test]
    fn suggestion_round_trips_and_serializes_reason_snake_case() {
        let suggestion = Suggestion {
            id: "abc123".to_string(),
            note_path: "notes/v60.md".to_string(),
            span: "authentication design".to_string(),
            start: 42,
            target_permalink: "authentication-design".to_string(),
            target_title: "Authentication Design".to_string(),
            reason: Reason::Alias,
        };
        let json = serde_json::to_string(&suggestion).expect("serializes");
        assert!(json.contains(r#""reason":"alias""#));
        assert_eq!(
            serde_json::from_str::<Suggestion>(&json).unwrap(),
            suggestion
        );
    }

    #[test]
    fn reason_serializes_both_variants() {
        assert_eq!(serde_json::to_string(&Reason::Title).unwrap(), r#""title""#);
    }
}
