import XCTest
import BrainbagCore
@testable import BrainbagMenubar

/// Pins the exact menu-panel wording for every sync-status table row and the
/// pure header/tags strings — the app-side logic testable without a GUI.
final class PanelTextTests: XCTestCase {
    private let home = URL(fileURLWithPath: "/Users/henri")

    // MARK: storePath

    func testStorePathAbbreviatesHomeDirectory() {
        XCTAssertEqual(
            PanelText.storePath(
                URL(fileURLWithPath: "/Users/henri/basic-memory"),
                homeDirectory: home
            ),
            "~/basic-memory"
        )
    }

    func testStorePathLeavesNonHomePathsAlone() {
        XCTAssertEqual(
            PanelText.storePath(URL(fileURLWithPath: "/Volumes/Store"), homeDirectory: home),
            "/Volumes/Store"
        )
    }

    // MARK: storeNotFound

    func testStoreNotFoundRowUsesAbbreviatedPath() {
        XCTAssertEqual(
            PanelText.storeNotFound(
                URL(fileURLWithPath: "/Users/henri/basic-memory"),
                homeDirectory: home
            ),
            "Store not found at ~/basic-memory"
        )
    }

    // MARK: gitRow — one test per row of the spec's sync-status table

    func testGitRowNotAGitRepository() {
        XCTAssertEqual(
            PanelText.gitRow(for: .notAGitRepository),
            "Not git-synced — git or any file sync recommended"
        )
    }

    func testGitRowCurrent() {
        XCTAssertEqual(PanelText.gitRow(for: .current(branch: "main")), "main · up to date")
    }

    func testGitRowDirty() {
        XCTAssertEqual(
            PanelText.gitRow(for: .dirty(branch: "main", uncommitted: 2)),
            "main · 2 uncommitted"
        )
    }

    func testGitRowAheadBehind() {
        XCTAssertEqual(
            PanelText.gitRow(for: .aheadBehind(branch: "main", ahead: 1, behind: 0, uncommitted: 0)),
            "main · ↑1 ↓0"
        )
    }

    func testGitRowAheadBehindWithUncommitted() {
        XCTAssertEqual(
            PanelText.gitRow(for: .aheadBehind(branch: "main", ahead: 1, behind: 2, uncommitted: 3)),
            "main · ↑1 ↓2 · 3 uncommitted"
        )
    }

    func testGitRowNoUpstream() {
        XCTAssertEqual(
            PanelText.gitRow(for: .noUpstream(branch: "main", uncommitted: 0)),
            "main · no upstream"
        )
    }

    func testGitRowNoUpstreamWithUncommitted() {
        XCTAssertEqual(
            PanelText.gitRow(for: .noUpstream(branch: "feature/x", uncommitted: 1)),
            "feature/x · no upstream · 1 uncommitted"
        )
    }

    // MARK: tagsLine

    func testTagsLineJoinsTopTags() {
        XCTAssertEqual(
            PanelText.tagsLine(from: [
                StoreStats.TagCount(tag: "decision", count: 4),
                StoreStats.TagCount(tag: "learning", count: 2),
                StoreStats.TagCount(tag: "pref", count: 1),
            ]),
            "decision, learning, pref"
        )
    }

    func testTagsLineEmpty() {
        XCTAssertEqual(PanelText.tagsLine(from: []), "no tags yet")
    }
}
