import Foundation
import BrainbagCore

/// Panel strings derived from core types — pure so the exact menu-bar wording
/// is unit-testable without a GUI.
enum PanelText {
    /// The store path as shown in the header: home directory abbreviated to `~`.
    static func storePath(
        _ url: URL,
        homeDirectory: URL = URL(fileURLWithPath: NSHomeDirectory())
    ) -> String {
        let path = url.path
        let home = homeDirectory.path
        guard home != "/" else { return path }
        if path == home { return "~" }
        if path.hasPrefix(home + "/") {
            return "~" + String(path.dropFirst(home.count))
        }
        return path
    }

    /// The store-missing row, with a home-abbreviated path.
    static func storeNotFound(
        _ url: URL,
        homeDirectory: URL = URL(fileURLWithPath: NSHomeDirectory())
    ) -> String {
        "Store not found at \(storePath(url, homeDirectory: homeDirectory))"
    }

    /// The one-line sync state shown in the git row — one case per row of the
    /// spec's sync-status table.
    static func gitRow(for state: GitStatus.State) -> String {
        switch state {
        case .notAGitRepository:
            return "Not git-synced — git or any file sync recommended"
        case .current(let branch):
            return "\(branch) · up to date"
        case .dirty(let branch, let uncommitted):
            return "\(branch) · \(uncommitted) uncommitted"
        case .aheadBehind(let branch, let ahead, let behind, let uncommitted):
            var line = "\(branch) · ↑\(ahead) ↓\(behind)"
            if uncommitted > 0 { line += " · \(uncommitted) uncommitted" }
            return line
        case .noUpstream(let branch, let uncommitted):
            var line = "\(branch) · no upstream"
            if uncommitted > 0 { line += " · \(uncommitted) uncommitted" }
            return line
        }
    }

    /// Top-tags line, e.g. "decision, learning, pref".
    static func tagsLine(from tags: [StoreStats.TagCount]) -> String {
        tags.isEmpty ? "no tags yet" : tags.map(\.tag).joined(separator: ", ")
    }
}
