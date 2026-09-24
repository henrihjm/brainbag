//! `brainbag` — tooling for the brainbag Markdown store.
//!
//! Store-contract commands (lint, migrate) and the git-native sync engine
//! (`sync`) dispatch here. The clap surface and the exit-code contract are
//! wired in this crate; the conformance engine and the migration registry
//! land in later subtasks (see the brainbag store format spec v1), and the
//! sync engine builds up across its own subtasks (see the git-native sync
//! engine spec).

mod cli;
mod engine;
mod exit;
mod migrate;
mod sync;

use std::path::Path;

use clap::Parser;

use crate::cli::{Cli, Command};
use crate::exit::ExitCode;

fn main() -> std::process::ExitCode {
    let cli = Cli::parse();
    run(cli).into()
}

/// Dispatches a parsed invocation. Scaffold stubs: resolve the store path,
/// print a not-implemented notice to stderr, and exit 0.
fn run(cli: Cli) -> ExitCode {
    match cli.command {
        Command::Lint {
            store_path,
            format,
            error_on,
        } => stub(
            "lint",
            store_path.as_deref(),
            format_args!(
                "would report findings as {format} and fail at {error_on} severity and above"
            ),
        ),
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
        Command::Sync { action } => sync::dispatch(action),
    }
}

/// Shared scaffold stub for both subcommands.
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
        Ok(home) if !home.is_empty() => Ok(std::path::Path::new(&home).join("basic-memory")),
        _ => Err("$HOME is unset; pass a store path explicitly".to_string()),
    }
}
