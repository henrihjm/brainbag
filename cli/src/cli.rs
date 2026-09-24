//! Command-line surface of the `brainbag` binary (clap derive).
//!
//! Flags are parsed and validated here; their behavior lands in the engine
//! and migration modules. The store-contract commands are specified in the
//! brainbag store format spec v1; `sync` is specified in the git-native
//! sync engine spec.

use std::path::PathBuf;

use clap::{Parser, Subcommand, ValueEnum};

/// Tooling for the brainbag Markdown store: store-contract lint and
/// migrate, plus the git-native sync engine.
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
    /// Synchronize the store across machines (git-native sync engine).
    Sync {
        #[command(subcommand)]
        action: SyncAction,
    },
}

/// The `brainbag sync <action>` surface.
#[derive(Debug, Subcommand)]
pub enum SyncAction {
    /// First machine: git-init the store in place, wire a private remote, first push, schedule the daemon.
    Init,
    /// Second machine: fetch the remote, merge colliding local notes, check out the result.
    Join,
    /// Run one sync cycle: commit local work, rebase, per-note merge, push.
    Run,
    /// Report store and sync state (human, or --json for machines).
    Status,
    /// Deep diagnostics: git identity, remote health, schedule state, cycle log.
    Doctor,
    /// Load the launchd agent or enable the systemd user timer.
    Enable,
    /// Unload the launchd agent or disable the systemd user timer.
    Disable,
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
