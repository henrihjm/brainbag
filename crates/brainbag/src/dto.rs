//! Note → JSON mapping. The shapes here are the client's pinned contract
//! (`web/lib/types.ts`); every handler serves through these functions so the
//! seam to the UI lives in exactly one module.

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use brainbag_core::note::{FrontmatterState, Note};
use brainbag_core::{HealthCheck, HealthFinding, Index, Severity};
use serde_json::{json, Map, Value};

/// Epoch milliseconds, saturating at 0 for pre-epoch timestamps.
pub fn epoch_ms(t: SystemTime) -> i64 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

/// `GET /api/notes` and search results. `permalink` is "" when absent — the
/// client types it as a plain string.
pub fn summary(note: &Note, snippet: &str) -> Value {
    json!({
        "path": note.path.to_string_lossy(),
        "title": note.title,
        "permalink": note.permalink.clone().unwrap_or_default(),
        "tags": note.tags,
        "mtime": epoch_ms(note.mtime),
        "wordCount": note.word_count(),
        "snippet": snippet,
    })
}

/// `GET /api/notes/{path}` and every successful write. `baseHash` is the
/// on-disk hash the client echoes back in `If-Match`.
pub fn detail(note: &Note, backlinks: Vec<String>) -> Value {
    let created = note
        .frontmatter
        .created()
        .and_then(brainbag_core::datetime::parse_iso8601_epoch)
        .map(|secs| secs * 1000);
    json!({
        "path": note.path.to_string_lossy(),
        "title": note.title,
        "permalink": note.permalink.clone().unwrap_or_default(),
        "noteType": note.note_type,
        "tags": note.tags,
        "frontmatter": frontmatter_json(note),
        "body": note.body,
        "mtime": epoch_ms(note.mtime),
        "created": created,
        "backlinks": backlinks,
        "baseHash": hex(&note.hash),
    })
}

/// `GET /api/timeline` — created falls back to mtime server-side (the
/// engine's resolved value), so the client's null branch never fires.
pub fn timeline_entry(note: &Note) -> Value {
    json!({
        "path": note.path.to_string_lossy(),
        "title": note.title,
        "created": epoch_ms(note.created),
        "mtime": epoch_ms(note.mtime),
    })
}

/// `GET /api/graph`. Node ids are store paths — edges reference the same
/// strings. Prose links arrive as `links_to` edges (kind "wikilink"); explicit
/// relations carry their type (kind "relation").
pub fn graph(nodes: &[brainbag_core::GraphNode], edges: &[brainbag_core::GraphEdge]) -> Value {
    let nodes: Vec<Value> = nodes
        .iter()
        .map(|n| {
            json!({
                "id": n.path.to_string_lossy(),
                "label": n.title,
                "path": n.path.to_string_lossy(),
            })
        })
        .collect();
    let edges: Vec<Value> = edges
        .iter()
        .map(|e| {
            let is_wikilink = e.relation == "links_to";
            json!({
                "source": e.from.to_string_lossy(),
                "target": e.to.to_string_lossy(),
                "kind": if is_wikilink { "wikilink" } else { "relation" },
                "label": if is_wikilink { None } else { Some(e.relation.clone()) },
            })
        })
        .collect();
    json!({ "nodes": nodes, "edges": edges })
}

/// `GET /api/health` — engine finding plus the client's check-name split of
/// `missing_frontmatter` vs `malformed_frontmatter` (the engine emits both as
/// `HealthCheck::MissingFrontmatter`; the note's parse state disambiguates).
pub fn health_finding(finding: &HealthFinding, index: &Index) -> Value {
    let check = match finding.check {
        HealthCheck::Orphan => "orphan",
        HealthCheck::BrokenLink => "broken_link",
        HealthCheck::DuplicatePermalink => "duplicate_permalink",
        HealthCheck::MissingFrontmatter => match index
            .by_path(&finding.path.to_string_lossy())
            .map(|n| n.frontmatter_state)
        {
            Some(FrontmatterState::Parsed) | Some(FrontmatterState::Malformed) => {
                "malformed_frontmatter"
            }
            Some(FrontmatterState::Missing) | None => "missing_frontmatter",
        },
        HealthCheck::Stale => "stale",
        HealthCheck::SecretCandidate => "secret_candidate",
    };
    let severity = match finding.severity {
        Severity::Info => "info",
        Severity::Warning => "warning",
        Severity::High => "high",
    };
    json!({
        "check": check,
        "severity": severity,
        "path": finding.path.to_string_lossy(),
        "message": finding.message,
        "detail": finding.detail,
    })
}

/// The note's frontmatter as the client's `Record<string, ...>`: known and
/// unknown fields, verbatim. Nested structures the client cannot render are
/// stringified rather than dropped.
pub fn frontmatter_json(note: &Note) -> Value {
    let mut out = Map::new();
    for (key, value) in note.frontmatter.raw().iter() {
        let key = match key {
            serde_yaml::Value::String(s) => s.clone(),
            other => serde_yaml::to_string(other)
                .unwrap_or_default()
                .trim()
                .to_string(),
        };
        out.insert(key, yaml_to_json(value));
    }
    Value::Object(out)
}

/// serde_yaml → serde_json. Numbers and bools keep their types; sequences
/// become arrays; mappings and tags are stringified.
pub fn yaml_to_json(value: &serde_yaml::Value) -> Value {
    match value {
        serde_yaml::Value::Null => Value::Null,
        serde_yaml::Value::Bool(b) => Value::Bool(*b),
        serde_yaml::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                Value::from(i)
            } else if let Some(u) = n.as_u64() {
                Value::from(u)
            } else {
                Value::from(n.as_f64().unwrap_or_default())
            }
        }
        serde_yaml::Value::String(s) => Value::String(s.clone()),
        serde_yaml::Value::Sequence(seq) => Value::Array(seq.iter().map(yaml_to_json).collect()),
        serde_yaml::Value::Mapping(map) => Value::String(
            serde_yaml::to_string(&serde_yaml::Value::Mapping(map.clone()))
                .unwrap_or_default()
                .trim()
                .to_string(),
        ),
        serde_yaml::Value::Tagged(tagged) => Value::String(
            serde_yaml::to_string(&tagged.value)
                .unwrap_or_default()
                .trim()
                .to_string(),
        ),
    }
}

/// Days-since-epoch → civil date (Howard Hinnant's algorithm) — enough ISO-8601
/// to stamp captured notes without a date-time dependency.
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { year + 1 } else { year };
    (year, month as u32, day as u32)
}

/// Epoch seconds → `YYYY-MM-DDTHH:MM:SSZ`.
pub fn iso8601_from_epoch(secs: i64) -> String {
    let (year, month, day) = civil_from_days(secs.div_euclid(86_400));
    let sod = secs.rem_euclid(86_400);
    let (h, mi, s) = (sod / 3600, (sod % 3600) / 60, sod % 60);
    format!("{year:04}-{month:02}-{day:02}T{h:02}:{mi:02}:{s:02}Z")
}

/// Paths of notes linking to `target` (backlinks), sorted.
pub fn backlinks(index: &Index, target: &Path) -> Vec<String> {
    let links = brainbag_core::graph::resolve_links(index.all());
    let mut out: Vec<String> = links
        .iter()
        .filter(|(path, refs)| *path != target && refs.out_links.contains(&target.to_path_buf()))
        .map(|(path, _)| path.to_string_lossy().to_string())
        .collect();
    out.sort();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_matches_engine_hashes() {
        assert_eq!(hex(&[0u8, 0x0f, 0xff]), "000fff");
    }

    #[test]
    fn epoch_ms_saturates_pre_epoch() {
        assert_eq!(epoch_ms(UNIX_EPOCH), 0);
        assert_eq!(epoch_ms(UNIX_EPOCH - std::time::Duration::from_secs(1)), 0);
        assert_eq!(
            epoch_ms(UNIX_EPOCH + std::time::Duration::from_millis(1500)),
            1500
        );
    }

    #[test]
    fn iso8601_formats_known_timestamps() {
        assert_eq!(iso8601_from_epoch(0), "1970-01-01T00:00:00Z");
        assert_eq!(iso8601_from_epoch(86_400), "1970-01-02T00:00:00Z");
        // 2026-09-24T00:00:00Z = 1,790,208,000
        assert_eq!(iso8601_from_epoch(1_790_208_000), "2026-09-24T00:00:00Z");
        // Leap-day: 2024-02-29T12:30:59Z = 1,709,209,859
        assert_eq!(iso8601_from_epoch(1_709_209_859), "2024-02-29T12:30:59Z");
    }

    #[test]
    fn yaml_scalars_and_sequences_map_to_json() {
        let parsed: serde_yaml::Value =
            serde_yaml::from_str("n: 3\ns: hi\nb: true\nxs:\n- a\n- 2\n").unwrap();
        // frontmatter_json walks the top-level mapping itself and converts
        // each value — mirror that here; a whole mapping stringifies.
        let map = parsed.as_mapping().unwrap();
        let json = |key: &str| yaml_to_json(map.get(key).unwrap());
        assert_eq!(json("n"), json!(3));
        assert_eq!(json("s"), json!("hi"));
        assert_eq!(json("b"), json!(true));
        assert_eq!(json("xs"), json!(["a", 2]));
    }

    #[test]
    fn yaml_nested_mapping_stringifies() {
        let parsed: serde_yaml::Value = serde_yaml::from_str("deep:\n  k: v\n").unwrap();
        let deep = parsed.as_mapping().unwrap().get("deep").unwrap();
        let json = yaml_to_json(deep);
        assert!(json.as_str().unwrap().contains("k: v"));
    }
}
