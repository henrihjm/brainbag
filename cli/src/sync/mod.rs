//! `brainbag sync` — the git-native sync engine's CLI surface.
//!
//! Owns the sync subcommand dispatch plus the engine's user-facing
//! primitives: brainbag-owned config, store discovery, and the cycle lock
//! (added in this subtask). The sync cycle, bootstrap, scheduling, and
//! diagnostics land in their own subtasks — until then the subcommands
//! print explicit not-implemented notices.

use crate::cli::SyncAction;
use crate::exit::ExitCode;

/// Dispatches a `brainbag sync <action>` invocation. Scaffold stubs for now:
/// each prints its plan to stderr and exits 0.
pub(crate) fn dispatch(action: SyncAction) -> ExitCode {
    match action {
        SyncAction::Init => stub(
            "sync init",
            "git-init the store in place, wire a private remote, first push, and install the schedule unit",
        ),
        SyncAction::Join => stub(
            "sync join",
            "fetch the remote, per-note merge colliding local notes, and check out the result",
        ),
        SyncAction::Run => stub(
            "sync run",
            "run one sync cycle: commit local work, rebase, per-note merge, push",
        ),
        SyncAction::Status => stub(
            "sync status",
            "report dirty files, ahead/behind, last sync, pending conflicts",
        ),
        SyncAction::Doctor => stub(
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

/// Shared scaffold stub for the sync subcommands.
fn stub(name: &str, plan: &str) -> ExitCode {
    eprintln!("brainbag {name}: not implemented yet (planned subtask); will {plan}");
    ExitCode::Success
}
