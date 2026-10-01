// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

//! Command-line surface of the `brainbag` binary (clap derive).
//!
//! Flags are parsed and validated here; their behavior lands in the engine
//! and migration modules. The contract is specified in the brainbag store
//! format spec v1.

use std::path::PathBuf;

use clap::{Parser, Subcommand, ValueEnum};

/// Store-contract tooling for the brainbag Markdown store: lint and migrate.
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
