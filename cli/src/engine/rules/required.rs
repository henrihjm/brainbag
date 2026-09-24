//! The v1 presence rules: `title.required`, `permalink.required`,
//! `type.required`. Each fires when its field is absent, empty, or not a
//! string; v0 notes are grandfathered and skipped.

use crate::engine::report::Finding;
use crate::engine::rules::{Rule, is_non_empty_string};
use crate::engine::severity::Severity;
use crate::engine::store::Store;

pub struct TitleRequired;

impl Rule for TitleRequired {
    fn id(&self) -> &'static str {
        "title.required"
    }

    fn severity(&self) -> Severity {
        Severity::Error
    }

    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .parsed()
            .filter(|note| note.format_version().is_v1())
            .filter(|note| !is_non_empty_string(note.field("title")))
            .map(|note| {
                Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    None,
                    "title is required at format_version 1: a non-empty display name",
                )
            })
            .collect()
    }
}

pub struct PermalinkRequired;

impl Rule for PermalinkRequired {
    fn id(&self) -> &'static str {
        "permalink.required"
    }

    fn severity(&self) -> Severity {
        Severity::Error
    }

    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .parsed()
            .filter(|note| note.format_version().is_v1())
            .filter(|note| !is_non_empty_string(note.field("permalink")))
            .map(|note| {
                Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    None,
                    "permalink is required at format_version 1: the note's stable store-wide ID",
                )
            })
            .collect()
    }
}

pub struct TypeRequired;

impl Rule for TypeRequired {
    fn id(&self) -> &'static str {
        "type.required"
    }

    fn severity(&self) -> Severity {
        Severity::Error
    }

    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .parsed()
            .filter(|note| note.format_version().is_v1())
            .filter(|note| !is_non_empty_string(note.field("type")))
            .map(|note| {
                Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    None,
                    "type is required at format_version 1; `brainbag migrate --to=1` stamps `note`",
                )
            })
            .collect()
    }
}
