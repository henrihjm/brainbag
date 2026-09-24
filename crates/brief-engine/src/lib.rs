//! brainbag brief — session briefing engine.
//!
//! Compiles a basic-memory store into a relevance-ranked, token-budgeted
//! session briefing. The module layout mirrors the spec's pipeline: parse
//! the store, map notes onto the five briefing sections, rank within
//! sections, pack to the caller's token budget, and account for tokens,
//! cache state, and timing on every call.
//!
//! Model and parser are implemented (spec: What we build · engine surface;
//! Verification · Parser). Sections, ranking, packing, token accounting,
//! caching, and errors land with the tasks that own each module.

pub mod cache;
pub mod error;
pub mod model;
pub mod pack;
pub mod parser;
pub mod rank;
pub mod sections;
pub mod tokens;
