//! The version rules: nudge grandfathered v0 notes (`note.version-missing`),
//! refuse unknown futures (`version.unknown-future`).

use crate::engine::note::FormatVersion;
use crate::engine::report::Finding;
use crate::engine::rules::Rule;
use crate::engine::severity::Severity;
use crate::engine::store::Store;

pub struct NoteVersionMissing;

impl Rule for NoteVersionMissing {
    fn id(&self) -> &'static str {
        "note.version-missing"
    }

    fn severity(&self) -> Severity {
        Severity::Warning
    }

    /// Fires on an absent `format_version` only — an explicit 0 is a declared
    /// v0 note, not an unstamped one.
    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .parsed()
            .filter(|note| note.format_version() == FormatVersion::Absent)
            .map(|note| {
                Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    None,
                    "no format_version field: the note is grandfathered as v0; run `brainbag migrate --to=1`",
                )
            })
            .collect()
    }
}

pub struct VersionUnknownFuture;

impl Rule for VersionUnknownFuture {
    fn id(&self) -> &'static str {
        "version.unknown-future"
    }

    fn severity(&self) -> Severity {
        Severity::Error
    }

    /// A version outside the registry is refused, not guessed at: this rule's
    /// finding is the note's only evaluation.
    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .parsed()
            .filter_map(|note| match note.format_version() {
                FormatVersion::Unsupported(raw) => Some(Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    note.line_of_key("format_version"),
                    format!("format_version {raw} is not in the supported registry {{0, 1}}"),
                )),
                _ => None,
            })
            .collect()
    }
}
