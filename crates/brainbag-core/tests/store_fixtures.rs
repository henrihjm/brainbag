//! Integration tests over the committed fixture store (`fixtures/`). The
//! fixtures pin every health finding type, the graph shape, search behavior,
//! round-trip preservation, and conflict handling against real on-disk files.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use brainbag_core::{
    hash_bytes, load_store, run_checks, save_note, HealthCheck, HealthOptions, SaveError, Severity,
};

/// 2024-06-01T00:00:00Z — anchors staleness deterministically: fixture
/// `modified` dates are fixed in frontmatter, other notes fall back to file
/// mtimes (which git checkout sets in the future of this clock).
fn now() -> SystemTime {
    UNIX_EPOCH + Duration::from_secs(1_717_200_000)
}

fn fixtures_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures")
}

/// Recursively copy the fixture store into a tempdir so tests can mutate a
/// copy and the committed fixtures stay pristine.
fn copy_store(src: &Path, dst: &Path) {
    fs::create_dir_all(dst).expect("create dst dir");
    for entry in fs::read_dir(src).expect("read src dir") {
        let entry = entry.expect("dir entry");
        let target = dst.join(entry.file_name());
        if entry.file_type().expect("file type").is_dir() {
            copy_store(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), &target).expect("copy file");
        }
    }
}

fn load_fixtures() -> brainbag_core::LoadOutcome {
    load_store(&fixtures_root()).expect("fixture store loads")
}

#[test]
fn fixture_store_loads_expected_notes() {
    let outcome = load_fixtures();
    // Nine Markdown notes; notes.txt and .obsidian/config.json are ignored,
    // and nothing was unreadable.
    assert_eq!(outcome.index.len(), 10, "notes: {:#?}", outcome.index.all());
    assert!(outcome.skipped.is_empty(), "skipped: {:?}", outcome.skipped);
    let paths: Vec<&PathBuf> = outcome.index.all().iter().map(|n| &n.path).collect();
    assert!(paths.contains(&&PathBuf::from("index.md")));
    assert!(paths.contains(&&PathBuf::from("concepts/orphan-island.md")));
}

#[test]
fn fixture_graph_yields_expected_nodes_and_edges() {
    let outcome = load_fixtures();
    let notes = outcome.index.all();
    let refs = brainbag_core::graph::resolve_links(notes);

    // Nine resolved edges:
    //   index -> portable (relates_to), index -> secret, index -> broken-link,
    //   portable -> index, stale -> index, and duplicate-a/b, malformed,
    //   no-frontmatter -> index (all links_to)
    let total_edges: usize = refs.values().map(|r| r.out_links.len()).sum();
    assert_eq!(total_edges, 9, "refs: {refs:?}");

    let index_refs = &refs[&PathBuf::from("index.md")];
    assert!(index_refs
        .out_links
        .contains(&PathBuf::from("concepts/portable-knowledge-layer.md")));
    assert!(index_refs
        .out_links
        .contains(&PathBuf::from("concepts/secret-candidate.md")));
    assert!(index_refs
        .out_links
        .contains(&PathBuf::from("concepts/broken-link.md")));

    // Resolution by permalink ([[index]]) and by title ([[Secret Candidate]]).
    assert!(refs[&PathBuf::from("concepts/portable-knowledge-layer.md")]
        .out_links
        .contains(&PathBuf::from("index.md")));
    assert!(refs[&PathBuf::from("concepts/stale-note.md")]
        .out_links
        .contains(&PathBuf::from("index.md")));

    // The broken wikilink produces no edge and is reported as unresolved.
    let broken = &refs[&PathBuf::from("concepts/broken-link.md")];
    assert!(broken.out_links.is_empty());
    assert_eq!(broken.unresolved, vec!["Missing Target".to_string()]);
}

#[test]
fn fixture_health_finds_each_finding_type() {
    let outcome = load_fixtures();
    let findings = run_checks(outcome.index.all(), &HealthOptions::default(), now());

    let count = |check: HealthCheck| findings.iter().filter(|f| f.check == check).count();
    assert_eq!(count(HealthCheck::Orphan), 1, "{findings:?}");
    assert_eq!(count(HealthCheck::BrokenLink), 1, "{findings:?}");
    assert_eq!(count(HealthCheck::DuplicatePermalink), 2, "{findings:?}");
    assert_eq!(count(HealthCheck::MissingFrontmatter), 2, "{findings:?}");
    assert_eq!(count(HealthCheck::Stale), 1, "{findings:?}");
    assert_eq!(count(HealthCheck::SecretCandidate), 1, "{findings:?}");

    // Spot-check each finding's subject and severity.
    let orphan = findings
        .iter()
        .find(|f| f.check == HealthCheck::Orphan)
        .unwrap();
    assert_eq!(orphan.path, Path::new("concepts/orphan-island.md"));
    assert_eq!(orphan.severity, Severity::Info);

    let broken = findings
        .iter()
        .find(|f| f.check == HealthCheck::BrokenLink)
        .unwrap();
    assert_eq!(broken.path, Path::new("concepts/broken-link.md"));
    assert_eq!(broken.detail.as_deref(), Some("Missing Target"));

    let dupes: Vec<&PathBuf> = findings
        .iter()
        .filter(|f| f.check == HealthCheck::DuplicatePermalink)
        .map(|f| &f.path)
        .collect();
    assert_eq!(
        dupes,
        vec![
            &PathBuf::from("concepts/duplicate-a.md"),
            &PathBuf::from("concepts/duplicate-b.md")
        ]
    );

    let stale = findings
        .iter()
        .find(|f| f.check == HealthCheck::Stale)
        .unwrap();
    assert_eq!(stale.path, Path::new("concepts/stale-note.md"));
    assert_eq!(stale.severity, Severity::Info);

    let secret = findings
        .iter()
        .find(|f| f.check == HealthCheck::SecretCandidate)
        .unwrap();
    assert_eq!(secret.path, Path::new("concepts/secret-candidate.md"));
    assert_eq!(secret.severity, Severity::High);
    // The finding redacts the candidate.
    assert!(!secret
        .detail
        .as_deref()
        .unwrap_or("")
        .contains("abcdefghij"));
}

#[test]
fn fixture_index_searches_titles_bodies_and_tags() {
    let outcome = load_fixtures();
    let index = &outcome.index;

    // Title match outranks the body-only mention in index.md's wikilink.
    let hits = index.search("knowledge", None);
    assert_eq!(hits.len(), 2, "{hits:?}");
    assert_eq!(hits[0].title, "Portable Knowledge Layer");

    // Body match, case-insensitive ("plain" appears in two bodies).
    let hits = index.search("PLAIN", None);
    assert_eq!(hits.len(), 2, "{hits:?}");

    // A body token unique to one note yields exactly one hit.
    let hits = index.search("untouched", None);
    assert_eq!(hits.len(), 1, "{hits:?}");

    // Tag filter narrows body matches.
    let hits = index.search("markdown", None);
    assert!(!hits.is_empty());
    let hits = index.search("markdown", Some("concept"));
    assert_eq!(hits.len(), 1, "{hits:?}");
    let hits = index.search("markdown", Some("meta"));
    assert_eq!(hits.len(), 0, "{hits:?}");
}

#[test]
fn fixture_round_trip_preserves_known_and_unknown_fields() {
    let outcome = load_fixtures();
    for note in outcome.index.all() {
        if note.frontmatter_state != brainbag_core::FrontmatterState::Parsed {
            continue; // malformed.md keeps its raw bytes; never round-trips
        }
        let raw = note
            .to_markdown()
            .unwrap_or_else(|e| panic!("{}: {e}", note.path.display()));
        let reparsed = brainbag_core::parse_note(note.path.clone(), &raw, note.mtime);
        assert_eq!(reparsed.title, note.title, "{}", note.path.display());
        assert_eq!(
            reparsed.permalink,
            note.permalink,
            "{}",
            note.path.display()
        );
        assert_eq!(
            reparsed.note_type,
            note.note_type,
            "{}",
            note.path.display()
        );
        assert_eq!(reparsed.tags, note.tags, "{}", note.path.display());
        assert_eq!(reparsed.body, note.body, "{}", note.path.display());
    }

    // Unknown frontmatter fields on index.md survive the round trip verbatim.
    let index = outcome
        .index
        .all()
        .iter()
        .find(|n| n.path == Path::new("index.md"))
        .unwrap();
    let raw = index.to_markdown().unwrap();
    assert!(raw.contains("source: wikipedia"), "{raw}");
    assert!(raw.contains("count: 3"), "{raw}");
}

#[test]
fn fixture_save_conflicts_on_external_change_then_succeeds_on_fresh_base() {
    let dir = tempfile::tempdir().unwrap();
    copy_store(&fixtures_root(), dir.path());

    let outcome = load_store(dir.path()).unwrap();
    let note = outcome
        .index
        .all()
        .iter()
        .find(|n| n.path == Path::new("concepts/orphan-island.md"))
        .unwrap()
        .clone();
    let base = note.hash;

    // Another writer (MCP client, editor) rewrites the file mid-session.
    let target = dir.path().join("concepts/orphan-island.md");
    fs::write(
        &target,
        "---\ntitle: Orphan Island\npermalink: orphan-island\n---\n\nRewritten by another writer.\n",
    )
    .unwrap();

    let mut edited = note.clone();
    edited.body = "My dashboard draft.\n".to_string();
    match save_note(dir.path(), &edited, base) {
        Err(SaveError::Conflict { .. }) => {}
        other => panic!("expected conflict, got {other:?}"),
    }
    // Nothing was overwritten and no temp file was left behind.
    assert!(fs::read_to_string(&target)
        .unwrap()
        .contains("Rewritten by another writer."));
    assert!(
        !fs::read_dir(dir.path().join("concepts"))
            .unwrap()
            .filter_map(|e| e.ok())
            .any(|e| e.file_name().to_string_lossy().contains(".tmp")),
        "temp file left behind"
    );

    // With a fresh base (reloaded after the external change), the save lands.
    let reloaded = load_store(dir.path()).unwrap();
    let fresh = reloaded
        .index
        .all()
        .iter()
        .find(|n| n.path == Path::new("concepts/orphan-island.md"))
        .unwrap()
        .clone();
    let new_hash = save_note(dir.path(), &fresh, fresh.hash).unwrap();
    let on_disk = fs::read(&target).unwrap();
    assert_eq!(new_hash, hash_bytes(&on_disk));
}
