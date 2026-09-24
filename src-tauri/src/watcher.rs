//! Vault watcher: notify-based change detection for the activity feed.
//!
//! Watches the vault root recursively and turns raw file-system events into
//! [`VaultChangedEvent`]s — the payload pushed to the UI as the Tauri
//! `vault-changed` event and recorded in the bounded [`EventLog`] that backs
//! the activity feed.
//!
//! Honesty rules (spec): every event is what a watch event reported. The
//! watcher can never know *which* tool wrote, so nothing here claims it —
//! the feed says what happened via watch event, never who. Non-Markdown
//! files and hidden folders (`.git`, `.obsidian`, `.basic-memory`) are not
//! notes, so they never produce events.
//!
//! Debouncing: editors save in bursts (temp file + atomic rename, several
//! writes in a row), so raw signals are collected into a window that closes
//! after [`DEBOUNCE`] of quiet, then coalesced into one event per note path
//! (see [`classify`]).
//!
//! Known MVP gaps, both inherent to watch-recursive backends:
//! - Renaming a *folder* moves every note inside it without per-note events
//!   on some backends (inotify reports the directory entry only), so those
//!   notes surface in the feed only via their next own change.
//! - A file written into a *brand-new* directory can race the backend's own
//!   registration of that directory and go unreported; its next change
//!   reports normally. The per-query search and the UI's list refresh on any
//!   event keep the displayed state honest anyway.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;

/// How long a burst window waits for quiet before its events are coalesced
/// and reported. Sliding: every new raw signal re-arms the timer.
const DEBOUNCE: Duration = Duration::from_millis(300);

/// A burst that never quiets (a tool writing continuously) still flushes at
/// least this often, so the feed never starves.
const MAX_WINDOW: Duration = Duration::from_secs(5);

/// How many events the in-memory log retains for the activity feed.
pub const DEFAULT_LOG_CAPACITY: usize = 500;

/// Default page size when the UI asks for recent events.
pub const DEFAULT_FEED_LIMIT: usize = 100;

const NOTE_EXTENSION: &str = "md";

/// What happened to one note — the three kinds the UI contract defines.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EventKind {
    Created,
    Modified,
    Deleted,
}

/// One observed vault change: the exact `vault-changed` payload and the
/// activity-feed row. `at` is epoch seconds, matching `Note::updated_at`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct VaultChangedEvent {
    pub kind: EventKind,
    /// Vault-relative path, e.g. `meetings/2026-09-24 standup.md`.
    pub path: String,
    pub at: i64,
}

/// Bounded in-memory log of observed vault changes. The activity feed reads
/// it; it is not persisted — events observed before this app run are not in
/// it, which is the honest scope of "activity".
pub struct EventLog {
    events: Mutex<VecDeque<VaultChangedEvent>>,
    capacity: usize,
}

impl EventLog {
    pub fn new(capacity: usize) -> Self {
        Self {
            events: Mutex::new(VecDeque::new()),
            capacity,
        }
    }

    /// Append an event, dropping the oldest beyond the capacity.
    pub fn record(&self, event: VaultChangedEvent) {
        let mut events = self.events.lock().expect("event log mutex");
        events.push_back(event);
        while events.len() > self.capacity {
            events.pop_front();
        }
    }

    /// The last `limit` events in chronological order (oldest first).
    pub fn recent(&self, limit: usize) -> Vec<VaultChangedEvent> {
        let events = self.events.lock().expect("event log mutex");
        let skip = events.len().saturating_sub(limit);
        events.iter().skip(skip).cloned().collect()
    }
}

/// Keep-alive guard for a running vault watcher. Dropping it unregisters the
/// watches; the debounce thread then exits on its own (the event channel
/// closes with the inner watcher).
pub struct VaultWatcher {
    _watcher: RecommendedWatcher,
}

/// Watch `root` recursively; coalesced events go to `on_change` from a
/// background thread. Returns a keep-alive guard the caller must hold.
///
/// A missing or unwatchable root is an error; the caller decides what a
/// vault-less app does (the UI has its no-vault state).
pub fn start_watching<F>(root: PathBuf, on_change: F) -> notify::Result<VaultWatcher>
where
    F: Fn(&VaultChangedEvent) + Send + 'static,
{
    // Watch the canonical root so event paths strip cleanly even when the
    // configured path goes through a symlink (macOS /tmp → /private/tmp).
    let root = root.canonicalize().map_err(notify::Error::io)?;

    let (tx, rx) = mpsc::channel();
    let mut watcher = RecommendedWatcher::new(tx, notify::Config::default())?;
    watcher.watch(&root, RecursiveMode::Recursive)?;

    thread::spawn(move || debounce_loop(rx, root, on_change));

    Ok(VaultWatcher { _watcher: watcher })
}

/// Raw watcher signal for one path, before coalescing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RawKind {
    Created,
    Modified,
    Removed,
}

/// Collect the raw signals a notify event contributes to the window.
///
/// Access and `Other` events carry nothing the feed can honestly report and
/// are dropped.
fn raw_kinds(event: &notify::Event) -> Vec<(PathBuf, RawKind)> {
    use notify::event::{ModifyKind, RenameMode};
    use notify::EventKind;

    let tag_all = |kind| {
        event
            .paths
            .iter()
            .map(|path| (path.clone(), kind))
            .collect::<Vec<_>>()
    };
    match &event.kind {
        EventKind::Create(_) => tag_all(RawKind::Created),
        EventKind::Remove(_) => tag_all(RawKind::Removed),
        EventKind::Modify(ModifyKind::Name(RenameMode::From)) => tag_all(RawKind::Removed),
        EventKind::Modify(ModifyKind::Name(RenameMode::To)) => tag_all(RawKind::Created),
        // One combined rename event carrying the old and new paths (some
        // backends report the pair as a single event).
        EventKind::Modify(ModifyKind::Name(RenameMode::Both)) => {
            let mut out = Vec::new();
            if let Some(old) = event.paths.first() {
                out.push((old.clone(), RawKind::Removed));
            }
            if let Some(new) = event.paths.get(1) {
                out.push((new.clone(), RawKind::Created));
            }
            if out.is_empty() {
                tag_all(RawKind::Modified)
            } else {
                out
            }
        }
        // Data/Metadata writes, and Any/unknown rename directions: something
        // about the file changed — `Modified` is the honest ceiling.
        EventKind::Modify(_) => tag_all(RawKind::Modified),
        EventKind::Access(_) | EventKind::Other | EventKind::Any => Vec::new(),
    }
}

/// Classify one path's ordered burst of raw signals into the reported kind.
///
/// Last-signal-wins with two repair rules:
/// - removed last → the note is gone, whatever happened before (`Deleted`);
/// - removed *and* created in the same burst → an in-place replacement
///   (editors save atomically: rename the old file out, the new one in)
///   → `Modified`, not the misleading `created` after `deleted`.
fn classify(kinds: &[RawKind]) -> Option<EventKind> {
    let last = kinds.last()?;
    let saw_create = kinds.contains(&RawKind::Created);
    let saw_remove = kinds.contains(&RawKind::Removed);
    Some(match last {
        RawKind::Removed => EventKind::Deleted,
        _ if saw_remove && saw_create => EventKind::Modified,
        _ if saw_create => EventKind::Created,
        _ => EventKind::Modified,
    })
}

/// Vault-relative path of a watcher event path, or `None` when it is not a
/// note the UI tracks: outside the root, inside a hidden dot-entry, or not
/// `.md`. Mirrors the vault scan's skip rules.
fn note_relative(path: &Path, root: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    if rel.as_os_str().is_empty() {
        return None; // the root itself, not a note
    }
    if rel
        .components()
        .any(|c| c.as_os_str().to_string_lossy().starts_with('.'))
    {
        return None; // `.git`, `.obsidian`, `.basic-memory`
    }
    if !rel
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(NOTE_EXTENSION))
    {
        return None;
    }
    Some(rel.to_string_lossy().replace('\\', "/"))
}

/// Coalesce one debounce window into at most one event per note path, sorted
/// by path for determinism. Pure: `at` is injected by the flush.
fn coalesce(window: &[(PathBuf, RawKind)], root: &Path, at: i64) -> Vec<VaultChangedEvent> {
    let mut per_path: Vec<(String, Vec<RawKind>)> = Vec::new();
    for (path, kind) in window {
        let Some(rel) = note_relative(path, root) else {
            continue;
        };
        match per_path.iter_mut().find(|(known, _)| *known == rel) {
            Some((_, kinds)) => kinds.push(*kind),
            None => per_path.push((rel, vec![*kind])),
        }
    }
    let mut events = per_path
        .into_iter()
        .filter_map(|(path, kinds)| {
            Some(VaultChangedEvent {
                kind: classify(&kinds)?,
                path,
                at,
            })
        })
        .collect::<Vec<_>>();
    events.sort_by(|a, b| a.path.cmp(&b.path));
    events
}

/// The debounce thread's loop: collect raw signals into a window, flush it
/// after [`DEBOUNCE`] of quiet (or [`MAX_WINDOW`] of continuous noise).
fn debounce_loop<F: Fn(&VaultChangedEvent)>(
    rx: mpsc::Receiver<notify::Result<notify::Event>>,
    root: PathBuf,
    on_change: F,
) {
    let mut window: Vec<(PathBuf, RawKind)> = Vec::new();
    let mut opened: Option<Instant> = None;
    loop {
        match rx.recv_timeout(DEBOUNCE) {
            Ok(Ok(event)) => {
                opened.get_or_insert_with(Instant::now);
                window.extend(raw_kinds(&event));
                if opened.is_some_and(|opened_at| opened_at.elapsed() >= MAX_WINDOW) {
                    flush(&mut window, &mut opened, &root, &on_change);
                }
            }
            // Backend hiccup (e.g. watch table full): surfaced, not fatal —
            // the next event re-arms the loop.
            Ok(Err(err)) => eprintln!("vault watcher error: {err}"),
            // The burst ended: coalesce and report.
            Err(mpsc::RecvTimeoutError::Timeout) => {
                flush(&mut window, &mut opened, &root, &on_change);
            }
            // The watcher was dropped: stop watching, exit the thread.
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
}

/// Report the window's coalesced events through `on_change` and close it.
fn flush<F: Fn(&VaultChangedEvent)>(
    window: &mut Vec<(PathBuf, RawKind)>,
    opened: &mut Option<Instant>,
    root: &Path,
    on_change: &F,
) {
    *opened = None;
    if window.is_empty() {
        return;
    }
    let at = now_epoch_secs();
    for event in coalesce(window, root, at) {
        on_change(&event);
    }
    window.clear();
}

fn now_epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        // Pre-1970 clocks are unrepresentable; zero is the honest floor.
        .map_or(0, |d| d.as_secs() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(pairs: &[(PathBuf, RawKind)]) -> Vec<(PathBuf, RawKind)> {
        pairs.to_vec()
    }

    fn event_path(path: &str) -> PathBuf {
        Path::new("/vault").join(path)
    }

    // --- classify ---

    #[test]
    fn classify_reads_each_single_signal() {
        assert_eq!(classify(&[RawKind::Created]), Some(EventKind::Created));
        assert_eq!(classify(&[RawKind::Modified]), Some(EventKind::Modified));
        assert_eq!(classify(&[RawKind::Removed]), Some(EventKind::Deleted));
    }

    #[test]
    fn created_then_modified_is_still_a_creation() {
        // A brand-new note written in one go: create + data writes.
        let kinds = [RawKind::Created, RawKind::Modified, RawKind::Modified];
        assert_eq!(classify(&kinds), Some(EventKind::Created));
    }

    #[test]
    fn create_then_remove_means_the_note_is_gone() {
        let kinds = [RawKind::Created, RawKind::Removed];
        assert_eq!(classify(&kinds), Some(EventKind::Deleted));
    }

    #[test]
    fn remove_then_create_is_an_in_place_replacement() {
        // Atomic save over an existing note: rename out, rename in.
        let kinds = [RawKind::Removed, RawKind::Created, RawKind::Modified];
        assert_eq!(classify(&kinds), Some(EventKind::Modified));
        let kinds = [RawKind::Removed, RawKind::Created];
        assert_eq!(classify(&kinds), Some(EventKind::Modified));
    }

    #[test]
    fn empty_burst_classifies_to_nothing() {
        assert_eq!(classify(&[]), None);
    }

    // --- note_relative ---

    #[test]
    fn note_paths_are_vault_relative_and_md_only() {
        let root = Path::new("/vault");
        assert_eq!(
            note_relative(&event_path("meetings/standup.md"), root).as_deref(),
            Some("meetings/standup.md")
        );
        assert_eq!(
            note_relative(&event_path("note.md"), root).as_deref(),
            Some("note.md")
        );
        assert_eq!(
            note_relative(&event_path("NOTE.MD"), root).as_deref(),
            Some("NOTE.MD")
        );
    }

    #[test]
    fn non_notes_never_become_events() {
        let root = Path::new("/vault");
        // Not Markdown:
        assert_eq!(note_relative(&event_path("config.txt"), root), None);
        assert_eq!(note_relative(&event_path("index"), root), None);
        // Hidden entries (dotfiles and dot-folders):
        assert_eq!(note_relative(&event_path(".obsidian/note.md"), root), None);
        assert_eq!(note_relative(&event_path(".git/config.md"), root), None);
        assert_eq!(note_relative(&event_path(".basic-memory/x.md"), root), None);
        // Outside the root or the root itself:
        assert_eq!(note_relative(Path::new("/elsewhere/note.md"), root), None);
        assert_eq!(note_relative(root, root), None);
    }

    // --- coalesce ---

    #[test]
    fn coalesce_reduces_a_burst_to_one_event_per_path() {
        let root = Path::new("/vault");
        let window = window(&[
            (event_path("b.md"), RawKind::Created),
            (event_path("a.md"), RawKind::Created),
            (event_path("b.md"), RawKind::Modified),
            (event_path("b.md"), RawKind::Modified),
        ]);
        let events = coalesce(&window, root, 1727136000);
        assert_eq!(events.len(), 2);
        // Sorted by path for determinism.
        assert_eq!(events[0].path, "a.md");
        assert_eq!(events[0].kind, EventKind::Created);
        assert_eq!(events[1].path, "b.md");
        assert_eq!(events[1].kind, EventKind::Created);
        assert_eq!(events[1].at, 1727136000);
    }

    #[test]
    fn coalesce_drops_noise_and_stamps_the_flush_time() {
        let root = Path::new("/vault");
        let window = window(&[
            (event_path("note.md"), RawKind::Modified),
            (event_path("scratch.txt"), RawKind::Created),
            (event_path(".obsidian/note.md"), RawKind::Created),
            (
                Path::new("/outside/note.md").to_path_buf(),
                RawKind::Created,
            ),
        ]);
        let events = coalesce(&window, root, 7);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].path, "note.md");
        assert_eq!(events[0].at, 7);
    }

    // --- EventLog ---

    fn event(kind: EventKind, path: &str, at: i64) -> VaultChangedEvent {
        VaultChangedEvent {
            kind,
            path: path.to_string(),
            at,
        }
    }

    #[test]
    fn recent_returns_events_in_chronological_order() {
        let log = EventLog::new(10);
        log.record(event(EventKind::Created, "a.md", 1));
        log.record(event(EventKind::Modified, "a.md", 2));
        let recent = log.recent(10);
        assert_eq!(recent.len(), 2);
        assert_eq!((recent[0].path.as_str(), recent[0].at), ("a.md", 1));
        assert_eq!((recent[1].path.as_str(), recent[1].at), ("a.md", 2));
    }

    #[test]
    fn recent_limit_returns_the_last_events_only() {
        let log = EventLog::new(10);
        for at in 1..=5 {
            log.record(event(EventKind::Modified, "a.md", at));
        }
        let recent = log.recent(2);
        assert_eq!(recent.iter().map(|e| e.at).collect::<Vec<_>>(), [4, 5]);
        assert!(log.recent(0).is_empty());
    }

    #[test]
    fn the_log_is_bounded_and_drops_the_oldest() {
        let log = EventLog::new(3);
        for at in 1..=6 {
            log.record(event(EventKind::Modified, "a.md", at));
        }
        let recent = log.recent(usize::MAX);
        assert_eq!(recent.iter().map(|e| e.at).collect::<Vec<_>>(), [4, 5, 6]);
    }
}
