//! Server assembly: configuration resolution, the router (API routes +
//! static fallback, wrapped in the auth middleware), and the serve loop.
//! Split so integration tests can boot the router on an ephemeral port.

use std::net::IpAddr;
use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Context, Result};
use axum::middleware;
use axum::routing::{get, post};
use axum::Router;

use crate::{api, assets, auth};

/// Shared server state.
pub struct AppState {
    pub store_root: PathBuf,
    /// The serve token — the cookie value and the comparison baseline.
    pub token: String,
    /// Staleness threshold for the health checks (spec default: 90 days).
    pub stale_after: Duration,
    /// Where the static export comes from.
    pub static_assets: assets::Source,
}

pub type SharedState = std::sync::Arc<AppState>;

/// Everything `brainbag serve` needs, resolved. The CLI builds this from
/// flags + environment; tests build it directly with explicit paths.
#[derive(Debug, Clone)]
pub struct ServeConfig {
    pub port: u16,
    pub store: PathBuf,
    pub bind: String,
    pub rotate_token: bool,
    pub token_path: PathBuf,
    pub static_dir: Option<PathBuf>,
    pub allow_non_loopback: bool,
    pub stale_days: u64,
}

/// Resolve the default store root: `--store` / `BRAINBAG_STORE` / the
/// upstream default `~/basic-memory`.
pub fn default_store() -> Result<PathBuf> {
    if let Ok(from_env) = std::env::var("BRAINBAG_STORE") {
        let trimmed = from_env.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    let home = home_dir().context("cannot resolve the home directory for the default store")?;
    Ok(home.join("basic-memory"))
}

/// The token file lives at `~/.config/brainbag/serve-token` (XDG-aware).
pub fn default_token_path() -> Result<PathBuf> {
    let config_dir = match std::env::var("XDG_CONFIG_HOME") {
        Ok(dir) if !dir.trim().is_empty() => PathBuf::from(dir.trim()),
        _ => home_dir()
            .context("cannot resolve the home directory for the token path")?
            .join(".config"),
    };
    Ok(config_dir.join("brainbag").join("serve-token"))
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .filter(|h| !h.is_empty())
        .map(PathBuf::from)
}

/// Build the shared state: loopback check first (fail fast, before anything
/// binds), then token load/create.
pub fn build_state(cfg: &ServeConfig) -> Result<SharedState> {
    let bind: IpAddr = cfg
        .bind
        .parse()
        .with_context(|| format!("invalid bind address {:?}", cfg.bind))?;
    auth::require_loopback(&bind, cfg.allow_non_loopback)?;
    let token = auth::load_or_create_token(&cfg.token_path, cfg.rotate_token)?;
    Ok(std::sync::Arc::new(AppState {
        store_root: cfg.store.clone(),
        token,
        stale_after: Duration::from_secs(cfg.stale_days * 86_400),
        static_assets: assets::Source::resolve(cfg.static_dir.clone()),
    }))
}

/// The full application router: JSON API routes, the static export as the
/// fallback (the token page), all wrapped in the auth middleware.
pub fn build_router(state: SharedState) -> Router {
    Router::new()
        .route("/api/notes", get(api::list_notes).post(api::capture))
        .route(
            "/api/notes/{*path}",
            get(api::get_note).put(api::save_note_handler),
        )
        .route("/api/search", get(api::search))
        .route("/api/graph", get(api::graph))
        .route("/api/timeline", get(api::timeline))
        .route("/api/health", get(api::health))
        .route("/api/session", post(auth::exchange_session))
        .fallback(assets::serve_static)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            auth::auth_middleware,
        ))
        .with_state(state)
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
}

/// Boot the server: resolve state, bind, print the token URL, serve until
/// Ctrl-C.
pub async fn run(cfg: ServeConfig) -> Result<()> {
    let state = build_state(&cfg)?;
    let bind: IpAddr = cfg
        .bind
        .parse()
        .with_context(|| format!("invalid bind address {:?}", cfg.bind))?;
    let app = build_router(state.clone());
    let listener = tokio::net::TcpListener::bind((bind, cfg.port))
        .await
        .with_context(|| format!("binding {bind}:{}", cfg.port))?;
    let port = listener.local_addr()?.port();
    println!("dashboard: http://{bind}:{port}/?token={}", state.token);
    println!("store: {}", cfg.store.display());
    if cfg.rotate_token {
        println!("token rotated: {}", cfg.token_path.display());
    }
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config() -> ServeConfig {
        ServeConfig {
            port: 7788,
            store: PathBuf::from("/tmp/store"),
            bind: "127.0.0.1".to_string(),
            rotate_token: false,
            token_path: PathBuf::from("/tmp/token"),
            static_dir: None,
            allow_non_loopback: false,
            stale_days: 90,
        }
    }

    #[test]
    fn build_state_creates_token_and_resolves_assets() {
        let dir = tempfile::tempdir().unwrap();
        let token_path = dir.path().join("nested").join("serve-token");
        let mut cfg = config();
        cfg.token_path = token_path.clone();
        cfg.static_dir = Some(dir.path().to_path_buf());

        let state = build_state(&cfg).unwrap();
        assert_eq!(state.token.len(), 64, "32 bytes hex");
        // The token persisted to disk and reloads to the same value.
        assert_eq!(
            auth::load_or_create_token(&token_path, false).unwrap(),
            state.token
        );
        assert!(matches!(state.static_assets, assets::Source::Dir(_)));
        assert_eq!(state.stale_after, Duration::from_secs(90 * 86_400));
    }

    #[test]
    fn build_state_refuses_non_loopback_without_override() {
        let dir = tempfile::tempdir().unwrap();
        let mut cfg = config();
        cfg.bind = "192.0.2.1".to_string();
        cfg.token_path = dir.path().join("serve-token");
        // unwrap_err would require AppState: Debug (it is not — the embed
        // source holds opaque asset structs); match instead.
        let err = match build_state(&cfg) {
            Err(err) => err.to_string(),
            Ok(_) => panic!("non-loopback bind must be refused"),
        };
        assert!(err.contains("non-loopback"), "got: {err}");
        // And allows it with the explicit override.
        cfg.allow_non_loopback = true;
        assert!(build_state(&cfg).is_ok());
    }

    #[test]
    fn router_builds_without_an_export() {
        let dir = tempfile::tempdir().unwrap();
        let mut cfg = config();
        cfg.token_path = dir.path().join("serve-token");
        let state = build_state(&cfg).unwrap();
        // No static source, no store on disk — the router must still build.
        let _router = build_router(state);
    }
}
