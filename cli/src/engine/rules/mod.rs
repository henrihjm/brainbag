//! The lint rule catalog: one `Rule` per catalog entry, each reporting the
//! findings it observes on a scanned store.
//!
//! Extensibility point: the link subtask registers `link.dangling` (wikilink
//! parsing, the four-step resolution ladder, derived backlinks) here — a new
//! rule against the same `Store` view, no engine refactor.

mod folder;
mod parse;
mod permalink;
mod required;
mod timestamps;
mod version;

use crate::engine::report::Finding;
use crate::engine::severity::Severity;
use crate::engine::store::Store;

/// One lint rule. `check` sees the whole scanned store: per-note rules iterate
/// `store.parsed()`, store-wide rules (permalink uniqueness today, links next)
/// index across notes. Rules report findings only under their own ID.
pub trait Rule {
    /// The catalog ID, e.g. `permalink.duplicate`.
    fn id(&self) -> &'static str;

    /// The catalog severity.
    fn severity(&self) -> Severity;

    /// Evaluates the rule against a scanned store.
    fn check(&self, store: &Store) -> Vec<Finding>;
}

/// The registry in catalog order.
///
/// Version gating: v0 notes (no `format_version`) are grandfathered and
/// receive only the `note.version-missing` warning; unsupported versions
/// produce `version.unknown-future` and skip v1 checks. Two rules apply at
/// every version: `frontmatter.parse` (nothing else can evaluate a note that
/// did not parse) and `permalink.duplicate` (the spec keeps uniqueness
/// store-wide, any version).
pub fn registry() -> Vec<Box<dyn Rule>> {
    vec![
        Box::new(parse::FrontmatterParse),
        Box::new(required::TitleRequired),
        Box::new(required::PermalinkRequired),
        Box::new(permalink::PermalinkDuplicate),
        Box::new(permalink::PermalinkShape),
        Box::new(required::TypeRequired),
        Box::new(timestamps::TimestampsOrder),
        Box::new(version::NoteVersionMissing),
        Box::new(version::VersionUnknownFuture),
        Box::new(folder::FolderFilenameDivergence),
        // link.dangling registers here in the link subtask.
    ]
}

/// True when the field is present, a YAML string, and non-empty after
/// trimming — the bar every string-typed contract field must clear.
fn is_non_empty_string(value: Option<&serde_yaml::Value>) -> bool {
    value
        .and_then(serde_yaml::Value::as_str)
        .is_some_and(|raw| !raw.trim().is_empty())
}
