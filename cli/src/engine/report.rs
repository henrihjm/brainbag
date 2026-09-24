//! Findings and the report's two renderings: spec JSON and human text.

use serde::Serialize;

use crate::engine::severity::Severity;

/// One lint finding. `line` is present only when the rule can point at the
/// offending content inside the file; the JSON shape is the spec's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Finding {
    pub rule: String,
    pub severity: Severity,
    pub file: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    pub message: String,
}

impl Finding {
    /// Builds a finding for a catalog rule. `line` stays unset unless the
    /// rule can point at the offending line.
    pub fn new(
        rule: &'static str,
        severity: Severity,
        file: impl Into<String>,
        line: Option<usize>,
        message: impl Into<String>,
    ) -> Self {
        Finding {
            rule: rule.to_string(),
            severity,
            file: file.into(),
            line,
            message: message.into(),
        }
    }
}

/// Finding counts by severity — the JSON summary's field order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct Summary {
    pub errors: usize,
    pub warnings: usize,
    pub info: usize,
}

impl Summary {
    pub fn of(findings: &[Finding]) -> Self {
        let mut summary = Summary::default();
        for finding in findings {
            match finding.severity {
                Severity::Error => summary.errors += 1,
                Severity::Warning => summary.warnings += 1,
                Severity::Info => summary.info += 1,
            }
        }
        summary
    }
}

/// The lint report. Field order is the spec's JSON shape; nothing else is
/// serialized, so CI and third-party tools can parse it verbatim.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LintReport {
    pub tool: &'static str,
    pub spec_version: u32,
    pub store: String,
    pub findings: Vec<Finding>,
    pub summary: Summary,
}

impl LintReport {
    /// The spec's machine-readable rendering.
    pub fn to_json_string(&self) -> String {
        serde_json::to_string_pretty(self).expect("lint report serialization cannot fail")
    }

    /// Human-readable rendering: one line per finding, then a one-line footer.
    pub fn render_human(&self, notes_scanned: usize) -> String {
        let mut out = String::new();
        for finding in &self.findings {
            let location = match finding.line {
                Some(line) => format!("{}:{}", finding.file, line),
                None => finding.file.clone(),
            };
            out.push_str(&format!(
                "{} [{}] {}: {}\n",
                finding.severity.as_str(),
                finding.rule,
                location,
                finding.message
            ));
        }
        let note_word = if notes_scanned == 1 { "note" } else { "notes" };
        if self.findings.is_empty() {
            out.push_str(&format!(
                "scanned {notes_scanned} {note_word}: no findings\n"
            ));
        } else {
            out.push_str(&format!(
                "scanned {notes_scanned} {note_word}: {} errors, {} warnings, {} info\n",
                self.summary.errors, self.summary.warnings, self.summary.info
            ));
        }
        out
    }
}
