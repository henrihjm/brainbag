//! Static dashboard serving: the Next.js export (`web/out/`) embedded via
//! rust-embed behind the `embed` feature, a filesystem source for dev/tests
//! (`BRAINBAG_STATIC_DIR`), and an explicit placeholder when neither exists —
//! the API keeps working; the UI reports it is not built.

use std::path::PathBuf;

use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};

use crate::serve::SharedState;

/// Where static assets come from. The embed is compile-time: the feature is
/// opt-in so `cargo build/test` without a dashboard export still succeeds.
pub enum Source {
    /// rust-embed of `web/out/` (feature `embed`).
    #[cfg(feature = "embed")]
    Embedded,
    /// Read the export from disk (dev override / tests).
    Dir(PathBuf),
    /// No export available.
    Missing,
}

#[cfg(feature = "embed")]
#[derive(rust_embed::RustEmbed)]
// Relative to this crate: the repo-root web/ export.
#[folder = "../../web/out/"]
struct EmbeddedAssets;

/// One asset ready to serve.
pub struct Asset {
    pub bytes: Vec<u8>,
    pub content_type: &'static str,
    pub cache_control: &'static str,
}

impl Source {
    /// Resolve the source from an explicit dir override, else the feature.
    pub fn resolve(dir_override: Option<PathBuf>) -> Self {
        match dir_override {
            Some(dir) => Self::Dir(dir),
            #[cfg(feature = "embed")]
            None => Self::Embedded,
            #[cfg(not(feature = "embed"))]
            None => Self::Missing,
        }
    }

    /// Look up a static path (already stripped of the leading `/` and
    /// percent-decoded by the caller).
    pub fn lookup(&self, path: &str) -> Option<Asset> {
        match self {
            #[cfg(feature = "embed")]
            Self::Embedded => EmbeddedAssets::get(path).map(|file| Asset {
                bytes: file.data.to_vec(),
                content_type: mime_for(path),
                cache_control: cache_control_for(path),
            }),
            Self::Dir(dir) => {
                // Traversal guard: only plain relative segments.
                if path.split('/').any(|seg| seg.is_empty() || seg == "..") {
                    return None;
                }
                let bytes = std::fs::read(dir.join(path)).ok()?;
                Some(Asset {
                    bytes,
                    content_type: mime_for(path),
                    cache_control: cache_control_for(path),
                })
            }
            Self::Missing => None,
        }
    }
}

const IMMUTABLE: &str = "public, max-age=31536000, immutable";
const NO_CACHE: &str = "no-cache";

/// Content-hashed build outputs may cache forever; everything else (the HTML
/// shell, favicons) must revalidate so token-gate refreshes stay honest.
fn cache_control_for(path: &str) -> &'static str {
    if path.starts_with("_next/static/") || path.contains("/_next/static/") {
        IMMUTABLE
    } else {
        NO_CACHE
    }
}

fn mime_for(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or_default() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "map" | "webmanifest" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        "txt" => "text/plain; charset=utf-8",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "xml" => "application/xml",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

/// The fallback service: static export for GETs (SPA fallback to index.html),
/// 404 for everything else. Serves unauthenticated — the token page is the
/// point; the API behind the cookie is the boundary.
pub async fn serve_static(State(state): State<SharedState>, request: Request) -> Response {
    if request.method() != axum::http::Method::GET {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let raw_path = request.uri().path().trim_start_matches('/');
    let path = percent_encoding::percent_decode_str(raw_path)
        .decode_utf8_lossy()
        .to_string();

    match state.static_assets.lookup(&path).or_else(|| {
        // SPA routing: unknown GET paths fall back to the HTML shell.
        state.static_assets.lookup("index.html")
    }) {
        Some(asset) => {
            let mut response = (StatusCode::OK, asset.bytes).into_response();
            let headers = response.headers_mut();
            headers.insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static(asset.content_type),
            );
            headers.insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static(asset.cache_control),
            );
            response
        }
        None => export_missing(),
    }
}

/// Graceful degradation when no export exists: the server stays up, the API
/// works, and the static surface says what to do.
fn export_missing() -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/html; charset=utf-8"),
        )],
        "<!doctype html><title>brainbag</title>\
         <p>brainbag: dashboard export not built.</p>\
         <p>Build it with <code>pnpm build</code> in <code>web/</code>, then rebuild this \
         binary with <code>--features embed</code> — or set \
         <code>BRAINBAG_STATIC_DIR</code> to the export folder. The JSON API is still up.</p>",
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_control_splits_static_build_outputs_from_shell() {
        assert_eq!(cache_control_for("_next/static/chunks/main.js"), IMMUTABLE);
        assert_eq!(cache_control_for("_next/static/css/app.css"), IMMUTABLE);
        assert_eq!(cache_control_for("index.html"), NO_CACHE);
        assert_eq!(cache_control_for("favicon.ico"), NO_CACHE);
    }

    #[test]
    fn dir_source_blocks_traversal() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("index.html"), b"shell").unwrap();
        let source = Source::Dir(dir.path().to_path_buf());

        assert!(source.lookup("index.html").is_some());
        assert!(source.lookup("../Cargo.toml").is_none());
        assert!(source.lookup("missing.js").is_none());
    }

    #[test]
    fn mime_covers_dashboard_asset_types() {
        assert_eq!(mime_for("a.html"), "text/html; charset=utf-8");
        assert_eq!(mime_for("a.js"), "text/javascript; charset=utf-8");
        assert_eq!(mime_for("a.css"), "text/css; charset=utf-8");
        assert_eq!(mime_for("a.svg"), "image/svg+xml");
        assert_eq!(mime_for("a.map"), "application/json");
        assert_eq!(mime_for("a.woff2"), "font/woff2");
        assert_eq!(mime_for("a.unknown"), "application/octet-stream");
    }

    #[cfg(feature = "embed")]
    #[test]
    fn embedded_source_resolves_when_no_override_is_set() {
        assert!(matches!(Source::resolve(None), Source::Embedded));
    }

    #[cfg(feature = "embed")]
    #[test]
    fn embedded_assets_serve_the_export_with_cache_headers() {
        // Debug builds read the embed folder from disk at runtime, so a
        // scratch export (gitignored via web/.gitignore) exercises the same
        // lookup path a real `pnpm build` output feeds.
        let out = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web/out");
        std::fs::create_dir_all(out.join("_next/static")).unwrap();
        std::fs::write(
            out.join("index.html"),
            "<!doctype html><title>scratch</title>",
        )
        .unwrap();
        std::fs::write(out.join("_next/static/chunk.js"), "console.log(1)").unwrap();

        let source = Source::Embedded;
        let index = source
            .lookup("index.html")
            .expect("index.html must be found");
        assert_eq!(index.content_type, "text/html; charset=utf-8");
        assert_eq!(index.cache_control, NO_CACHE);
        let chunk = source
            .lookup("_next/static/chunk.js")
            .expect("build output must be found");
        assert_eq!(chunk.cache_control, IMMUTABLE);
    }
}
