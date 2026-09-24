//! Spec fixture tests — brainbag brief, Verification · Parser.
//!
//! Each test names the acceptance bullet it pins. Fixtures are realistic
//! basic-memory notes (the shapes AGENTS.md teaches agents to write), so
//! these double as the executable description of the note format.

use std::collections::BTreeMap;
use std::path::Path;

use brief_engine::model::{Frontmatter, Note, Timestamp};
use brief_engine::parser::{parse_note, NoteParse, SkipReason};

fn parse(content: &str) -> Note {
    match parse_note(Path::new("People/Henri.md"), content) {
        NoteParse::Parsed(note) => *note,
        NoteParse::Skipped(reason) => panic!("expected a parsed note, skipped: {reason:?}"),
    }
}

fn unwrap_parsed(result: NoteParse) -> Note {
    match result {
        NoteParse::Parsed(note) => *note,
        NoteParse::Skipped(reason) => panic!("expected a parsed note, skipped: {reason:?}"),
    }
}

/// Loads a small store: every fixture must parse or skip without
/// failing the load, and the counts are asserted by the caller.
fn load_store(notes: &[(&str, &str)]) -> (usize, usize) {
    let mut parsed = 0;
    let mut skipped = 0;
    for (path, content) in notes {
        match parse_note(Path::new(path), content) {
            NoteParse::Parsed(_) => parsed += 1,
            NoteParse::Skipped(_) => skipped += 1,
        }
    }
    (parsed, skipped)
}

const PERSON_NOTE: &str = "---\ntitle: Henri\ntype: person\ntags: [brainbag]\npermalink: henri\ncreated: '2026-09-24T08:00:00.000000+00:00'\nmodified: '2026-09-24T20:50:00.000000+00:00'\nrole: Engineering\ncompany: brainbag\n---\n\n- [identity] Engineering at brainbag\n- [preference] Direct, opinionated answers\n- relates_to [[Brief Engine]]\n";

#[test]
fn spec_frontmatter_fields_including_extras_preserved() {
    let note = parse(PERSON_NOTE);
    let fm: &Frontmatter = &note.frontmatter;
    assert_eq!(fm.title.as_deref(), Some("Henri"));
    assert_eq!(fm.note_type.as_deref(), Some("person"));
    assert_eq!(fm.tags, vec!["brainbag"]);
    assert_eq!(fm.permalink.as_deref(), Some("henri"));
    // Authoritative dates parse; the offset form with microseconds is
    // exactly what basic-memory writes. 2026-09-24T08:00:00Z = midnight
    // (1_790_208_000) plus eight hours.
    assert_eq!(
        fm.created.as_ref().map(Timestamp::epoch_seconds),
        Some(1_790_208_000 + 8 * 3_600)
    );
    assert!(fm.modified.is_some());
    // Arbitrary extras preserved as-is.
    let mut expected = BTreeMap::new();
    expected.insert("role".to_string(), "Engineering".to_string());
    expected.insert("company".to_string(), "brainbag".to_string());
    let actual: BTreeMap<String, String> = fm
        .extras
        .iter()
        .map(|(k, v)| (k.clone(), v.raw.clone()))
        .collect();
    assert_eq!(actual, expected);
}

#[test]
fn spec_observations_category_text_tags_context() {
    let note = parse(
        "---\ntitle: T\n---\n\n- [decision] Chose basic-memory #storage (over the official MCP server)\n- [question] Do we need the watcher? #perf\n- [status] shipped\n",
    );
    assert_eq!(note.observations.len(), 3);
    assert_eq!(note.observations[0].category, "decision");
    assert_eq!(note.observations[0].text, "Chose basic-memory");
    assert_eq!(note.observations[0].tags, vec!["storage"]);
    assert_eq!(
        note.observations[0].context.as_deref(),
        Some("over the official MCP server")
    );
    assert_eq!(note.observations[1].category, "question");
    assert_eq!(note.observations[1].tags, vec!["perf"]);
    assert!(note.observations[2].context.is_none());
    assert!(note.observations[2].tags.is_empty());
}

#[test]
fn spec_relations_and_bare_wikilinks() {
    let note = parse(
        "---\ntitle: T\n---\n\n- relates_to [[Portable Knowledge Layer]]\n- caused_by [[Auth Flow]]\n\nThe graph compounds via [[wikilinks]]; see also [[Auth Flow]].\n",
    );
    let relations: Vec<(&str, &str)> = note
        .relations
        .iter()
        .map(|r| (r.relation_type.as_str(), r.target.as_str()))
        .collect();
    assert_eq!(
        relations,
        vec![
            ("relates_to", "Portable Knowledge Layer"),
            ("caused_by", "Auth Flow")
        ]
    );
    // Bare links: in prose and repeated targets both count as occurrences.
    let bare: Vec<&str> = note.wikilinks.iter().map(|w| w.target.as_str()).collect();
    assert_eq!(bare, vec!["wikilinks", "Auth Flow"]);
}

#[test]
fn spec_alias_resolution_case_insensitive_underscore_hyphen() {
    let note = parse(
        "---\ntitle: T\npermalink: auth-flow\n---\n\n[[Auth_Flow]] [[AUTH FLOW]] [[auth-flow]] [[Auth Flow]]\n",
    );
    // Every spelling normalizes to the same resolution key.
    let keys: Vec<&str> = note
        .wikilinks
        .iter()
        .map(|w| w.target_key.as_str())
        .collect();
    assert_eq!(keys, vec!["auth-flow"; 4]);
    assert_eq!(note.permalink_key, "auth-flow");
}

#[test]
fn spec_dangling_links_are_normal_values() {
    let note = parse(
        "---\ntitle: T\n---\n\n- relates_to [[Note That Does Not Exist]]\n\nAnd a bare [[Ghost]].\n",
    );
    assert_eq!(note.relations[0].target, "Note That Does Not Exist");
    assert_eq!(note.relations[0].target_key, "note-that-does-not-exist");
    assert_eq!(note.wikilinks[0].target, "Ghost");
    assert!(note.warnings.is_empty(), "dangling links are not warnings");
}

#[test]
fn spec_permalink_falls_back_to_kebab_title_then_filename() {
    // Title present → kebab of title.
    let note = parse("---\ntitle: Auth Flow Decisions\n---\n");
    assert_eq!(note.permalink, "auth-flow-decisions");
    // No title → kebab of the file stem.
    let bare = unwrap_parsed(parse_note(
        Path::new("Projects/Deep Work.md"),
        "# Deep Work\n",
    ));
    assert_eq!(bare.title, "Deep Work");
    assert_eq!(bare.permalink, "deep-work");
}

#[test]
fn spec_note_without_frontmatter_is_valid() {
    let note = parse("# Just Markdown\n\n- [note] content stands alone\n");
    assert_eq!(note.title, "Henri"); // falls back to the fixture's file stem
    assert_eq!(note.observations.len(), 1);
    assert!(note.frontmatter.title.is_none());
}

#[test]
fn spec_malformed_frontmatter_is_skipped_and_counted_without_failing_the_store() {
    let malformed = "---\ntitle: Broken\nthis line has no colon\n---\n";
    let unterminated = "---\ntitle: Also Broken\nbody without a closing fence";
    let healthy = PERSON_NOTE;

    let (parsed, skipped) = load_store(&[
        ("People/Henri.md", healthy),
        ("Notes/malformed.md", malformed),
        ("Notes/unterminated.md", unterminated),
    ]);

    // The store load completes; the two damaged notes are skipped and
    // counted, the healthy note survives.
    assert_eq!((parsed, skipped), (1, 2));
    // And the skip reasons are inspectable, not swallowed.
    for (path, content) in [
        ("Notes/malformed.md", malformed),
        ("Notes/unterminated.md", unterminated),
    ] {
        match parse_note(Path::new(path), content) {
            NoteParse::Skipped(SkipReason::MalformedFrontmatter(detail)) => {
                assert!(!detail.is_empty());
            }
            other => panic!("expected a counted skip for {path}, got {other:?}"),
        }
    }
}

#[test]
fn spec_edge_body_damage_never_fails_the_load() {
    // Unclosed link brackets, stray punctuation, and checkbox noise are
    // all just body text — the note still parses.
    let note = parse("[[[[unclosed ]]]] and - [ ] a task and [[\nmore prose\n");
    assert_eq!(note.title, "Henri");
    assert!(note.warnings.is_empty());
}
