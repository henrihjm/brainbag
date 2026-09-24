//! vault-core — frontmatter-safe note primitives for brainbag.
//!
//! Tauri-free and git-free by design: the desktop app (`pt_lib`) and the
//! `brainbag` CLI both consume this crate so their note handling cannot
//! drift. The core invariant is the YAML round-trip contract enforced by
//! the UI (`src/vault/types.ts:19-28`): only `tags` and `body` are
//! app-owned, and rebuilding a file preserves unknown frontmatter keys and
//! key order — the engine never reserializes what it did not touch.
