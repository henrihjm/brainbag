//! `frontmatter.parse` — the parse-failure verdict, applied to every note the
//! scanner could not split into front matter and body.

use crate::engine::report::Finding;
use crate::engine::rules::Rule;
use crate::engine::severity::Severity;
use crate::engine::store::Store;

pub struct FrontmatterParse;

impl Rule for FrontmatterParse {
    fn id(&self) -> &'static str {
        "frontmatter.parse"
    }

    fn severity(&self) -> Severity {
        Severity::Error
    }

    fn check(&self, store: &Store) -> Vec<Finding> {
        store
            .unparseable()
            .map(|note| {
                Finding::new(
                    self.id(),
                    self.severity(),
                    note.path.clone(),
                    note.line,
                    note.reason.clone(),
                )
            })
            .collect()
    }
}
