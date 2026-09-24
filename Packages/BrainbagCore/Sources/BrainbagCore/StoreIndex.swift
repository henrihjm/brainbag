// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Foundation

/// Snapshot statistics over the Markdown store — everything the menu panel's
/// stats block shows, answered by one scan.
public struct StoreStats: Equatable, Sendable {
    /// A tag and the number of notes carrying it.
    public struct TagCount: Equatable, Sendable {
        public let tag: String
        public let count: Int

        public init(tag: String, count: Int) {
            self.tag = tag
            self.count = count
        }
    }

    /// Number of `.md` notes under the store root, recursively.
    public let noteCount: Int

    /// Notes whose file was modified within the last 7 days of `now`
    /// (the boundary itself counts).
    public let modifiedLast7Days: Int

    /// Top tags from note frontmatter, most-used first, ties alphabetical,
    /// capped at 3.
    public let topTags: [TagCount]

    /// Most recent note modification — the closest disk-honest answer to
    /// "when was something last captured" (a user edit is indistinguishable
    /// from a capture on disk).
    public let lastCapture: Date?

    public init(
        noteCount: Int,
        modifiedLast7Days: Int,
        topTags: [TagCount],
        lastCapture: Date?
    ) {
        self.noteCount = noteCount
        self.modifiedLast7Days = modifiedLast7Days
        self.topTags = topTags
        self.lastCapture = lastCapture
    }
}

/// Enumerates the store and answers the panel's questions.
///
/// Pure Foundation on purpose — the FSEvents-based change observation lives in
/// the app target (`StoreMonitor`), so this package stays portable to iOS and
/// free of any UI-facing dependency.
public struct StoreIndex: Sendable {
    public enum StoreIndexError: Swift.Error, Equatable {
        case storeMissing(URL)
    }

    /// Store root this index scans.
    public let store: StoreLocation

    public init(store: StoreLocation) {
        self.store = store
    }

    /// Scans the store. `now` is injected so recency is testable without
    /// depending on the machine's clock.
    public func stats(now: Date = Date()) throws -> StoreStats {
        guard store.exists else { throw StoreIndexError.storeMissing(store.url) }

        var noteCount = 0
        var recentCount = 0
        var lastCapture: Date?
        var tagCounts: [String: Int] = [:]

        let cutoff = now.addingTimeInterval(-7 * 24 * 60 * 60)
        let enumerator = FileManager.default.enumerator(
            at: store.url,
            includingPropertiesForKeys: [.isRegularFileKey, .contentModificationDateKey],
            options: [.skipsHiddenFiles]
        )
        while let item = enumerator?.nextObject() as? URL {
            // A file deleted (or momentarily unreadable) mid-scan is a race,
            // not a store failure — skip it and count the rest.
            guard let values = try? item.resourceValues(
                forKeys: [.isRegularFileKey, .contentModificationDateKey]
            ), values.isRegularFile == true, item.pathExtension == "md" else { continue }

            noteCount += 1

            if let modified = values.contentModificationDate {
                if modified >= cutoff {
                    recentCount += 1
                }
                lastCapture = [lastCapture, modified].compactMap { $0 }.max()
            }

            let data = try? Data(contentsOf: item)
            let content = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
            for tag in Self.frontmatterTags(in: content) {
                tagCounts[tag, default: 0] += 1
            }
        }

        let topTags = Array(
            tagCounts
                .map { StoreStats.TagCount(tag: $0.key, count: $0.value) }
                .sorted { lhs, rhs in
                    if lhs.count != rhs.count { return lhs.count > rhs.count }
                    return lhs.tag < rhs.tag
                }
                .prefix(3)
        )

        return StoreStats(
            noteCount: noteCount,
            modifiedLast7Days: recentCount,
            topTags: topTags,
            lastCapture: lastCapture
        )
    }

    /// Light frontmatter scan: collects `tags:` written as an inline list
    /// (`tags: [a, b]`), a comma list (`tags: a, b`), or a block list
    /// (`tags:` followed by `- item` lines). Everything outside a leading
    /// `---` block is ignored.
    static func frontmatterTags(in content: String) -> [String] {
        var lines = content
            .split(separator: "\n", omittingEmptySubsequences: false)
            .map(String.init)
        guard lines.first?.trimmingCharacters(in: .whitespacesAndNewlines) == "---" else {
            return []
        }
        lines.removeFirst()

        var tags: [String] = []
        var inBlockList = false
        for line in lines {
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed == "---" { break } // end of the frontmatter block

            if inBlockList {
                if trimmed.hasPrefix("- ") {
                    tags.append(cleanTag(String(trimmed.dropFirst(2))))
                    continue
                }
                inBlockList = false
            }

            if trimmed.hasPrefix("tags:") {
                let rest = String(trimmed.dropFirst("tags:".count))
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if rest.isEmpty {
                    inBlockList = true
                } else if rest.hasPrefix("["), let close = rest.firstIndex(of: "]") {
                    let inside = String(rest[rest.index(after: rest.startIndex)..<close])
                    tags += inside.split(separator: ",").map { cleanTag(String($0)) }
                } else {
                    tags += rest.split(separator: ",").map { cleanTag(String($0)) }
                }
            }
        }
        return tags.filter { !$0.isEmpty }
    }

    private static func cleanTag(_ raw: String) -> String {
        raw.trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: "\""))
    }
}
