//! brainbag — the `brainbag serve` binary and the library behind it.
//!
//! The server is a thin layer over [`brainbag-core`]: one loopback axum
//! server serves the JSON API (over the engine) plus the static dashboard
//! export, gated by a localhost token cookie. Lib-plus-thin-binary so the
//! integration tests can drive the router directly.

pub mod api;
pub mod assets;
pub mod auth;
pub mod dto;
pub mod serve;

pub use auth::load_or_create_token;
pub use serve::{
    build_router, build_state, default_store, default_token_path, run, AppState, ServeConfig,
    SharedState,
};
