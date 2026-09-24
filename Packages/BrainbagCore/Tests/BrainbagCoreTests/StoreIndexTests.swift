// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import XCTest
@testable import BrainbagCore

final class StoreIndexTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_790_000_000)

    private func dayOffset(_ days: Double) -> Date {
        now.addingTimeInterval(days * 24 * 60 * 60)
    }

    func testEmptyStoreYieldsZeroedStats() throws {
        let store = StoreLocation(url: try TestDir.make())

        let stats = try StoreIndex(store: store).stats(now: now)

        XCTAssertEqual(stats.noteCount, 0)
        XCTAssertEqual(stats.modifiedLast7Days, 0)
        XCTAssertEqual(stats.topTags, [])
        XCTAssertNil(stats.lastCapture)
    }

    func testMissingStoreThrows() throws {
        let missing = try TestDir.make().appendingPathComponent("no-store-here")

        XCTAssertThrowsError(try StoreIndex(store: StoreLocation(url: missing)).stats(now: now))
    }

    func testCountsAndRecencyFromDatedFixtures() throws {
        let store = StoreLocation(url: try TestDir.make())
        try TestDir.write("older", to: store.url.appendingPathComponent("old.md"),
                          modified: dayOffset(-30))
        try TestDir.write("fresh", to: store.url.appendingPathComponent("fresh.md"),
                          modified: dayOffset(-1))
        try TestDir.write("boundary", to: store.url.appendingPathComponent("boundary.md"),
                          modified: dayOffset(-7))

        let stats = try StoreIndex(store: store).stats(now: now)

        XCTAssertEqual(stats.noteCount, 3)
        // The 7-day boundary itself counts as recent; 30 days does not.
        XCTAssertEqual(stats.modifiedLast7Days, 2)
        XCTAssertEqual(stats.lastCapture, dayOffset(-1))
    }

    func testTopTagsAcrossFrontmatterStyles() throws {
        let store = StoreLocation(url: try TestDir.make())
        try TestDir.write(
            "---\ntitle: A\ntags: [decision, learning]\n---\n\nbody",
            to: store.url.appendingPathComponent("a.md")
        )
        try TestDir.write(
            "---\ntitle: B\ntags:\n  - decision\n  - pref\n---\n\nbody",
            to: store.url.appendingPathComponent("b.md")
        )
        try TestDir.write(
            "---\ntitle: C\ntags: decision, learning\n---\n\nbody",
            to: store.url.appendingPathComponent("c.md")
        )
        try TestDir.write(
            "no frontmatter here",
            to: store.url.appendingPathComponent("d.md")
        )

        let stats = try StoreIndex(store: store).stats(now: now)

        XCTAssertEqual(stats.topTags, [
            StoreStats.TagCount(tag: "decision", count: 3),
            StoreStats.TagCount(tag: "learning", count: 2),
            StoreStats.TagCount(tag: "pref", count: 1),
        ])
    }

    func testTopTagsCappedAtThreeWithAlphabeticalTies() throws {
        let store = StoreLocation(url: try TestDir.make())
        try TestDir.write(
            "---\ntags: [delta, alpha, charlie, bravo]\n---\n\nbody",
            to: store.url.appendingPathComponent("a.md")
        )

        let stats = try StoreIndex(store: store).stats(now: now)

        XCTAssertEqual(stats.topTags.map(\.tag), ["alpha", "bravo", "charlie"])
    }

    func testNonMarkdownAndHiddenFilesAreIgnoredButSubfoldersCount() throws {
        let store = StoreLocation(url: try TestDir.make())
        try TestDir.write("note", to: store.url.appendingPathComponent("note.md"))
        try TestDir.write("ignore me", to: store.url.appendingPathComponent("readme.txt"))
        try TestDir.write("hidden", to: store.url.appendingPathComponent(".secret.md"))
        let subdirectory = store.url.appendingPathComponent("projects", isDirectory: true)
        try FileManager.default.createDirectory(at: subdirectory, withIntermediateDirectories: true)
        try TestDir.write("nested note", to: subdirectory.appendingPathComponent("nested.md"))

        let stats = try StoreIndex(store: store).stats(now: now)

        XCTAssertEqual(stats.noteCount, 2)
    }
}
