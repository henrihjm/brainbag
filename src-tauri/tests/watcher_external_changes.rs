//! External change detection (spec verification row #4, core half).
//!
//! The watcher must capture every change any tool makes to the vault —
//! Claude, Cursor, Obsidian, a shell. These tests write through plain
//! `std::fs` into a tempdir vault (an external writer, not the app's own
//! CRUD) and require the coalesced event on the other side of the debounce
//! well inside the spec's ~2s bound. They also pin the noise contract:
//! non-Markdown files and hidden dot-entries never produce events, and a
//! burst of rewrites coalesces into one event per note.

use std::fs;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

use brainbag_lib::watcher::{start_watching, EventKind, VaultChangedEvent, VaultWatcher};

/// An external write must be reported within ~2s (spec #4); 5s is the
/// failure-detection bound, far beyond the debounce plus CI jitter.
const REPORT_TIMEOUT: Duration = Duration::from_secs(5);

/// Quiet long enough for any stray event to have flushed (debounce is
/// 300ms): a wait of this length ending in `Timeout` means "no events".
const QUIET: Duration = Duration::from_millis(1500);

/// A tempdir vault under an armed watcher, with events arriving on `rx`.
/// `dirs` are subdirectories created BEFORE the watcher arms — a file
/// written into a brand-new directory can race the backend's registration
/// of that directory and go unreported (documented MVP gap).
struct Watched {
    _dir: tempfile::TempDir,
    _watcher: VaultWatcher,
    rx: Receiver<VaultChangedEvent>,
}

fn watched_vault(dirs: &[&str]) -> Watched {
    let dir = tempfile::TempDir::new().expect("tempdir");
    for sub in dirs {
        fs::create_dir_all(dir.path().join(sub)).expect("mkdir");
    }
    let (tx, rx) = channel();
    let watcher = start_watching(dir.path().to_path_buf(), move |event| {
        let _ = tx.send(event.clone());
    })
    .expect("watcher starts on a real folder");
    Watched {
        _dir: dir,
        _watcher: watcher,
        rx,
    }
}

/// Wait until an event for `path` with `kind` arrives, skipping unrelated
/// events along the way. Panics with context when nothing arrives in time.
fn expect_event(
    rx: &Receiver<VaultChangedEvent>,
    path: &str,
    kind: EventKind,
) -> VaultChangedEvent {
    let deadline = Instant::now() + REPORT_TIMEOUT;
    loop {
        // `recv_deadline` is still unstable; a computed remaining budget is
        // the stable equivalent.
        let remaining = deadline.saturating_duration_since(Instant::now());
        match rx.recv_timeout(remaining) {
            Ok(event) if event.path == path && event.kind == kind => return event,
            Ok(_other) => continue,
            Err(RecvTimeoutError::Timeout) => {
                panic!("no {kind:?} event for {path:?} within {REPORT_TIMEOUT:?}")
            }
            Err(RecvTimeoutError::Disconnected) => panic!("watcher thread exited early"),
        }
    }
}

/// Assert the stream goes quiet: no further event within [`QUIET`].
fn expect_quiet(rx: &Receiver<VaultChangedEvent>) {
    match rx.recv_timeout(QUIET) {
        Ok(event) => panic!("unexpected event after the change settled: {event:?}"),
        Err(RecvTimeoutError::Timeout) => {}
        Err(RecvTimeoutError::Disconnected) => panic!("watcher thread exited early"),
    }
}

#[test]
fn external_create_modify_delete_emit_one_event_each() {
    let watched = watched_vault(&["notes"]);
    let note = watched._dir.path().join("notes/standup.md");

    // External create.
    fs::write(&note, "# Standup\n\nbody\n").expect("create");
    let created = expect_event(&watched.rx, "notes/standup.md", EventKind::Created);
    assert!(created.at > 0, "created event must carry a timestamp");
    expect_quiet(&watched.rx);

    // External modify.
    fs::write(&note, "# Standup\n\nedited body\n").expect("modify");
    expect_event(&watched.rx, "notes/standup.md", EventKind::Modified);
    expect_quiet(&watched.rx);

    // External delete.
    fs::remove_file(&note).expect("delete");
    expect_event(&watched.rx, "notes/standup.md", EventKind::Deleted);
    expect_quiet(&watched.rx);
}

#[test]
fn a_burst_of_rewrites_coalesces_into_one_modified_event() {
    let watched = watched_vault(&[]);
    let note = watched._dir.path().join("burst.md");

    // Seed the file and drain its creation, so the burst starts from a
    // closed debounce window.
    fs::write(&note, "v0\n").expect("seed");
    expect_event(&watched.rx, "burst.md", EventKind::Created);
    expect_quiet(&watched.rx);

    // Ten quick rewrites, all inside one debounce window.
    for version in 1..=10 {
        fs::write(&note, format!("v{version}\n")).expect("rewrite");
        thread::sleep(Duration::from_millis(15));
    }

    expect_event(&watched.rx, "burst.md", EventKind::Modified);
    // One event, not ten: nothing else for this path within the window.
    expect_quiet(&watched.rx);
}

#[test]
fn non_markdown_and_hidden_entries_never_produce_events() {
    let watched = watched_vault(&[]);

    fs::write(watched._dir.path().join("not-a-note.txt"), "noise\n").expect("txt");
    fs::create_dir_all(watched._dir.path().join(".obsidian")).expect("mkdir");
    fs::write(watched._dir.path().join(".obsidian/config.md"), "noise\n").expect("hidden md");
    fs::create_dir_all(watched._dir.path().join(".git")).expect("mkdir");
    fs::write(
        watched._dir.path().join(".git/HEAD"),
        "ref: refs/heads/main\n",
    )
    .expect("git");

    expect_quiet(&watched.rx);
}

#[test]
fn missing_vault_roots_are_refused_not_watched() {
    let dir = tempfile::TempDir::new().expect("tempdir");
    let missing = dir.path().join("does-not-exist");
    let result = start_watching(missing, |_event| {});
    assert!(result.is_err(), "watching a missing folder must fail");
}
