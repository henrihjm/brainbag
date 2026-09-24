//! Finding severity — the contract's urgency vocabulary, shared by rules,
//! findings, and the `--error-on` exit threshold.

use clap::ValueEnum;
use serde::Serializer;

/// Finding severity. The variants are declared urgency-descending (errors are
/// the most urgent), which is the order the human output, the fixture index,
/// and the spec's rule catalog all use.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, ValueEnum)]
pub enum Severity {
    /// Contract violations.
    Error,
    /// Suspicious but legal.
    Warning,
    /// Hygiene notes.
    Info,
}

impl Severity {
    /// The severity's spelling in human output, JSON, and the fixture index.
    pub fn as_str(self) -> &'static str {
        match self {
            Severity::Error => "error",
            Severity::Warning => "warning",
            Severity::Info => "info",
        }
    }

    /// True when a finding of this severity trips the `--error-on` threshold:
    /// a finding trips everything at its own urgency and above, so `info` is
    /// the most sensitive threshold and `error` the least.
    pub fn trips(self, threshold: Self) -> bool {
        use Severity::{Error, Info, Warning};
        match (self, threshold) {
            (Error, _) => true,
            (Warning, Error) => false,
            (Warning, _) => true,
            (Info, Info) => true,
            (Info, Warning | Error) => false,
        }
    }
}

impl serde::Serialize for Severity {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

#[cfg(test)]
mod tests {
    use super::Severity::{Error, Info, Warning};

    #[test]
    fn error_trips_every_threshold() {
        assert!(Error.trips(Error));
        assert!(Error.trips(Warning));
        assert!(Error.trips(Info));
    }

    #[test]
    fn warning_trips_warning_and_info_thresholds() {
        assert!(!Warning.trips(Error));
        assert!(Warning.trips(Warning));
        assert!(Warning.trips(Info));
    }

    #[test]
    fn info_trips_only_the_info_threshold() {
        assert!(!Info.trips(Error));
        assert!(!Info.trips(Warning));
        assert!(Info.trips(Info));
    }
}
