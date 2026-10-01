// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import XCTest
@testable import BrainbagCore

/// Parser coverage over recorded `git status --porcelain -b` outputs — one
/// case per sync-status row in the spec's panel table.
final class GitStatusTests: XCTestCase {
    func testEmptyOutputMeansNotAGitRepository() {
        XCTAssertEqual(GitStatus.parse(""), .notAGitRepository)
    }

    func testCleanBranchWithUpstreamIsCurrent() {
        XCTAssertEqual(
            GitStatus.parse("## main...origin/main\n"),
            .current(branch: "main")
        )
    }

    func testUncommittedChangesOnlyIsDirty() {
        XCTAssertEqual(
            GitStatus.parse("## main...origin/main\n M notes/a.md\n?? scratch/b.txt\n"),
            .dirty(branch: "main", uncommitted: 2)
        )
    }

    func testAheadOnlyCountsAsAheadBehind() {
        XCTAssertEqual(
            GitStatus.parse("## main...origin/main [ahead 1]\n"),
            .aheadBehind(branch: "main", ahead: 1, behind: 0, uncommitted: 0)
        )
    }

    func testBehindOnlyCountsAsAheadBehind() {
        XCTAssertEqual(
            GitStatus.parse("## main...origin/main [behind 2]\n"),
            .aheadBehind(branch: "main", ahead: 0, behind: 2, uncommitted: 0)
        )
    }

    func testAheadBehindWithUncommittedChanges() {
        XCTAssertEqual(
            GitStatus.parse("## feature/x...origin/feature/x [ahead 1, behind 2]\n M a.md\n"),
            .aheadBehind(branch: "feature/x", ahead: 1, behind: 2, uncommitted: 1)
        )
    }

    func testBranchWithoutUpstreamIsNoUpstream() {
        XCTAssertEqual(
            GitStatus.parse("## main\n M x.md\n"),
            .noUpstream(branch: "main", uncommitted: 1)
        )
    }

    func testGoneUpstreamFallsBackToNoUpstream() {
        XCTAssertEqual(
            GitStatus.parse("## main...origin/main [gone]\n"),
            .noUpstream(branch: "main", uncommitted: 0)
        )
    }

    func testNoCommitsYetHeaderMapsToNoUpstream() {
        XCTAssertEqual(
            GitStatus.parse("## No commits yet on main\n"),
            .noUpstream(branch: "main", uncommitted: 0)
        )
    }

    func testDetachedHeadMapsToNoUpstream() {
        XCTAssertEqual(
            GitStatus.parse("## HEAD (no branch)\n"),
            .noUpstream(branch: "HEAD", uncommitted: 0)
        )
    }

    func testRenameEntryCountsOnce() {
        XCTAssertEqual(
            GitStatus.parse("## main...origin/main\nR  old.md -> new.md\n"),
            .dirty(branch: "main", uncommitted: 1)
        )
    }
}

#if !os(iOS)
/// Thin integration coverage for the `Process` shim — the parser above does
/// the heavy lifting; these prove the executor runs and feeds it.
final class GitStatusCommandTests: XCTestCase {
    func testNonRepositoryDirectoryReportsNotAGitRepository() throws {
        let directory = try TestDir.make()

        XCTAssertEqual(GitStatusCommand.state(in: directory), .notAGitRepository)
    }

    func testFreshGitRepositoryHasNoUpstream() throws {
        let directory = try TestDir.make()
        try runGit(["init"], in: directory)
        try TestDir.write("captured", to: directory.appendingPathComponent("a.md"))

        let state = GitStatusCommand.state(in: directory)

        guard case .noUpstream(_, let uncommitted) = state else {
            XCTFail("Expected noUpstream, got \(state)")
            return
        }
        XCTAssertEqual(uncommitted, 1)
    }

    private func runGit(_ arguments: [String], in directory: URL) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = arguments
        process.currentDirectoryURL = directory
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try process.run()
        process.waitUntilExit()
        XCTAssertEqual(process.terminationStatus, 0, "git \(arguments.joined(separator: " ")) failed")
    }
}
#endif
