//! Command-line surface of the `brainbag` binary (clap derive).
//!
//! Flags are parsed and validated here; their behavior lands in the engine,
//! migration, and backup/time-travel modules. The lint/migrate contract is
//! specified in the brainbag store format spec v1; backup/restore/timetravel
//! follow the Backup & time travel spec.

use std::path::PathBuf;

use clap::{Parser, Subcommand, ValueEnum};

/// brainbag — backup, time travel, and store-contract tooling for a
/// basic-memory Markdown store.
#[derive(Debug, Parser)]
#[command(name = "brainbag", version)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Validate a store against the brainbag store contract.
    Lint {
        /// Store root directory. Defaults to ~/basic-memory.
        #[arg(value_name = "STORE_PATH")]
        store_path: Option<PathBuf>,
        /// Output format for findings.
        #[arg(long, value_enum, default_value_t = Format::Human)]
        format: Format,
        /// Minimum finding severity that produces a non-zero exit.
        #[arg(long, value_enum, default_value_t = Severity::Warning)]
        error_on: Severity,
    },
    /// Migrate a store to a target contract version.
    Migrate {
        /// Store root directory. Defaults to ~/basic-memory.
        #[arg(value_name = "STORE_PATH")]
        store_path: Option<PathBuf>,
        /// Target format version.
        #[arg(long, default_value_t = 1)]
        to: u32,
        /// Print a per-file unified diff without writing anything.
        #[arg(long)]
        dry_run: bool,
        /// Write a `.bak` sibling next to each changed file.
        #[arg(long)]
        backup: bool,
    },
    /// Snapshot the store now; apply retention (restic, rsync fallback).
    Backup {
        /// Store root override; defaults to every registered project directory.
        #[arg(long, value_name = "STORE_PATH")]
        store: Option<PathBuf>,
        /// Number of daily snapshots to retain.
        #[arg(long, default_value_t = 7)]
        keep_daily: u32,
        /// Number of weekly snapshots to retain.
        #[arg(long, default_value_t = 5)]
        keep_weekly: u32,
        /// Number of monthly snapshots to retain.
        #[arg(long, default_value_t = 12)]
        keep_monthly: u32,
        /// Skip the retention prune pass after the snapshot.
        #[arg(long)]
        no_prune: bool,
        /// Print errors only (for cron).
        #[arg(long)]
        quiet: bool,
    },
    /// Materialize a snapshot (default: latest) into a fresh temp dir.
    Restore {
        /// Snapshot id or name; defaults to the latest snapshot.
        #[arg(value_name = "SNAPSHOT")]
        snapshot: Option<String>,
        /// Destination directory; defaults to a fresh temp dir.
        #[arg(long, value_name = "DIR")]
        target: Option<PathBuf>,
        /// Allow restoring over the live store.
        #[arg(long)]
        force: bool,
    },
    /// Answer: what did I know about <query> as of <date>?
    Timetravel {
        /// Recall question; may embed a date phrase such as "in March".
        query: String,
        /// Explicit date expression; overrides any date phrase in the query.
        #[arg(long = "as", value_name = "DATE_EXPR")]
        as_of: Option<String>,
        /// Emit machine-readable JSON.
        #[arg(long)]
        json: bool,
        /// Maximum number of hits to report.
        #[arg(long, default_value_t = 10)]
        limit: u32,
    },
}

/// Output format for findings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum Format {
    /// Human-readable text.
    Human,
    /// Machine-readable JSON for CI and third-party tools.
    Json,
}

impl std::fmt::Display for Format {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.to_possible_value()
            .expect("no skipped variants")
            .get_name()
            .fmt(f)
    }
}

/// Finding severity, ordered so an `--error-on` threshold compares naturally.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, ValueEnum)]
pub enum Severity {
    /// Contract violations.
    Error,
    /// Suspicious but legal.
    Warning,
    /// Hygiene notes.
    Info,
}

impl std::fmt::Display for Severity {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.to_possible_value()
            .expect("no skipped variants")
            .get_name()
            .fmt(f)
    }
}
