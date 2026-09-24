//! The conformance suite: the compiled binary against the fixture corpus.
//!
//! Fixtures are data (`store-format/fixtures/`); each invalid fixture asserts
//! exactly its declared rule ID and severity, so a rule regression names
//! itself. Runs over copies in the OS temp dir — the corpus in-tree is never
//! touched.

use std::fs;
use std::path::{Path, PathBuf};

use assert_cmd::Command;
use serde_json::Value;

/// Repo root: one level up from this crate (`cli/`).
fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("cli/ has a parent")
        .to_path_buf()
}

fn fixture_root() -> PathBuf {
    repo_root().join("store-format/fixtures")
}

/// Fresh copy of the whole fixture corpus in the OS temp dir, keyed by name.
fn copied_fixtures(name: &str) -> PathBuf {
    let target = temp_store(name);
    copy_tree(&fixture_root(), &target);
    target
}

fn temp_store(name: &str) -> PathBuf {
    let target = std::env::temp_dir().join(format!(
        "brainbag-conformance-{name}-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&target);
    fs::create_dir_all(&target).expect("create temp store");
    target
}

fn copy_tree(source: &Path, target: &Path) {
    for entry in fs::read_dir(source).expect("readable source") {
        let entry = entry.expect("entry");
        let file_type = entry.file_type().expect("file type");
        let destination = target.join(entry.file_name());
        if file_type.is_dir() {
            fs::create_dir_all(&destination).expect("create nested dir");
            copy_tree(&entry.path(), &destination);
        } else {
            fs::copy(entry.path(), &destination).expect("copy file");
        }
    }
}

fn discard(path: &Path) {
    let _ = fs::remove_dir_all(path);
}

/// A temp store containing exactly the named fixture files (paths relative to
/// the fixture root) — isolation, so unrelated fixtures cannot add findings.
fn store_with(name: &str, fixtures: &[&str]) -> PathBuf {
    let root = temp_store(name);
    for fixture in fixtures {
        let source = fixture_root().join(fixture);
        let destination = root.join(Path::new(fixture).file_name().expect("fixture has a name"));
        fs::copy(&source, &destination).expect("copy fixture into store");
    }
    root
}

fn lint(store: &Path) -> Value {
    let output = brainbag()
        .args(["lint", "--format=json"])
        .arg(store)
        .output()
        .expect("brainbag lint runs");
    let stdout = String::from_utf8(output.stdout).expect("UTF-8 output");
    serde_json::from_str(&stdout)
        .unwrap_or_else(|error| panic!("lint JSON parses: {error}\n{stdout}"))
}

fn brainbag() -> Command {
    Command::cargo_bin("brainbag").expect("the brainbag binary is built")
}

/// (rule, severity, file) triples of a report's findings.
fn findings_of(report: &Value) -> Vec<(&str, &str, String)> {
    report["findings"]
        .as_array()
        .expect("findings array")
        .iter()
        .map(|finding| {
            (
                finding["rule"].as_str().expect("rule"),
                finding["severity"].as_str().expect("severity"),
                finding["file"].as_str().expect("file").to_string(),
            )
        })
        .collect()
}

/// Every invalid fixture produces exactly its declared rule ID and severity.
/// `dangling-link` is excluded: `link.dangling` belongs to the link-resolution
/// subtask and its rule is not in the registry yet.
#[test]
fn invalid_fixtures_produce_exactly_their_declared_findings() {
    let cases: &[(&str, &str, &str)] = &[
        ("invalid/frontmatter-parse.md", "frontmatter.parse", "error"),
        ("invalid/missing-title.md", "title.required", "error"),
        (
            "invalid/missing-permalink.md",
            "permalink.required",
            "error",
        ),
        // Warning per the spec catalog and the fixture README index.
        (
            "invalid/bad-permalink-shape.md",
            "permalink.shape",
            "warning",
        ),
        ("invalid/missing-type.md", "type.required", "error"),
        // Warning per the spec catalog and the fixture README index.
        (
            "invalid/modified-before-created.md",
            "timestamps.order",
            "warning",
        ),
        (
            "invalid/future-version.md",
            "version.unknown-future",
            "error",
        ),
        (
            "invalid/naming/filename-divergence.md",
            "folder.filename-divergence",
            "info",
        ),
    ];
    for (fixture, rule, severity) in cases {
        let key = fixture.replace(['/', '.'], "-");
        let store = store_with(&format!("single-{key}"), &[fixture]);
        let report = lint(&store);
        let findings = findings_of(&report);
        assert_eq!(
            findings.len(),
            1,
            "{fixture}: expected exactly one finding, got {findings:?}"
        );
        let (found_rule, found_severity, found_file) = &findings[0];
        assert_eq!(
            found_rule, rule,
            "{fixture}: fixture names its own regression"
        );
        assert_eq!(
            found_severity, severity,
            "{fixture}: severity per the spec catalog and fixture index"
        );
        assert_eq!(
            Path::new(found_file).file_name(),
            Path::new(fixture).file_name(),
            "{fixture}: finding names the fixture file"
        );
        discard(&store);
    }
}

/// The store-wide duplicate pair: both members flagged with
/// `permalink.duplicate`, plus the inherent `folder.filename-divergence` info
/// findings the README index documents.
#[test]
fn duplicate_permalink_pair_flags_both_members() {
    let store = store_with(
        "duplicate-pair",
        &[
            "invalid/duplicate-permalink-a.md",
            "invalid/duplicate-permalink-b.md",
        ],
    );
    let report = lint(&store);
    let findings = findings_of(&report);
    let duplicates = findings
        .iter()
        .filter(|(rule, _, _)| *rule == "permalink.duplicate")
        .count();
    let divergences = findings
        .iter()
        .filter(|(rule, _, _)| *rule == "folder.filename-divergence")
        .count();
    assert_eq!(duplicates, 2, "both members flagged: {findings:?}");
    assert_eq!(
        divergences, 2,
        "README note 1: inherent info findings: {findings:?}"
    );
    assert_eq!(findings.len(), 4, "nothing else fires: {findings:?}");
    for (rule, severity, file) in &findings {
        let expected_severity = if *rule == "permalink.duplicate" {
            "error"
        } else {
            "info"
        };
        assert_eq!(*severity, expected_severity, "{file}: severity per catalog");
    }
    discard(&store);
}

/// The valid tree lints to exactly one finding: the grandfathered v0 note's
/// `note.version-missing` warning — and nothing else.
#[test]
fn valid_tree_produces_exactly_one_expected_warning() {
    let store = copied_fixtures("valid-tree");
    let report = lint(&store.join("valid"));
    let findings = findings_of(&report);
    assert_eq!(
        findings,
        vec![(
            "note.version-missing",
            "warning",
            "grandfathered-v0.md".to_string()
        )],
        "valid/ must be clean except the declared v0 warning"
    );
    assert_eq!(report["summary"]["errors"], 0);
    assert_eq!(report["summary"]["warnings"], 1);
    assert_eq!(report["summary"]["info"], 0);
    assert_eq!(report["tool"], "brainbag-lint");
    assert_eq!(report["spec_version"], 1);
    discard(&store);
}

/// Exit-code semantics on the valid tree: 1 at the default warning threshold,
/// 0 at `--error-on=error` (the warning does not trip it), 1 at
/// `--error-on=info` (the warning trips it — deliberate and correct; the
/// spec's self-gate section will be corrected to run at `error`).
#[test]
fn valid_tree_exit_codes_follow_the_threshold() {
    let store = copied_fixtures("valid-exits");
    let valid = store.join("valid");
    brainbag()
        .args(["lint", "--format=json"])
        .arg(&valid)
        .assert()
        .failure()
        .code(1);
    brainbag()
        .args(["lint", "--format=json", "--error-on=error"])
        .arg(&valid)
        .assert()
        .success();
    brainbag()
        .args(["lint", "--format=json", "--error-on=info"])
        .arg(&valid)
        .assert()
        .failure()
        .code(1);
    discard(&store);
}

/// Error-severity fixtures exit 1 at the default threshold.
#[test]
fn error_fixtures_exit_one() {
    for fixture in [
        "invalid/frontmatter-parse.md",
        "invalid/missing-title.md",
        "invalid/missing-permalink.md",
        "invalid/missing-type.md",
        "invalid/future-version.md",
    ] {
        let name = format!("exit-{}", fixture.replace(['/', '.'], "-"));
        let store = store_with(&name, &[fixture]);
        brainbag()
            .args(["lint", "--format=json"])
            .arg(&store)
            .assert()
            .failure()
            .code(1);
        discard(&store);
    }
}

/// The info-severity hygiene fixture exits 0 at the default warning threshold.
#[test]
fn info_fixture_exits_zero_at_default_threshold() {
    let store = store_with("exit-info", &["invalid/naming/filename-divergence.md"]);
    brainbag()
        .args(["lint", "--format=json"])
        .arg(&store)
        .assert()
        .success();
    discard(&store);
}

/// Human output renders the finding, its severity, and the scan footer.
#[test]
fn human_format_renders_findings_and_footer() {
    let store = copied_fixtures("human-format");
    brainbag()
        .args(["lint", "--format=human"])
        .arg(store.join("valid"))
        .assert()
        .failure()
        .code(1)
        .stdout(predicates::str::contains("note.version-missing"))
        .stdout(predicates::str::contains("warning"))
        .stdout(predicates::str::contains("grandfathered-v0.md"))
        .stdout(predicates::str::contains("1 warning"));
    discard(&store);
}
