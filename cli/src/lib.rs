//! The brainbag engine library — the shared seam of the auto-linker.
//!
//! The `brainbag` binary (store-contract lint/migrate today, `links` later)
//! links this library in-process; the dashboard later spawns the same binary
//! with `--format json` rather than reading the store itself. One engine,
//! two surfaces.
//!
//! `engine` is the foundation: suggestion and decision types, the note
//! parser, and the direct-Markdown store adapter. The matcher, decision
//! lifecycle, and precision evaluation land in later subtasks.

pub mod engine;

pub use engine::{Action, Decision, LabelRow, NoteRef, Reason, Store, StoreError, Suggestion};
