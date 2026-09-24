//! `brainbag` — store-contract tooling for the brainbag Markdown store.
//!
//! The lint engine (the `engine` module) implements the brainbag store format
//! spec v1; the migration registry lands in a later subtask.

mod cli;
mod engine;
mod exit;
mod migrate;

use std::path::Path;

use clap::Parser;

use crate::cli::{Cli, Command, Format};
use crate::engine::Severity;
use crate::exit::ExitCode;

fn main() -> std::process::ExitCode {
    let cli = Cli::parse();
    run(cli).into()
}

/// Dispatches a parsed invocation. Migrate remains a scaffold stub until its
/// subtask; lint is the full rule catalog.
fn run(cli: Cli) -> ExitCode {
    match cli.command {
        Command::Lint {
            store_path,
            format,
            error_on,
        } => lint(store_path.as_deref(), format, error_on),
        Command::Migrate {
            store_path,
            to,
            dry_run,
            backup,
        } => stub(
            "migrate",
            store_path.as_deref(),
            format_args!("would migrate to version {to} (dry-run: {dry_run}, backup: {backup})"),
        ),
    }
}

/// The lint subcommand: scan the store, run the rule registry, render, and
/// exit 1 when any finding trips the `--error-on` threshold.
fn lint(store_path: Option<&Path>, format: Format, error_on: Severity) -> ExitCode {
    let root = match resolve_store_path(store_path) {
        Ok(path) => path,
        Err(message) => {
            eprintln!("brainbag lint: {message}");
            return ExitCode::ToolError;
        }
    };
    let outcome = match engine::run(&root) {
        Ok(outcome) => outcome,
        Err(error) => {
            eprintln!("brainbag lint: {error}");
            return ExitCode::ToolError;
        }
    };
    match format {
        Format::Human => print!("{}", outcome.report.render_human(outcome.notes_scanned)),
        Format::Json => println!("{}", outcome.report.to_json_string()),
    }
    if outcome
        .report
        .findings
        .iter()
        .any(|finding| finding.severity.trips(error_on))
    {
        return ExitCode::Findings;
    }
    ExitCode::Success
}

/// Shared scaffold stub for migrate.
fn stub(subcommand: &str, store_path: Option<&Path>, plan: std::fmt::Arguments<'_>) -> ExitCode {
    match resolve_store_path(store_path) {
        Ok(path) => {
            eprintln!(
                "brainbag {subcommand}: readable store at {}; not implemented yet (scaffold); {plan}",
                path.display()
            );
            ExitCode::Success
        }
        Err(message) => {
            eprintln!("brainbag {subcommand}: {message}");
            ExitCode::ToolError
        }
    }
}

/// Resolves the store root: the explicit argument, else the default store.
fn resolve_store_path(store_path: Option<&Path>) -> Result<std::path::PathBuf, String> {
    let path = match store_path {
        Some(path) => path.to_path_buf(),
        None => default_store_path()?,
    };
    // read_dir is the honest readability check: the path exists, is a
    // directory, and opens.
    std::fs::read_dir(&path)
        .map_err(|error| format!("cannot read store path {}: {error}", path.display()))?;
    Ok(path)
}

/// The default store: `~/basic-memory` (the canonical store location).
fn default_store_path() -> Result<std::path::PathBuf, String> {
    match std::env::var("HOME") {
        Ok(home) if !home.is_empty() => {
            Ok(std::path::Path::new(&home).join("basic-memory"))
        }
        _ => Err("$HOME is unset; pass a store path explicitly".to_string()),
    }
}
