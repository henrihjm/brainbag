//! `brainbag sync` — the git-native sync engine's CLI surface.
//!
//! Owns the sync subcommand dispatch plus the engine's user-facing
//! primitives: brainbag-owned config, store discovery, and the cycle lock.
//! The sync cycle, bootstrap, scheduling, and diagnostics land in their own
//! subtasks — until then `run` exercises the real prelude (config,
//! discovery, lock) and the other subcommands are explicit
//! not-implemented stubs.

mod config;
mod discovery;
mod lock;
mod paths;

use std::fmt;
use std::path::Path;

use crate::cli::SyncAction;
use crate::exit::ExitCode;

/// Dispatches a `brainbag sync <action>` invocation.
pub(crate) fn dispatch(action: SyncAction) -> ExitCode {
    match action {
        SyncAction::Init => store_stub(
            "sync init",
            "git-init the store in place, wire a private remote, first push, and install the schedule unit",
        ),
        SyncAction::Join => store_stub(
            "sync join",
            "fetch the remote, per-note merge colliding local notes, and check out the result",
        ),
        SyncAction::Run => run(),
        SyncAction::Status => store_stub(
            "sync status",
            "report dirty files, ahead/behind, last sync, pending conflicts",
        ),
        SyncAction::Doctor => store_stub(
            "sync doctor",
            "check git identity, remote reachability, schedule state, and the cycle log",
        ),
        SyncAction::Enable => stub(
            "sync enable",
            "load the launchd agent or enable the systemd user timer",
        ),
        SyncAction::Disable => stub(
            "sync disable",
            "unload the launchd agent or disable the systemd user timer",
        ),
    }
}

/// One sync cycle's prelude — real already: load the config, discover the
/// store, and take the cycle lock. The cycle body (commit local work,
/// rebase, per-note merge, push) is a later subtask.
fn run() -> ExitCode {
    // Missing config file → defaults, said out loud so provenance stays honest.
    let (config, from_defaults) = match config::load() {
        Ok(loaded) => loaded,
        Err(error) => return fail("sync run", error),
    };
    if from_defaults {
        eprintln!("brainbag sync run: no config file yet, using defaults (run `brainbag sync init` to write one)");
    }

    // Discover the store. Never created.
    let vault_override = std::env::var("PT_VAULT_DIR").ok();
    let config_store: Option<&Path> = if from_defaults {
        None
    } else {
        Some(&config.store_path)
    };
    let store = match discovery::discover(vault_override.as_deref(), config_store) {
        Ok(store) => store,
        Err(error) => return fail("sync run", error),
    };

    // Cycle lock: a live cycle wins; we skip cleanly (spec, cycle step 1).
    let lock_path = match lock::default_lock_path() {
        Ok(path) => path,
        Err(error) => return fail("sync run", error),
    };
    match lock::CycleLock::acquire(&lock_path) {
        Ok(Some(cycle)) => {
            eprintln!(
                "brainbag sync run: store at {} (from {}), lock at {}; cycle not implemented yet (planned subtask)",
                store.path.display(),
                store.source,
                cycle.path().display()
            );
            drop(cycle);
            ExitCode::Success
        }
        Ok(None) => {
            eprintln!(
                "brainbag sync run: another cycle holds {}; skipping",
                lock_path.display()
            );
            ExitCode::Success
        }
        Err(error) => fail("sync run", error),
    }
}

/// Store-dependent scaffold stub: discovery is real (config, PT_VAULT_DIR,
/// never creating the store), the behavior behind it is not yet.
fn store_stub(name: &str, plan: &str) -> ExitCode {
    let (config, from_defaults) = match config::load() {
        Ok(loaded) => loaded,
        Err(error) => return fail(name, error),
    };
    let vault_override = std::env::var("PT_VAULT_DIR").ok();
    let config_store: Option<&Path> = if from_defaults {
        None
    } else {
        Some(&config.store_path)
    };
    match discovery::discover(vault_override.as_deref(), config_store) {
        Ok(store) => {
            eprintln!(
                "brainbag {name}: store at {} (from {}); not implemented yet (planned subtask); will {plan}",
                store.path.display(),
                store.source
            );
            ExitCode::Success
        }
        Err(error) => fail(name, error),
    }
}

/// Free-standing scaffold stub (no store needed): report the plan, exit 0.
fn stub(name: &str, plan: &str) -> ExitCode {
    eprintln!("brainbag {name}: not implemented yet (planned subtask); will {plan}");
    ExitCode::Success
}

/// Reports a failure on stderr with the subcommand's name; a tool error.
fn fail(name: &str, error: impl fmt::Display) -> ExitCode {
    eprintln!("brainbag {name}: {error}");
    ExitCode::ToolError
}
