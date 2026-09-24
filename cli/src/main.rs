//! `brainbag` — backup, time travel, and store-contract tooling for the
//! basic-memory Markdown store.
//!
//! The clap surface and the exit-code contract are wired here. Lint/migrate
//! are scaffold stubs for the store-contract engine (brainbag store format
//! spec v1); backup/restore/timetravel are stubs for the restic-backed
//! backup & time-travel layer.

mod cli;
mod engine;
mod exit;
mod migrate;
mod store;

use std::path::{Path, PathBuf};

use clap::Parser;

use crate::cli::{Cli, Command};
use crate::exit::ExitCode;
use crate::store::ProjectDir;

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
        Command::Backup {
            store,
            keep_daily,
            keep_weekly,
            keep_monthly,
            no_prune,
            quiet,
        } => backup_stub(
            store.as_deref(),
            keep_daily,
            keep_weekly,
            keep_monthly,
            !no_prune,
            quiet,
        ),
        Command::Restore {
            snapshot,
            target,
            force,
        } => restore_stub(snapshot.as_deref(), target.as_deref(), force),
        Command::Timetravel {
            query,
            as_of,
            json,
            limit,
        } => timetravel_stub(&query, as_of.as_deref(), json, limit),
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

/// Backup stub: resolve the snapshot sources — `--store`, else every
/// registered project directory — print the plan, exit 0. `--quiet` prints
/// errors only.
fn backup_stub(
    store_override: Option<&Path>,
    keep_daily: u32,
    keep_weekly: u32,
    keep_monthly: u32,
    prune: bool,
    quiet: bool,
) -> ExitCode {
    match backup_sources(store_override) {
        Ok(sources) => {
            if !quiet {
                for source in &sources {
                    eprintln!("brainbag backup: store dir {}", source.display());
                }
                eprintln!(
                    "brainbag backup: not implemented yet (scaffold); would snapshot \
                     {} source(s) and apply retention (keep-daily {keep_daily}, \
                     keep-weekly {keep_weekly}, keep-monthly {keep_monthly}, {})",
                    sources.len(),
                    if prune { "prune" } else { "no-prune" },
                );
            }
            ExitCode::Success
        }
        Err(message) => {
            eprintln!("brainbag backup: {message}");
            ExitCode::ToolError
        }
    }
}

/// The snapshot sources: the `--store` override (verified readable), else
/// every live store directory the locator resolves.
fn backup_sources(store_override: Option<&Path>) -> Result<Vec<PathBuf>, String> {
    match store_override {
        Some(path) => {
            // read_dir is the honest readability check: the path exists, is
            // a directory, and opens.
            std::fs::read_dir(path)
                .map_err(|error| format!("cannot read store path {}: {error}", path.display()))?;
            Ok(vec![path.to_path_buf()])
        }
        None => {
            let locations = store::locate()
                .map_err(|message| format!("cannot resolve store directories: {message}"))?;
            Ok(locations
                .project_dirs
                .into_iter()
                .map(|dir| dir.path)
                .collect())
        }
    }
}

/// Restore stub: print the materialization plan, exit 0. Restoring over the
/// live store is refused without `--force`.
fn restore_stub(snapshot: Option<&str>, target: Option<&Path>, force: bool) -> ExitCode {
    let target = target
        .map(Path::to_path_buf)
        .unwrap_or_else(default_restore_target);
    match store::locate() {
        Ok(locations) => {
            if !force && is_live_store_path(&target, &locations.project_dirs) {
                eprintln!(
                    "brainbag restore: refusing to restore over the live store at {}; \
                     pass --force to overwrite it",
                    target.display()
                );
                return ExitCode::ToolError;
            }
        }
        Err(message) => {
            // Restore works from the snapshot repository, not the live
            // store; the guard just cannot be checked, so surface why.
            eprintln!("brainbag restore: note: live-store guard unavailable, {message}");
        }
    }
    eprintln!(
        "brainbag restore: not implemented yet (scaffold); would materialize \
         snapshot {} into {} (force: {force})",
        snapshot.unwrap_or("latest"),
        target.display()
    );
    ExitCode::Success
}

/// The default restore target: a fresh temp dir, never the live store.
fn default_restore_target() -> PathBuf {
    std::env::temp_dir().join(format!("brainbag-restore-{}", std::process::id()))
}

/// True when `target` resolves to one of the live store directories.
fn is_live_store_path(target: &Path, dirs: &[ProjectDir]) -> bool {
    let target_key = std::fs::canonicalize(target).unwrap_or_else(|_| target.to_path_buf());
    dirs.iter().any(|dir| {
        let live_key = std::fs::canonicalize(&dir.path).unwrap_or_else(|_| dir.path.clone());
        live_key == target_key
    })
}

/// Timetravel stub: resolve a readable store, print the recall plan, exit 0.
fn timetravel_stub(query: &str, as_of: Option<&str>, json: bool, limit: u32) -> ExitCode {
    match store::locate() {
        Ok(locations) => {
            for dir in &locations.project_dirs {
                if std::fs::read_dir(&dir.path).is_ok() {
                    eprintln!(
                        "brainbag timetravel: readable store at {}; not implemented yet (scaffold); \
                         would recall {query:?} as of {} (json: {json}, limit: {limit})",
                        dir.path.display(),
                        as_of.unwrap_or("the live store"),
                    );
                    return ExitCode::Success;
                }
            }
            eprintln!(
                "brainbag timetravel: no readable store directory (config: {})",
                locations.config_path.display()
            );
            ExitCode::ToolError
        }
        Err(message) => {
            eprintln!("brainbag timetravel: {message}");
            ExitCode::ToolError
        }
    }
}

/// Resolves the store root: the explicit argument, else the default store.
fn resolve_store_path(store_path: Option<&Path>) -> Result<std::path::PathBuf, String> {
    let path = match store_path {
        Some(path) => path.to_path_buf(),
        None => store::default_store_dir()?,
    };
    // read_dir is the honest readability check: the path exists, is a
    // directory, and opens.
    std::fs::read_dir(&path)
        .map_err(|error| format!("cannot read store path {}: {error}", path.display()))?;
    Ok(path)
}
