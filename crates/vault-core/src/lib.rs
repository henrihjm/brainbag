//! vault-core — frontmatter-safe note primitives for brainbag.
//!
//! Tauri-free and git-free by design: the desktop app (`pt_lib`) and the
//! `brainbag` CLI both consume this crate so their note handling cannot
//! drift. The core contract is the YAML round-trip: files are the source of
//! truth, and parse → write reproduces every byte the caller does not own —
//! unknown frontmatter keys, key order, comments, and quoting style — while
//! only `tags` and the body are ever rewritten.
//!
//! The same invariant is stated for the desktop surface in
//! `src/vault/types.ts` (`NoteDoc`).

pub mod frontmatter;
mod note_io;

pub use frontmatter::{parse, render, split, FrontmatterError, NoteDoc, NoteWrite, RawNote};
pub use note_io::{read_raw, write_note_file, NoteIoError};
