//! The JSON API: the spec's endpoint set, served over the engine. Reads
//! reload the store (a laptop-scale scan the spec blesses for v1) so external
//! writers — MCP clients, editors, git sync — are always reflected and every
//! conflict check compares against the file as it exists right now.

use std::time::SystemTime;

use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use brainbag_core::graph::build_graph;
use brainbag_core::note::parse_note;
use brainbag_core::write::{create_note, save_note, SaveError};
use brainbag_core::{load_store, run_checks, HealthOptions, Index};
use serde_json::{json, Value};

use crate::dto;
use crate::serve::SharedState;

/// A handler failure. The body is usually `{"error": message}` — except a
/// save/capture conflict, whose body is the on-disk `NoteDetail` itself (the
/// client casts the 409 body straight into its conflict state).
pub struct ApiError {
    status: StatusCode,
    body: Value,
}

impl ApiError {
    pub fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self {
            status,
            body: json!({ "error": message.into() }),
        }
    }

    pub fn with_body(status: StatusCode, body: Value) -> Self {
        Self { status, body }
    }

    fn not_found() -> Self {
        Self::new(StatusCode::NOT_FOUND, "not found")
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, axum::Json(self.body)).into_response()
    }
}

pub type HandlerResult = Result<Response, ApiError>;

/// Reload the store from disk. A missing store is the dashboard's setup
/// screen case, so the message carries the resolved path.
fn reload(state: &SharedState) -> Result<Index, ApiError> {
    load_store(&state.store_root)
        .map(|outcome| outcome.index)
        .map_err(|err| {
            ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("{err} — set --store to the basic-memory folder"),
            )
        })
}

/// GET /api/notes — index-backed list, path order.
pub async fn list_notes(State(state): State<SharedState>) -> HandlerResult {
    let index = reload(&state)?;
    let notes = index
        .all()
        .iter()
        .map(|note| dto::summary(note, ""))
        .collect::<Vec<_>>();
    Ok(axum::Json(json!({ "notes": notes })).into_response())
}

/// GET /api/notes/{path} — full note with backlinks and the conflict baseline.
pub async fn get_note(State(state): State<SharedState>, Path(path): Path<String>) -> HandlerResult {
    let index = reload(&state)?;
    let note = index.by_path(&path).ok_or_else(ApiError::not_found)?;
    let backlinks = dto::backlinks(&index, &note.path);
    Ok(axum::Json(dto::detail(note, backlinks)).into_response())
}

#[derive(serde::Deserialize)]
pub struct SaveInput {
    pub title: Option<String>,
    pub body: String,
    pub tags: Option<Vec<String>>,
}

/// PUT /api/notes/{path} — save with `If-Match`; a stale base hash maps the
/// engine's Conflict to 409 carrying the on-disk note (the UI's side-by-side
/// conflict state).
pub async fn save_note_handler(
    State(state): State<SharedState>,
    Path(path): Path<String>,
    headers: HeaderMap,
    axum::Json(input): axum::Json<SaveInput>,
) -> HandlerResult {
    let base_hash = parse_if_match(&headers)
        .ok_or_else(|| ApiError::new(StatusCode::BAD_REQUEST, "missing or invalid If-Match"))?;

    let index = reload(&state)?;
    let mut note = index
        .by_path(&path)
        .cloned()
        .ok_or_else(ApiError::not_found)?;
    apply_save_input(&mut note, &input);

    match save_note(&state.store_root, &note, base_hash) {
        Ok(_) => {
            let saved = reread(&state, &note.path)?;
            Ok(axum::Json(saved).into_response())
        }
        Err(SaveError::Conflict { .. }) => {
            let on_disk = reload(&state)?
                .by_path(&note.path.to_string_lossy())
                .map(|n| dto::detail(n, dto::backlinks(&index, &n.path)))
                .unwrap_or_else(
                    || json!({ "error": "note changed on disk and could not be reloaded" }),
                );
            Err(ApiError::with_body(StatusCode::CONFLICT, on_disk))
        }
        Err(SaveError::Unserializable(err)) => Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            format!("{err} — notes without parseable frontmatter cannot round-trip"),
        )),
        Err(SaveError::Io(err)) => Err(ApiError::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            err.to_string(),
        )),
    }
}

/// Apply a save body to the loaded note. Field edits land in frontmatter via
/// the engine's `set` (in-place replacement keeps file order).
fn apply_save_input(note: &mut brainbag_core::note::Note, input: &SaveInput) {
    note.body = input.body.clone();
    if let Some(title) = input
        .title
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        note.frontmatter
            .set("title", serde_yaml::Value::String(title.to_string()));
        note.title = title.to_string();
    }
    if let Some(tags) = &input.tags {
        note.frontmatter.set(
            "tags",
            serde_yaml::Value::Sequence(
                tags.iter()
                    .map(|t| serde_yaml::Value::String(t.clone()))
                    .collect(),
            ),
        );
        note.tags = tags.clone();
    }
}

/// `If-Match: "<64 hex chars>"` → the 32-byte baseline hash. Quoted is the
/// normal form (the client sends quotes per HTTP semantics); unquoted tolerated.
fn parse_if_match(headers: &HeaderMap) -> Option<[u8; 32]> {
    let raw = headers.get(header::IF_MATCH)?.to_str().ok()?;
    let raw = raw.trim().trim_matches('"');
    if raw.len() != 64 {
        return None;
    }
    let bytes = (0..64)
        .step_by(2)
        .map(|i| u8::from_str_radix(&raw[i..i + 2], 16).ok())
        .collect::<Option<Vec<_>>>()?;
    bytes.try_into().ok()
}

/// Re-read a note from disk after a write so the response describes exactly
/// what is now on disk (fresh hash, fresh mtime).
fn reread(state: &SharedState, rel_path: &std::path::Path) -> Result<Value, ApiError> {
    let abs = state.store_root.join(rel_path);
    let raw = std::fs::read_to_string(&abs)
        .map_err(|err| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()))?;
    let mtime = file_mtime(&abs);
    let note = parse_note(rel_path.to_path_buf(), &raw, mtime);
    let index = reload(state)?;
    let backlinks = dto::backlinks(&index, &note.path);
    Ok(dto::detail(&note, backlinks))
}

fn file_mtime(path: &std::path::Path) -> SystemTime {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .unwrap_or(SystemTime::now())
}

#[derive(serde::Deserialize)]
pub struct CaptureInput {
    pub title: String,
    pub body: String,
    pub tags: Option<Vec<String>>,
    pub category: Option<String>,
}

/// POST /api/notes — capture: title + one-liner (+ tags/category) per the
/// AGENTS.md conventions, written atomically by the engine.
pub async fn capture(
    State(state): State<SharedState>,
    axum::Json(input): axum::Json<CaptureInput>,
) -> HandlerResult {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err(ApiError::new(StatusCode::BAD_REQUEST, "title is required"));
    }
    let permalink = brainbag_core::derive_permalink(&title);
    if permalink.is_empty() {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "could not derive a note name from the title",
        ));
    }
    let now = SystemTime::now();
    let now_secs = dto::epoch_ms(now) / 1000;
    let rel_path = std::path::PathBuf::from(format!("{permalink}.md"));
    let raw = build_capture_markdown(
        &title,
        &permalink,
        &input.body,
        input.tags.as_deref(),
        input.category.as_deref(),
        now_secs,
    );
    let note = parse_note(rel_path, &raw, now);
    match create_note(&state.store_root, &note) {
        Ok(_) => {
            let created = reread(&state, &note.path)?;
            Ok((StatusCode::CREATED, axum::Json(created)).into_response())
        }
        Err(SaveError::Conflict { .. }) => {
            // The capture flow re-checks instead of clobbering: serve the
            // existing note so the UI can link to it.
            let on_disk = reload(&state)?
                .by_path(&note.path.to_string_lossy())
                .map(|n| dto::detail(n, Vec::new()))
                .unwrap_or_else(|| json!({ "error": "note already exists" }));
            Err(ApiError::with_body(StatusCode::CONFLICT, on_disk))
        }
        Err(SaveError::Unserializable(err)) => Err(ApiError::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            err.to_string(),
        )),
        Err(SaveError::Io(err)) => Err(ApiError::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            err.to_string(),
        )),
    }
}

/// The captured file's raw Markdown: frontmatter through the engine's own
/// serializer, then the body as an observation when a category is given
/// (`- [category] content` per AGENTS.md) or as plain text otherwise.
fn build_capture_markdown(
    title: &str,
    permalink: &str,
    body: &str,
    tags: Option<&[String]>,
    category: Option<&str>,
    now_secs: i64,
) -> String {
    use brainbag_core::Frontmatter;
    use serde_yaml::Value;

    let mut frontmatter = Frontmatter::empty();
    frontmatter.set("title", Value::String(title.to_string()));
    frontmatter.set("permalink", Value::String(permalink.to_string()));
    frontmatter.set("created", Value::String(dto::iso8601_from_epoch(now_secs)));
    if let Some(tags) = tags.filter(|t| !t.is_empty()) {
        frontmatter.set(
            "tags",
            Value::Sequence(tags.iter().map(|t| Value::String(t.clone())).collect()),
        );
    }
    let mut out = format!(
        "---\n{}---\n\n",
        brainbag_core::frontmatter::mapping_to_yaml(frontmatter.raw())
    );
    let body = body.trim();
    match category.map(str::trim).filter(|c| !c.is_empty()) {
        Some(category) => out.push_str(&format!("- [{category}] {body}\n")),
        None => out.push_str(&format!("{body}\n")),
    }
    out
}

/// GET /api/search?q=&tag= — index-backed normalized substring search.
pub async fn search(
    State(state): State<SharedState>,
    Query(params): Query<std::collections::HashMap<String, String>>,
) -> HandlerResult {
    let index = reload(&state)?;
    let query = params.get("q").cloned().unwrap_or_default();
    let tag = params.get("tag").map(String::as_str);
    let results = index
        .search(&query, tag)
        .iter()
        .map(|hit| {
            index
                .by_path(&hit.path.to_string_lossy())
                .map(|note| dto::summary(note, &hit.snippet))
                .unwrap_or_else(|| {
                    // The hit's note left the index between reloads — serve
                    // the hit's own fields rather than dropping the row.
                    json!({
                        "path": hit.path.to_string_lossy(),
                        "title": hit.title,
                        "permalink": "",
                        "tags": [],
                        "mtime": 0,
                        "wordCount": 0,
                        "snippet": hit.snippet,
                    })
                })
        })
        .collect::<Vec<_>>();
    Ok(axum::Json(json!({ "query": query, "results": results })).into_response())
}

/// GET /api/graph — nodes + edges from wikilinks and relations.
pub async fn graph(State(state): State<SharedState>) -> HandlerResult {
    let index = reload(&state)?;
    let (nodes, edges) = build_graph(index.all());
    Ok(axum::Json(dto::graph(&nodes, &edges)).into_response())
}

/// GET /api/timeline — newest first for day/week bucketing.
pub async fn timeline(State(state): State<SharedState>) -> HandlerResult {
    let index = reload(&state)?;
    let mut notes = index.all().to_vec();
    notes.sort_by(|a, b| {
        b.created
            .cmp(&a.created)
            .then_with(|| b.mtime.cmp(&a.mtime))
    });
    let entries = notes.iter().map(dto::timeline_entry).collect::<Vec<_>>();
    Ok(axum::Json(json!({ "notes": entries })).into_response())
}

/// GET /api/health — the shared doctor checks, run on demand.
pub async fn health(State(state): State<SharedState>) -> HandlerResult {
    let index = reload(&state)?;
    let opts = HealthOptions {
        stale_after: state.stale_after,
    };
    let findings = run_checks(index.all(), &opts, SystemTime::now())
        .iter()
        .map(|finding| dto::health_finding(finding, &index))
        .collect::<Vec<_>>();
    Ok(axum::Json(json!({ "findings": findings })).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use brainbag_core::hash_bytes;

    fn header(value: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::IF_MATCH,
            axum::http::HeaderValue::from_str(value).unwrap(),
        );
        headers
    }

    #[test]
    fn if_match_parses_quoted_and_bare_hashes() {
        let hash = hash_bytes(b"alpha");
        let hex = dto::hex(&hash);
        assert_eq!(parse_if_match(&header(&format!("\"{hex}\""))), Some(hash));
        assert_eq!(parse_if_match(&header(&hex)), Some(hash));
        assert_eq!(parse_if_match(&header("zz")), None);
        assert_eq!(parse_if_match(&HeaderMap::new()), None);
    }

    #[test]
    fn capture_markdown_matches_engine_serialization() {
        let raw = build_capture_markdown(
            "Fresh Thought",
            "fresh-thought",
            "picked the loopback-only server",
            Some(&["infra".to_string()]),
            Some("decision"),
            0,
        );
        // The engine must be able to re-parse what capture wrote.
        let note = parse_note(
            std::path::PathBuf::from("fresh-thought.md"),
            &raw,
            SystemTime::UNIX_EPOCH,
        );
        assert_eq!(
            note.frontmatter_state,
            brainbag_core::FrontmatterState::Parsed
        );
        assert_eq!(note.title, "Fresh Thought");
        assert_eq!(note.permalink.as_deref(), Some("fresh-thought"));
        assert_eq!(note.tags, vec!["infra".to_string()]);
        assert_eq!(note.observations.len(), 1);
        assert_eq!(note.observations[0].category, "decision");
        assert!(note.observations[0].content.contains("loopback-only"));

        // Without a category the body stays plain text.
        let raw = build_capture_markdown("T", "t", "plain body", None, None, 0);
        let note = parse_note(
            std::path::PathBuf::from("t.md"),
            &raw,
            SystemTime::UNIX_EPOCH,
        );
        assert!(note.observations.is_empty());
        assert!(note.body.contains("plain body"));
        // The pinned contract: `created` round-trips as frontmatter — not the
        // exact YAML spelling, which is the emitter's business.
        assert!(note.frontmatter.created().is_some());
    }

    #[test]
    fn save_input_applies_title_and_tags() {
        let raw = "---\ntitle: Old\npermalink: old\n---\n\nbody\n";
        let mut note = parse_note(
            std::path::PathBuf::from("old.md"),
            raw,
            SystemTime::UNIX_EPOCH,
        );
        assert_eq!(
            note.frontmatter_state,
            brainbag_core::FrontmatterState::Parsed
        );
        apply_save_input(
            &mut note,
            &SaveInput {
                title: Some("New".to_string()),
                body: "rewritten".to_string(),
                tags: Some(vec!["a".to_string()]),
            },
        );
        assert_eq!(note.title, "New");
        assert_eq!(note.tags, vec!["a".to_string()]);
        assert_eq!(note.body, "rewritten");
        // Round-trips through the engine's serializer.
        assert!(note.to_markdown().is_ok());
    }
}
