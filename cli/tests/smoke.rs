//! Smoke tests for the `brainbag` binary.
//!
//! Pins the CLI surface (help exits 0), the lint exit-code semantics on a
//! readable store, and the stub migrate behavior. The full conformance suite
//! over the fixture corpus lives in `conformance.rs`.

use std::path::PathBuf;

use assert_cmd::Command;
use predicates::str::contains;

fn brainbag() -> Command {
    Command::cargo_bin("brainbag").expect("the brainbag binary is built")
}

/// An empty directory under the OS temp dir — a readable, valid store root.
fn empty_store(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("{name}-{}", std::process::id()));
    std::fs::create_dir_all(&path).expect("create empty store directory");
    path
}

fn discard(path: &PathBuf) {
    let _ = std::fs::remove_dir_all(path);
}

#[test]
fn top_level_help_exits_zero() {
    brainbag().arg("--help").assert().success();
}

#[test]
fn lint_help_exits_zero() {
    brainbag().args(["lint", "--help"]).assert().success();
}

#[test]
fn migrate_help_exits_zero() {
    brainbag().args(["migrate", "--help"]).assert().success();
}

#[test]
fn lint_exits_zero_on_empty_store() {
    let store = empty_store("brainbag-smoke-lint");
    brainbag().arg("lint").arg(&store).assert().success();
    discard(&store);
}

#[test]
fn migrate_stub_exits_zero_on_readable_store() {
    let store = empty_store("brainbag-smoke-migrate");
    brainbag()
        .arg("migrate")
        .arg(&store)
        .assert()
        .stderr(contains("not implemented"))
        .success();
    discard(&store);
}

#[test]
fn lint_on_unreadable_store_exits_two() {
    brainbag()
        .args(["lint", "/nonexistent/brainbag-store"])
        .assert()
        .failure()
        .code(2);
}
