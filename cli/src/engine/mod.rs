//! The store-contract engine: scan a store read-only, run the rule registry,
//! and assemble the lint report.
//!
//! The normative contract is the brainbag store format spec v1; the fixture
//! corpus under `store-format/fixtures/` is its executable expectation.

mod note;
mod report;
mod rules;
mod severity;
mod store;

use std::path::Path;

pub use severity::Severity;

use crate::engine::store::{Store, StoreError};

/// A completed lint run: the report plus the scan size the human footer cites.
pub struct LintOutcome {
    pub report: report::LintReport,
    pub notes_scanned: usize,
}

/// Lints a store. Reads never write: the store is only ever scanned.
pub fn run(store_root: &Path) -> Result<LintOutcome, StoreError> {
    let store = Store::scan(store_root)?;
    let mut findings = Vec::new();
    for rule in rules::registry() {
        findings.extend(rule.check(&store));
    }
    // Stable output independent of registry and map iteration order.
    findings.sort_by(|a, b| (&a.file, &a.rule).cmp(&(&b.file, &b.rule)));
    let summary = report::Summary::of(&findings);
    let lint_report = report::LintReport {
        tool: "brainbag-lint",
        spec_version: 1,
        store: store_root.display().to_string(),
        findings,
        summary,
    };
    Ok(LintOutcome {
        report: lint_report,
        notes_scanned: store.notes_scanned(),
    })
}
