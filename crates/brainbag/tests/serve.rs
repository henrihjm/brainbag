//! Integration tests: boot the real router on an ephemeral port against a
//! fixture store, per the spec's serve-binary verification row — ungated
//! requests blocked, token exchange sets the cookie, the API lists fixture
//! notes, non-loopback binds are refused, static assets serve with cache
//! headers.

use std::net::SocketAddr;
use std::path::{Path, PathBuf};

use brainbag::{build_router, build_state, ServeConfig, SharedState};
use serde_json::{json, Value};

/// A booted app: base URL plus the state (for the token under test).
struct App {
    base: String,
    state: SharedState,
    _guard: tempfile::TempDir,
}

/// Fixture store: covers the API surfaces and every deterministic health
/// check (orphan, broken link, duplicate permalink, missing frontmatter).
fn write_fixture_store(root: &Path) {
    std::fs::create_dir_all(root.join("sub")).unwrap();
    std::fs::write(
        root.join("alpha.md"),
        "---\ntitle: Alpha\npermalink: alpha\ntags:\n- core\ncreated: 2026-09-01\n---\n\nAlpha body with a relation.\n\n- relates_to [[beta-note]]\n",
    )
    .unwrap();
    std::fs::write(
        root.join("beta.md"),
        "---\ntitle: Beta note\npermalink: beta-note\n---\n\nBeta prose links to [[alpha]].\n",
    )
    .unwrap();
    // Orphan: no links in or out.
    std::fs::write(
        root.join("orphan.md"),
        "---\ntitle: Orphan\npermalink: orphan\n---\n\nDisconnected.\n",
    )
    .unwrap();
    // Broken link.
    std::fs::write(
        root.join("broken.md"),
        "---\ntitle: Broken\npermalink: broken\n---\n\nPoints at [[missing-note]].\n",
    )
    .unwrap();
    // Duplicate permalink across folders.
    std::fs::write(
        root.join("dup-a.md"),
        "---\ntitle: Dup A\npermalink: dup\n---\n\nFirst.\n",
    )
    .unwrap();
    std::fs::write(
        root.join("sub/dup-b.md"),
        "---\ntitle: Dup B\npermalink: dup\n---\n\nSecond.\n",
    )
    .unwrap();
    // No frontmatter at all — opens with a warning badge, cannot round-trip.
    std::fs::write(root.join("raw.md"), "Just raw text, no frontmatter.\n").unwrap();
}

/// Static export fixture: an HTML shell and a content-hashed build output.
fn write_static_dir(root: &Path) {
    std::fs::create_dir_all(root.join("_next/static")).unwrap();
    std::fs::write(
        root.join("index.html"),
        "<!doctype html><title>brainbag</title>",
    )
    .unwrap();
    std::fs::write(root.join("_next/static/chunk.js"), "console.log(1)").unwrap();
}

fn serve_config(base: &Path) -> ServeConfig {
    ServeConfig {
        port: 0, // resolved by the listener; unused by build_state
        store: base.join("store"),
        bind: "127.0.0.1".to_string(),
        rotate_token: false,
        token_path: base.join("serve-token"),
        static_dir: Some(base.join("static")),
        allow_non_loopback: false,
        stale_days: 90,
    }
}

/// Boot the router on 127.0.0.1:0 with a fixture store + static dir.
async fn spawn_app() -> App {
    let guard = tempfile::tempdir().unwrap();
    write_fixture_store(&guard.path().join("store"));
    write_static_dir(&guard.path().join("static"));
    let cfg = serve_config(guard.path());
    let state = build_state(&cfg).unwrap();
    let app = build_router(state.clone());
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let addr: SocketAddr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    App {
        base: format!("http://{addr}"),
        state,
        _guard: guard,
    }
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap()
}

/// Exchange the token and return the session cookie header value.
async fn exchange_cookie(app: &App) -> String {
    let res = client()
        .post(format!("{}/api/session", app.base))
        .json(&json!({ "token": app.state.token }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::NO_CONTENT);
    res.headers()
        .get("set-cookie")
        .expect("session exchange sets a cookie")
        .to_str()
        .unwrap()
        .to_string()
}

#[tokio::test]
async fn ungated_api_requests_are_blocked() {
    let app = spawn_app().await;
    let res = client()
        .get(format!("{}/api/notes", app.base))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::UNAUTHORIZED);
    let body: Value = res.json().await.unwrap();
    assert!(
        body["error"].as_str().unwrap().contains("token"),
        "got: {body}"
    );
}

#[tokio::test]
async fn wrong_token_is_rejected() {
    let app = spawn_app().await;
    let res = client()
        .post(format!("{}/api/session", app.base))
        .json(&json!({ "token": "not-the-token" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn token_exchange_sets_httponly_lax_cookie_and_unlocks_the_api() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;
    assert!(cookie.contains("HttpOnly"), "cookie: {cookie}");
    assert!(cookie.contains("SameSite=Lax"), "cookie: {cookie}");
    assert!(
        cookie.contains(&format!("bb_session={}", app.state.token)),
        "cookie: {cookie}"
    );

    // The cookie the exchange minted unlocks the API.
    let res = client()
        .get(format!("{}/api/notes", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    let titles: Vec<&str> = body["notes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["title"].as_str().unwrap())
        .collect();
    assert!(titles.contains(&"Alpha"), "titles: {titles:?}");
    assert!(titles.contains(&"Beta note"), "titles: {titles:?}");

    // The one-time ?token= form works too (the printed URL).
    let res = client()
        .post(format!(
            "{}/api/session?token={}",
            app.base, app.state.token
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn mutations_require_json_content_type() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;
    // Cookie value only (name=value), as a browser would send it.
    let cookie = cookie.split(';').next().unwrap();
    let res = client()
        .post(format!("{}/api/notes", app.base))
        .header("cookie", cookie)
        .header("content-type", "text/plain")
        .body("form-encoded forgery")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::UNSUPPORTED_MEDIA_TYPE);
}

#[tokio::test]
async fn get_note_returns_detail_with_basehash_and_backlinks() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;
    let res = client()
        .get(format!("{}/api/notes/alpha.md", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    let note: Value = res.json().await.unwrap();
    assert_eq!(note["title"], "Alpha");
    assert_eq!(note["permalink"], "alpha");
    assert_eq!(note["noteType"], Value::Null);
    assert_eq!(note["tags"], json!(["core"]));
    // baseHash: 64 hex chars — the conflict baseline.
    let base_hash = note["baseHash"].as_str().unwrap();
    assert_eq!(base_hash.len(), 64);
    assert!(base_hash.chars().all(|c| c.is_ascii_hexdigit()));
    // beta.md prose-links to [[alpha]].
    assert_eq!(note["backlinks"], json!(["beta.md"]));
    // created comes from frontmatter (epoch ms).
    assert!(note["created"].as_i64().unwrap() > 0);
    assert_eq!(note["frontmatter"]["title"], "Alpha");

    // Path without the extension resolves too.
    let res = client()
        .get(format!("{}/api/notes/alpha", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);

    // Missing note → 404 with the error shape the client renders.
    let res = client()
        .get(format!("{}/api/notes/nope.md", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn save_roundtrips_and_conflicts_map_to_409() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;

    // Load → save with the fresh base hash.
    let detail: Value = client()
        .get(format!("{}/api/notes/alpha.md", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let base_hash = detail["baseHash"].as_str().unwrap().to_string();

    let res = client()
        .put(format!("{}/api/notes/alpha.md", app.base))
        .header("cookie", &cookie)
        .header("if-match", format!("\"{base_hash}\""))
        .json(&json!({ "body": "Edited from the dashboard.\n" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    let saved: Value = res.json().await.unwrap();
    assert_eq!(saved["body"], "Edited from the dashboard.\n");
    assert_ne!(saved["baseHash"], base_hash, "a save mints a new baseline");
    // The file on disk really changed.
    let on_disk = std::fs::read_to_string(app._guard.path().join("store/alpha.md")).unwrap();
    assert!(on_disk.contains("Edited from the dashboard."));

    // Saving again with the now-stale base hash → 409 carrying the on-disk note.
    let res = client()
        .put(format!("{}/api/notes/alpha.md", app.base))
        .header("cookie", &cookie)
        .header("if-match", format!("\"{base_hash}\""))
        .json(&json!({ "body": "Based on a stale read.\n" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::CONFLICT);
    let conflict: Value = res.json().await.unwrap();
    assert_eq!(conflict["path"], "alpha.md");
    assert!(
        conflict["baseHash"].as_str().is_some(),
        "409 body is the on-disk NoteDetail"
    );
    // Nothing was overwritten by the stale save.
    let on_disk = std::fs::read_to_string(app._guard.path().join("store/alpha.md")).unwrap();
    assert!(on_disk.contains("Edited from the dashboard."));

    // Missing If-Match → 400.
    let res = client()
        .put(format!("{}/api/notes/alpha.md", app.base))
        .header("cookie", &cookie)
        .json(&json!({ "body": "no baseline" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn capture_creates_a_note_and_conflicts_on_duplicate() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;

    let res = client()
        .post(format!("{}/api/notes", app.base))
        .header("cookie", &cookie)
        .json(&json!({
            "title": "Fresh Capture",
            "body": "captured in one line",
            "tags": ["inbox"],
            "category": "decision"
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::CREATED);
    let created: Value = res.json().await.unwrap();
    assert_eq!(created["title"], "Fresh Capture");
    assert_eq!(created["path"], "fresh-capture.md");
    assert!(created["baseHash"].as_str().is_some());

    // AGENTS.md conventions on disk: observation line + frontmatter.
    let raw = std::fs::read_to_string(app._guard.path().join("store/fresh-capture.md")).unwrap();
    assert!(
        raw.contains("- [decision] captured in one line"),
        "raw: {raw}"
    );
    assert!(raw.contains("permalink: fresh-capture"));
    assert!(raw.contains("created: "));

    // A second capture with the same title conflicts with the existing note.
    let res = client()
        .post(format!("{}/api/notes", app.base))
        .header("cookie", &cookie)
        .json(&json!({ "title": "Fresh Capture", "body": "again" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::CONFLICT);
    let conflict: Value = res.json().await.unwrap();
    assert_eq!(conflict["path"], "fresh-capture.md");
}

#[tokio::test]
async fn search_returns_hits_with_snippets() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;
    let res = client()
        .get(format!("{}/api/search?q=alpha", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["query"], "alpha");
    let results = body["results"].as_array().unwrap();
    assert!(!results.is_empty());
    assert_eq!(results[0]["title"], "Alpha");
    assert!(results[0]["snippet"].as_str().is_some());
}

#[tokio::test]
async fn graph_serves_nodes_and_typed_edges() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;
    let res = client()
        .get(format!("{}/api/graph", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    let nodes = body["nodes"].as_array().unwrap();
    assert!(
        nodes
            .iter()
            .any(|n| n["path"] == "alpha.md" && n["label"] == "Alpha"),
        "nodes: {nodes:?}"
    );
    let edges = body["edges"].as_array().unwrap();
    // alpha's `- relates_to [[beta-note]]` is a relation edge with a label.
    let relation = edges
        .iter()
        .find(|e| e["source"] == "alpha.md" && e["target"] == "beta.md")
        .expect("alpha→beta edge");
    assert_eq!(relation["kind"], "relation");
    assert_eq!(relation["label"], "relates_to");
    // beta's prose `[[alpha]]` is a wikilink edge without a label.
    let wikilink = edges
        .iter()
        .find(|e| e["source"] == "beta.md" && e["target"] == "alpha.md")
        .expect("beta→alpha edge");
    assert_eq!(wikilink["kind"], "wikilink");
    assert!(wikilink["label"].is_null());
}

#[tokio::test]
async fn timeline_serves_bucketing_fields() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;
    let res = client()
        .get(format!("{}/api/timeline", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    let notes = body["notes"].as_array().unwrap();
    assert_eq!(notes.len(), 7, "every fixture note appears");
    for note in notes {
        assert!(note["path"].as_str().is_some());
        assert!(note["title"].as_str().is_some());
        assert!(note["mtime"].as_i64().unwrap() > 0);
        assert!(note["created"].as_i64().is_some());
    }
    // Newest first.
    let created: Vec<i64> = notes
        .iter()
        .map(|n| n["created"].as_i64().unwrap())
        .collect();
    let mut sorted = created.clone();
    sorted.sort_by(|a, b| b.cmp(a));
    assert_eq!(created, sorted);
}

#[tokio::test]
async fn health_runs_the_shared_checks() {
    let app = spawn_app().await;
    let cookie = exchange_cookie(&app).await;
    let res = client()
        .get(format!("{}/api/health", app.base))
        .header("cookie", &cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    let findings = body["findings"].as_array().unwrap();
    let checks: Vec<&str> = findings
        .iter()
        .map(|f| f["check"].as_str().unwrap())
        .collect();
    assert!(checks.contains(&"orphan"), "checks: {checks:?}");
    assert!(checks.contains(&"broken_link"), "checks: {checks:?}");
    assert!(
        checks.contains(&"duplicate_permalink"),
        "checks: {checks:?}"
    );
    assert!(
        checks.contains(&"missing_frontmatter"),
        "checks: {checks:?}"
    );
    // Detail carries the unresolved target for broken links.
    let broken = findings
        .iter()
        .find(|f| f["check"] == "broken_link" && f["path"] == "broken.md")
        .unwrap();
    assert_eq!(broken["detail"], "missing-note");
}

/// The spec's bind-refusal row: a non-loopback bind fails before anything
/// opens a socket.
#[tokio::test]
async fn non_loopback_bind_is_refused() {
    let guard = tempfile::tempdir().unwrap();
    write_fixture_store(&guard.path().join("store"));
    let mut cfg = serve_config(guard.path());
    cfg.bind = "192.0.2.1".to_string(); // TEST-NET-1: nothing listens there
    let err = brainbag::run(cfg).await.unwrap_err();
    assert!(err.to_string().contains("non-loopback"), "got: {err}");
}

#[tokio::test]
async fn static_assets_serve_with_cache_headers_and_spa_fallback() {
    let app = spawn_app().await;

    // The token page (static shell) is open without a cookie.
    let res = client().get(format!("{}/", app.base)).send().await.unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    assert!(res
        .headers()
        .get("content-type")
        .unwrap()
        .to_str()
        .unwrap()
        .starts_with("text/html"));
    assert_eq!(res.headers().get("cache-control").unwrap(), "no-cache");

    // Build outputs carry immutable caching.
    let res = client()
        .get(format!("{}/_next/static/chunk.js", app.base))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    assert_eq!(
        res.headers().get("cache-control").unwrap(),
        "public, max-age=31536000, immutable"
    );
    assert!(res
        .headers()
        .get("content-type")
        .unwrap()
        .to_str()
        .unwrap()
        .starts_with("text/javascript"));

    // Unknown GET paths fall back to the SPA shell.
    let res = client()
        .get(format!("{}/some/route", app.base))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
    assert!(res
        .headers()
        .get("content-type")
        .unwrap()
        .to_str()
        .unwrap()
        .starts_with("text/html"));
}

// The missing-export placeholder only exists without the embed feature —
// an embed build requires the export at compile time by design.
#[cfg(not(feature = "embed"))]
#[tokio::test]
async fn missing_export_degrades_to_a_placeholder_while_the_api_stays_up() {
    let guard = tempfile::tempdir().unwrap();
    write_fixture_store(&guard.path().join("store"));
    let mut cfg = serve_config(guard.path());
    cfg.static_dir = None; // no export, and the embed feature is off in tests
    let state = build_state(&cfg).unwrap();
    let app = build_router(state.clone());
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let base = format!("http://{addr}");

    let res = client().get(format!("{base}/")).send().await.unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::SERVICE_UNAVAILABLE);
    let text = res.text().await.unwrap();
    assert!(text.contains("not built"), "placeholder: {text}");

    // The API still works behind the cookie.
    let res = client()
        .post(format!("{base}/api/session"))
        .json(&json!({ "token": state.token }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::NO_CONTENT);
    let set_cookie = res.headers().get("set-cookie").unwrap().to_str().unwrap();
    let cookie = set_cookie.split(';').next().unwrap();
    let res = client()
        .get(format!("{base}/api/notes"))
        .header("cookie", cookie)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), reqwest::StatusCode::OK);
}

/// The CLI-level token rules: file load, env override, rotation.
#[test]
fn token_lifecycle_env_override_and_rotation() {
    let guard = tempfile::tempdir().unwrap();
    let token_path = guard.path().join("serve-token");

    // No env var in test runners; create → persist → reload same value.
    let created = brainbag::load_or_create_token(&token_path, false).unwrap();
    assert_eq!(created.len(), 64);
    assert_eq!(
        brainbag::load_or_create_token(&token_path, false).unwrap(),
        created
    );

    // Rotation mints a different token and rewrites the file.
    let rotated = brainbag::load_or_create_token(&token_path, true).unwrap();
    assert_ne!(rotated, created);
    assert_eq!(
        brainbag::load_or_create_token(&token_path, false).unwrap(),
        rotated
    );

    // The env override wins over the file without touching it.
    std::env::set_var("BRAINBAG_SERVE_TOKEN", "env-token-override");
    let overridden = brainbag::load_or_create_token(&token_path, false).unwrap();
    std::env::remove_var("BRAINBAG_SERVE_TOKEN");
    assert_eq!(overridden, "env-token-override");
    assert_eq!(
        std::fs::read_to_string(&token_path).unwrap().trim(),
        rotated,
        "env override must not rewrite the file"
    );
}

/// Config resolution: BRAINBAG_STORE and XDG_CONFIG_HOME shape the defaults.
#[test]
fn default_paths_follow_the_environment() {
    std::env::set_var("BRAINBAG_STORE", "/tmp/custom-store");
    let store = brainbag::default_store().unwrap();
    std::env::remove_var("BRAINBAG_STORE");
    assert_eq!(store, PathBuf::from("/tmp/custom-store"));

    std::env::set_var("XDG_CONFIG_HOME", "/tmp/custom-config");
    let token = brainbag::default_token_path().unwrap();
    std::env::remove_var("XDG_CONFIG_HOME");
    assert_eq!(
        token,
        PathBuf::from("/tmp/custom-config/brainbag/serve-token")
    );

    let store = brainbag::default_store().unwrap();
    let token = brainbag::default_token_path().unwrap();
    assert!(store.ends_with("basic-memory"), "store: {store:?}");
    assert!(token.ends_with("brainbag/serve-token"), "token: {token:?}");
}
