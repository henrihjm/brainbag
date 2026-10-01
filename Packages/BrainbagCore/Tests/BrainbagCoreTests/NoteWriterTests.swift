// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import XCTest
@testable import BrainbagCore

final class NoteWriterTests: XCTestCase {
    func testWritesMarkdownToSlugFile() throws {
        let store = StoreLocation(url: try TestDir.make())
        let note = CapturedNote(title: "T", slug: "auth-flow", markdown: "# T\n\nbody\n")

        let url = try NoteWriter(store: store).write(note)

        XCTAssertEqual(url.lastPathComponent, "auth-flow.md")
        let data = try Data(contentsOf: url)
        XCTAssertEqual(String(data: data, encoding: .utf8), "# T\n\nbody\n")
    }

    func testCollisionAppendsNumericSuffixes() throws {
        let store = StoreLocation(url: try TestDir.make())
        let writer = NoteWriter(store: store)
        let note = CapturedNote(title: "Idea", slug: "idea", markdown: "# Idea\n")

        let first = try writer.write(note)
        let second = try writer.write(note)
        let third = try writer.write(note)

        XCTAssertEqual(first.lastPathComponent, "idea.md")
        XCTAssertEqual(second.lastPathComponent, "idea-2.md")
        XCTAssertEqual(third.lastPathComponent, "idea-3.md")
        for url in [first, second, third] {
            XCTAssertTrue(FileManager.default.fileExists(atPath: url.path))
        }
    }

    func testNeverOverwritesExistingNote() throws {
        let store = StoreLocation(url: try TestDir.make())
        let existing = store.url.appendingPathComponent("foo.md")
        try TestDir.write("KEEP ME", to: existing)

        let url = try NoteWriter(store: store)
            .write(CapturedNote(title: "Foo", slug: "foo", markdown: "# Foo\n"))

        XCTAssertEqual(url.lastPathComponent, "foo-2.md")
        let data = try Data(contentsOf: existing)
        XCTAssertEqual(String(data: data, encoding: .utf8), "KEEP ME")
    }

    func testCreatesMissingStoreDirectory() throws {
        let root = try TestDir.make()
        let store = StoreLocation(url: root.appendingPathComponent("nested/deeper/store"))
        let note = CapturedNote(title: "T", slug: "fresh", markdown: "# T\n")

        let url = try NoteWriter(store: store).write(note)

        XCTAssertTrue(FileManager.default.fileExists(atPath: url.path))
    }
}
