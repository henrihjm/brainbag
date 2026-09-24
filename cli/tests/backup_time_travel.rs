//! Integration tests for the backup/time-travel subcommand surface and the
//! read-only Basic Memory store locator, driven through the binary.
//!
//! Every test redirects the Basic Memory config to a scratch dir via
//! `BASIC_MEMORY_CONFIG_DIR` (or passes `--store`), so the suite never
//! touches the real `~/.basic-memory` or `~/basic-memory`.

use std::fs;
use std::path::{Path, PathBuf};

use assert_cmd::Command;
use predicates::prelude::*;
use predicates::str::contains;

fn brainbag() -> Command {
    Command::cargo_bin("brainbag").expect("the brainbag binary is built")
}

/// A unique scratch root for one test.
fn scratch(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("brainbag-tt-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&path);
    fs::create_dir_all(&path).expect("create scratch dir");
    path
}

/// Seeds `$BASIC_MEMORY_CONFIG_DIR/config.json` with the given JSON.
fn seed_config(config_dir: &Path, json: &str) {
    fs::create_dir_all(config_dir).expect("create config dir");
    fs::write(config_dir.join("config.json"), json).expect("write config.json");
}

/// Snapshots a store dir as (name, contents) pairs, to detect any write.
fn store_state(dir: &Path) -> Vec<(String, Vec<u8>)> {
    let mut entries: Vec<(String, Vec<u8>)> = fs::read_dir(dir)
        .expect("read store dir")
        .map(|entry| {
            let entry = entry.expect("dir entry");
            let name = entry.file_name().to_string_lossy().into_owned();
            let contents = fs::read(entry.path()).unwrap_or_default();
            (name, contents)
        })
        .collect();
    entries.sort();
    entries
}

// ---- help surfaces ----

#[test]
fn top_level_help_lists_all_subcommands() {
    brainbag()
        .arg("--help")
        .assert()
        .stdout(contains("lint"))
        .stdout(contains("migrate"))
        .stdout(contains("backup"))
        .stdout(contains("restore"))
        .stdout(contains("timetravel"))
        .success();
}

#[test]
fn backup_help_lists_retention_flags() {
    brainbag()
        .args(["backup", "--help"])
        .assert()
        .stdout(contains("--store"))
        .stdout(contains("--keep-daily"))
        .stdout(contains("--keep-weekly"))
        .stdout(contains("--keep-monthly"))
        .stdout(contains("--no-prune"))
        .stdout(contains("--quiet"))
        .success();
}

#[test]
fn restore_help_lists_flags() {
    brainbag()
        .args(["restore", "--help"])
        .assert()
        .stdout(contains("SNAPSHOT"))
        .stdout(contains("--target"))
        .stdout(contains("--force"))
        .success();
}

#[test]
fn timetravel_help_lists_flags() {
    brainbag()
        .args(["timetravel", "--help"])
        .assert()
        .stdout(contains("QUERY"))
        .stdout(contains("--as"))
        .stdout(contains("--json"))
        .stdout(contains("--limit"))
        .success();
}

// ---- locator: resolves registered projects, never writes ----

#[test]
fn backup_resolves_registered_projects_without_writing() {
    let root = scratch("backup");
    let notes = root.join("notes");
    fs::create_dir_all(&notes).expect("create store dir");
    fs::write(notes.join("note.md"), "# note\n").expect("seed note");
    seed_config(
        &root.join("config"),
        &format!(
            r#"{{"projects": {{"notes": {{"path": "{}"}}, "more": "{}"}}}}"#,
            notes.display(),
            notes.display()
        ),
    );
    let before = store_state(&notes);

    brainbag()
        .env("BASIC_MEMORY_CONFIG_DIR", root.join("config"))
        .arg("backup")
        .assert()
        .stderr(contains("not implemented"))
        .stderr(contains(notes.to_string_lossy().into_owned()))
        .success();

    assert_eq!(
        before,
        store_state(&notes),
        "the locator must not write to the store"
    );
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn locator_honors_xdg_config_home() {
    let root = scratch("xdg");
    let notes = root.join("notes");
    fs::create_dir_all(&notes).expect("create store dir");
    seed_config(
        &root.join("xdg").join("basic-memory"),
        &format!(r#"{{"projects": {{"notes": "{}"}}}}"#, notes.display()),
    );

    brainbag()
        .env("XDG_CONFIG_HOME", root.join("xdg"))
        .arg("backup")
        .assert()
        .stderr(contains(notes.to_string_lossy().into_owned()))
        .success();
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn basic_memory_config_dir_wins_over_xdg() {
    let root = scratch("precedence");
    let notes = root.join("notes");
    fs::create_dir_all(&notes).expect("create store dir");
    let other = root.join("other");
    fs::create_dir_all(&other).expect("create other dir");
    seed_config(
        &root.join("config"),
        &format!(r#"{{"projects": {{"notes": "{}"}}}}"#, notes.display()),
    );
    seed_config(
        &root.join("xdg").join("basic-memory"),
        &format!(r#"{{"projects": {{"other": "{}"}}}}"#, other.display()),
    );

    brainbag()
        .env("BASIC_MEMORY_CONFIG_DIR", root.join("config"))
        .env("XDG_CONFIG_HOME", root.join("xdg"))
        .arg("backup")
        .assert()
        .stderr(contains(notes.to_string_lossy().into_owned()))
        .stderr(predicate::str::contains(other.to_string_lossy().into_owned()).not())
        .success();
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn backup_errors_when_no_registered_project_dir_exists() {
    let root = scratch("backup-missing");
    seed_config(
        &root.join("config"),
        r#"{"projects": {"gone": "/nonexistent/brainbag-notes"}}"#,
    );

    brainbag()
        .env("BASIC_MEMORY_CONFIG_DIR", root.join("config"))
        .arg("backup")
        .assert()
        .failure()
        .code(2)
        .stderr(contains("no registered Basic Memory project directories"));
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn backup_quiet_prints_nothing_on_success() {
    let root = scratch("quiet");
    let notes = root.join("notes");
    fs::create_dir_all(&notes).expect("create store dir");
    seed_config(
        &root.join("config"),
        &format!(r#"{{"projects": {{"notes": "{}"}}}}"#, notes.display()),
    );

    brainbag()
        .env("BASIC_MEMORY_CONFIG_DIR", root.join("config"))
        .args(["backup", "--quiet"])
        .assert()
        .stdout(predicate::str::is_empty())
        .stderr(predicate::str::is_empty())
        .success();
    let _ = fs::remove_dir_all(&root);
}

// ---- exit-code contract ----

#[test]
fn backup_on_unreadable_store_exits_two() {
    brainbag()
        .args(["backup", "--store", "/nonexistent/brainbag-store"])
        .assert()
        .failure()
        .code(2)
        .stderr(contains("cannot read store path"));
}

#[test]
fn timetravel_on_unreadable_store_exits_two() {
    brainbag()
        .env("HOME", "/nonexistent-brainbag-home")
        .args(["timetravel", "anything"])
        .assert()
        .failure()
        .code(2);
}

// ---- restore: temp-dir default and the live-store guard ----

#[test]
fn restore_defaults_to_temp_target_and_exits_zero() {
    brainbag()
        .args(["restore"])
        .assert()
        .stderr(contains("not implemented"))
        .stderr(contains("latest"))
        .success();
}

#[test]
fn restore_refuses_live_store_without_force() {
    let root = scratch("restore-guard");
    let notes = root.join("notes");
    fs::create_dir_all(&notes).expect("create store dir");
    seed_config(
        &root.join("config"),
        &format!(r#"{{"projects": {{"notes": "{}"}}}}"#, notes.display()),
    );

    brainbag()
        .env("BASIC_MEMORY_CONFIG_DIR", root.join("config"))
        .args(["restore", "--target"])
        .arg(&notes)
        .assert()
        .failure()
        .code(2)
        .stderr(contains("refusing to restore over the live store"));
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn restore_force_allows_live_store_target() {
    let root = scratch("restore-force");
    let notes = root.join("notes");
    fs::create_dir_all(&notes).expect("create store dir");
    seed_config(
        &root.join("config"),
        &format!(r#"{{"projects": {{"notes": "{}"}}}}"#, notes.display()),
    );

    brainbag()
        .env("BASIC_MEMORY_CONFIG_DIR", root.join("config"))
        .args(["restore", "--target"])
        .arg(&notes)
        .args(["--force"])
        .assert()
        .stderr(contains("not implemented"))
        .success();
    let _ = fs::remove_dir_all(&root);
}

// ---- timetravel: the recall plan ----

#[test]
fn timetravel_prints_recall_plan_and_exits_zero() {
    let root = scratch("timetravel");
    let notes = root.join("notes");
    fs::create_dir_all(&notes).expect("create store dir");
    seed_config(
        &root.join("config"),
        &format!(r#"{{"projects": {{"notes": "{}"}}}}"#, notes.display()),
    );

    brainbag()
        .env("BASIC_MEMORY_CONFIG_DIR", root.join("config"))
        .args([
            "timetravel",
            "what did I know about rust",
            "--as",
            "2026-03-31",
            "--limit",
            "5",
        ])
        .assert()
        .stderr(contains("not implemented"))
        .stderr(contains("what did I know about rust"))
        .stderr(contains("2026-03-31"))
        .success();
    let _ = fs::remove_dir_all(&root);
}
