//! First-run token auth: the token printed by `brainbag serve` is exchanged
//! once (`POST /api/session`) for an `HttpOnly; SameSite=Lax` cookie scoped
//! to the loopback host. The middleware keeps the token page and
//! `/api/session` open and gates every other `/api` route; mutations
//! additionally require `content-type: application/json` (the CSRF shape
//! check — a cross-site form post cannot set that content type).

use std::fs;
use std::path::Path;

use anyhow::{anyhow, Context, Result};
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use serde_json::json;

use crate::serve::SharedState;

/// Cookie name the session exchange sets. Host-only (no Domain attribute),
/// so the cookie is scoped to 127.0.0.1 exactly.
pub const COOKIE_NAME: &str = "bb_session";

/// Load the serve token, creating one when missing or when `rotate` is set.
/// `BRAINBAG_SERVE_TOKEN` (trimmed, non-empty) overrides the file entirely.
pub fn load_or_create_token(path: &Path, rotate: bool) -> Result<String> {
    if let Ok(env_token) = std::env::var("BRAINBAG_SERVE_TOKEN") {
        let trimmed = env_token.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    if !rotate {
        if let Ok(existing) = fs::read_to_string(path) {
            let trimmed = existing.trim();
            if !trimmed.is_empty() {
                return Ok(trimmed.to_string());
            }
        }
    }
    let token = random_token()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("creating token directory {}", parent.display()))?;
    }
    fs::write(path, &token).with_context(|| format!("writing token file {}", path.display()))?;
    restrict_permissions(path);
    Ok(token)
}

/// 32 random bytes, hex-encoded — 64 chars of entropy for the URL token.
fn random_token() -> Result<String> {
    let mut buf = [0u8; 32];
    getrandom::getrandom(&mut buf).map_err(|e| anyhow!("generating serve token: {e}"))?;
    Ok(crate::dto::hex(&buf))
}

#[cfg(unix)]
fn restrict_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Err(err) = fs::set_permissions(path, fs::Permissions::from_mode(0o600)) {
        // Best effort: a world-readable local token is bad, but failing the
        // serve entirely for a chmod error helps nobody. Loud, not silent.
        eprintln!("warning: could not restrict token file permissions: {err}");
    }
}

#[cfg(not(unix))]
fn restrict_permissions(_path: &Path) {}

/// Constant-time string equality — the token check must not leak itself
/// byte-by-byte through timing.
pub fn ct_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    // The length difference joins the same accumulator — no early exit on
    // any mismatch, so timing stays flat across wrong inputs.
    let mut diff = (a.len() ^ b.len()) as u64;
    let len = a.len().max(b.len());
    for i in 0..len {
        let (x, y) = (
            a.get(i).copied().unwrap_or(0),
            b.get(i).copied().unwrap_or(0),
        );
        diff |= (x ^ y) as u64;
    }
    diff == 0
}

/// Extract our cookie value from the request headers, if present.
pub fn cookie_token(headers: &HeaderMap) -> Option<String> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(name, _)| name.trim() == COOKIE_NAME)
        .map(|(_, value)| value.trim().to_string())
}

fn is_api_path(path: &str) -> bool {
    path == "/api" || path.starts_with("/api/")
}

fn is_session_path(path: &str) -> bool {
    path == "/api/session"
}

fn is_mutating(method: &axum::http::Method) -> bool {
    matches!(
        *method,
        axum::http::Method::POST
            | axum::http::Method::PUT
            | axum::http::Method::PATCH
            | axum::http::Method::DELETE
    )
}

/// The token page (the static SPA) stays open; every `/api` route except
/// `/api/session` requires the session cookie; mutations require
/// `application/json`.
pub async fn auth_middleware(
    State(state): State<SharedState>,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path().to_string();
    if is_api_path(&path) && !is_session_path(&path) {
        let presented = cookie_token(req.headers());
        let authorized = presented.is_some_and(|v| ct_eq(&v, &state.token));
        if !authorized {
            return unauthorized();
        }
    }
    // The content-type shape check guards note mutations against CSRF —
    // the session exchange carries no state to ride (a forged POST can only
    // set a bogus token), so it stays open to the plain `?token=` flow.
    if is_api_path(&path)
        && !is_session_path(&path)
        && is_mutating(req.method())
        && !has_json_content_type(req.headers())
    {
        return (
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            axum::Json(json!({
                "error": "mutations must send content-type: application/json"
            })),
        )
            .into_response();
    }
    next.run(req).await
}

fn has_json_content_type(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("application/json"))
}

fn unauthorized() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        axum::Json(json!({ "error": "not signed in — a valid token is required" })),
    )
        .into_response()
}

/// `POST /api/session` — one-time `?token=` (or JSON body `{token}`) in,
/// session cookie out. The token never reappears in any response afterwards.
pub async fn exchange_session(State(state): State<SharedState>, req: Request) -> Response {
    // Materialize the query first: it borrows `req`, and `into_body` moves it.
    let query = req.uri().query().unwrap_or_default().to_string();
    let body = match axum::body::to_bytes(req.into_body(), 64 * 1024).await {
        Ok(bytes) => bytes,
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                axum::Json(json!({ "error": format!("unreadable body: {err}") })),
            )
                .into_response();
        }
    };
    let token = query_token(&query).or_else(|| session_token_from_body(&body));

    let Some(token) = token else {
        return (
            StatusCode::UNAUTHORIZED,
            axum::Json(json!({ "error": "missing token" })),
        )
            .into_response();
    };
    if !ct_eq(&token, &state.token) {
        return (
            StatusCode::UNAUTHORIZED,
            axum::Json(json!({ "error": "that token didn't work" })),
        )
            .into_response();
    }
    let cookie = format!(
        "{COOKIE_NAME}={}; HttpOnly; SameSite=Lax; Path=/",
        state.token
    );
    (StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)]).into_response()
}

/// The one-time `?token=` from the request line, percent-decoded.
fn query_token(query: &str) -> Option<String> {
    query
        .split('&')
        .find_map(|pair| {
            let (key, value) = pair.split_once('=')?;
            (key == "token").then(|| {
                percent_encoding::percent_decode_str(value)
                    .decode_utf8_lossy()
                    .trim()
                    .to_string()
            })
        })
        .filter(|token| !token.is_empty())
}

fn session_token_from_body(body: &[u8]) -> Option<String> {
    #[derive(serde::Deserialize)]
    struct SessionBody {
        token: Option<String>,
    }
    if body.is_empty() {
        return None;
    }
    serde_json::from_slice::<SessionBody>(body)
        .ok()
        .and_then(|b| b.token)
}

/// Bind refusal: the dashboard is a local tool. Non-loopback binds are
/// refused unless explicitly overridden.
pub fn require_loopback(bind: &std::net::IpAddr, allow_override: bool) -> Result<()> {
    if !bind.is_loopback() && !allow_override {
        return Err(anyhow!(
            "refusing to bind non-loopback address {bind}: the dashboard is a local tool; \
             pass --allow-non-loopback to override"
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn cookie(value: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(header::COOKIE, HeaderValue::from_str(value).unwrap());
        headers
    }

    #[test]
    fn ct_eq_matches_only_equal_strings() {
        assert!(ct_eq("abc", "abc"));
        assert!(!ct_eq("abc", "abd"));
        assert!(!ct_eq("abc", "ab"));
        assert!(!ct_eq("", "a"));
        assert!(ct_eq("", ""));
    }

    #[test]
    fn cookie_token_extracts_session_cookie() {
        assert_eq!(
            cookie_token(&cookie("other=1; bb_session=tok-123; x=y")).as_deref(),
            Some("tok-123")
        );
        assert_eq!(
            cookie_token(&cookie("bb_session=  spaced  ")).as_deref(),
            Some("spaced")
        );
        assert_eq!(cookie_token(&cookie("other=1")), None);
        assert_eq!(cookie_token(&HeaderMap::new()), None);
    }

    #[test]
    fn query_token_reads_and_decodes_the_param() {
        assert_eq!(query_token("x=1&token=abc").as_deref(), Some("abc"));
        assert_eq!(query_token("token=a%20b").as_deref(), Some("a b"));
        assert_eq!(query_token("token="), None);
        assert_eq!(query_token("x=1"), None);
        assert_eq!(query_token(""), None);
    }

    #[test]
    fn loopback_bind_is_required_by_default() {
        let loopback: std::net::IpAddr = "127.0.0.1".parse().unwrap();
        let ipv6_loopback: std::net::IpAddr = "::1".parse().unwrap();
        let lan: std::net::IpAddr = "192.0.2.1".parse().unwrap();
        assert!(require_loopback(&loopback, false).is_ok());
        assert!(require_loopback(&ipv6_loopback, false).is_ok());
        assert!(require_loopback(&lan, true).is_ok());
        let err = require_loopback(&lan, false).unwrap_err().to_string();
        assert!(err.contains("non-loopback"), "got: {err}");
        assert!(err.contains("--allow-non-loopback"), "got: {err}");
    }

    #[test]
    fn session_body_parses_token_field() {
        assert_eq!(
            session_token_from_body(br#"{"token": "t"}"#),
            Some("t".to_string())
        );
        assert_eq!(session_token_from_body(b"{}"), None);
        assert_eq!(session_token_from_body(b""), None);
        assert_eq!(session_token_from_body(b"not json"), None);
    }
}
