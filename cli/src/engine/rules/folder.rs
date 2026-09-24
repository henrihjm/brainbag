//! `folder.filename-divergence` — the filename/permalink hygiene note.

use std::path::Path;

use crate::engine::report::Finding;
use crate::engine::rules::{Rule, is_non_empty_string};
use crate::engine::severity::Severity;
use crate::engine::store::Store;

pub struct FolderFilenameDivergence;

impl Rule for FolderFilenameDivergence {
    fn id(&self) -> &'static str {
        "folder.filename-divergence"
    }

    fn severity(&self) -> Severity {
        Severity::Info
    }

    /// Hygiene only: a note may be moved or renamed while its permalink stays
    /// stable, so divergence stays legal — an info, never an error. Compared
    /// beyond case/dash normalization, the same equivalence the engine's
    /// forgiving alias lookup applies.
    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .parsed()
            .filter(|note| note.format_version().is_v1())
            .filter_map(|note| {
                // Absent or empty permalinks are `permalink.required`'s business.
                let permalink = note.string_field("permalink")?;
                let stem = Path::new(&note.path)
                    .file_stem()?
                    .to_string_lossy()
                    .into_owned();
                if normalize(&stem) == normalize(permalink) {
                    return None;
                }
                Some(Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    None,
                    format!(
                        "filename stem '{stem}' diverges from permalink '{permalink}' beyond case/dash normalization"
                    ),
                ))
            })
            .collect()
    }
}

/// Case/dash normalization: lowercase, `_` and `-` equivalent.
fn normalize(value: &str) -> String {
    value.to_lowercase().replace('_', "-")
}

#[cfg(test)]
mod tests {
    use super::normalize;

    #[test]
    fn normalization_equates_case_and_dashes() {
        assert_eq!(
            normalize("Bad-Permalink-Shape"),
            normalize("bad_permalink_shape")
        );
        assert_eq!(normalize("Full-V1-Nested"), "full-v1-nested");
        assert_ne!(
            normalize("filename-divergence"),
            normalize("note-naming-hygiene")
        );
    }
}
