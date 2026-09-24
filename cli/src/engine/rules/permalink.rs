//! The permalink rules: store-wide uniqueness (`permalink.duplicate`) and the
//! kebab-segment shape (`permalink.shape`).

use std::collections::HashMap;

use crate::engine::note::Note;
use crate::engine::report::Finding;
use crate::engine::rules::{Rule, is_non_empty_string};
use crate::engine::severity::Severity;
use crate::engine::store::Store;

pub struct PermalinkDuplicate;

impl Rule for PermalinkDuplicate {
    fn id(&self) -> &'static str {
        "permalink.duplicate"
    }

    fn severity(&self) -> Severity {
        Severity::Error
    }

    /// Store-wide uniqueness at every version: every member of a duplicate set
    /// is flagged, not just the latecomer — any of them may be the one to fix.
    fn check(&self, store: &Store) -> Vec<Finding> {
        let mut by_permalink: HashMap<&str, Vec<&Note>> = HashMap::new();
        for note in store.parsed() {
            if let Some(permalink) = note
                .string_field("permalink")
                .filter(|raw| !raw.is_empty())
            {
                by_permalink.entry(permalink).or_default().push(note);
            }
        }
        let mut findings = Vec::new();
        for (permalink, members) in &by_permalink {
            if members.len() < 2 {
                continue;
            }
            for note in members {
                let others: Vec<&str> = members
                    .iter()
                    .map(|member| member.path.as_str())
                    .filter(|path| *path != note.path)
                    .collect();
                findings.push(Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    note.line_of_key("permalink"),
                    format!(
                        "permalink '{permalink}' also defined by {}",
                        others.join(", ")
                    ),
                ));
            }
        }
        findings
    }
}

pub struct PermalinkShape;

impl Rule for PermalinkShape {
    fn id(&self) -> &'static str {
        "permalink.shape"
    }

    fn severity(&self) -> Severity {
        Severity::Warning
    }

    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .parsed()
            .filter(|note| note.format_version().is_v1())
            .filter_map(|note| {
                // Absent or empty permalinks are `permalink.required`'s business.
                let permalink = note.string_field("permalink")?;
                if is_kebab_permalink(permalink) {
                    return None;
                }
                Some(Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    note.line_of_key("permalink"),
                    format!(
                        "permalink '{permalink}' does not match the kebab-segment pattern ^[a-z0-9]+([-/][a-z0-9]+)*$"
                    ),
                ))
            })
            .collect()
    }
}

/// The spec's permalink shape `^[a-z0-9]+([-/][a-z0-9]+)*$` without a regex
/// dependency: non-empty, and every `-`/`/`-separated segment is non-empty
/// ASCII lowercase-and-digits.
fn is_kebab_permalink(value: &str) -> bool {
    !value.is_empty()
        && value.split(['-', '/']).all(|segment| {
            !segment.is_empty()
                && segment
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
}

#[cfg(test)]
mod tests {
    use super::is_kebab_permalink;

    #[test]
    fn kebab_shape_matches_the_spec_pattern() {
        for shape in [
            "auth-flow-decisions",
            "a",
            "nested/permalink",
            "v2-note",
            "minimal-v1",
        ] {
            assert!(is_kebab_permalink(shape), "{shape} should match");
        }
        for shape in [
            "",
            "-lead",
            "trail-",
            "Bad-Permalink-Shape",
            "double--dash",
            "sp ace",
            "under_score",
        ] {
            assert!(!is_kebab_permalink(shape), "{shape} should not match");
        }
    }
}
