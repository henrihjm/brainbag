// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import XCTest
@testable import BrainbagCore

final class QuickCaptureTests: XCTestCase {
    /// 2026-09-24 14:32 UTC — matches the spec's fallback-title example.
    private var now: Date {
        var components = DateComponents()
        components.timeZone = TimeZone(secondsFromGMT: 0)
        components.year = 2026
        components.month = 9
        components.day = 24
        components.hour = 14
        components.minute = 32
        return Calendar(identifier: .gregorian).date(from: components)!
    }

    func testFirstLineBecomesTitleAndSlug() throws {
        let note = try XCTUnwrap(
            QuickCapture.note(from: "Auth flow decisions\nwe log the choice here", now: now)
        )

        XCTAssertEqual(note.title, "Auth flow decisions")
        XCTAssertEqual(note.slug, "auth-flow-decisions")
        XCTAssertTrue(note.markdown.hasPrefix("# Auth flow decisions\n"))
        XCTAssertTrue(note.markdown.contains("we log the choice here"))
        XCTAssertTrue(note.markdown.contains("*captured by brainbag menubar*"))
    }

    func testMarkdownShapeIsTitleBodyFooter() throws {
        let note = try XCTUnwrap(
            QuickCapture.note(from: "Sync status row\nwhat it must show\nhonestly", now: now)
        )

        XCTAssertEqual(
            note.markdown,
            "# Sync status row\n\nwhat it must show\nhonestly\n\n*captured by brainbag menubar*\n"
        )
    }

    func testSingleLineCaptureHasNoBodyButKeepsFooter() throws {
        let note = try XCTUnwrap(QuickCapture.note(from: "Just a thought", now: now))

        XCTAssertEqual(
            note.markdown,
            "# Just a thought\n\n*captured by brainbag menubar*\n"
        )
    }

    func testTitlelessBodyUsesTimestampedFallback() throws {
        let note = try XCTUnwrap(
            QuickCapture.note(from: "\n\nbody came without a title", now: now)
        )

        XCTAssertEqual(note.title, "Quick capture 2026-09-24 14-32")
        XCTAssertEqual(note.slug, "quick-capture-2026-09-24-14-32")
        XCTAssertTrue(note.markdown.contains("body came without a title"))
    }

    func testEmptyCaptureYieldsNothingToWrite() {
        XCTAssertNil(QuickCapture.note(from: "", now: now))
        XCTAssertNil(QuickCapture.note(from: "   \n  \n", now: now))
    }

    func testPunctuationOnlyTitleFallsBackWholesale() throws {
        let note = try XCTUnwrap(
            QuickCapture.note(from: "???!!\ncontent survives", now: now)
        )

        XCTAssertEqual(note.title, "Quick capture 2026-09-24 14-32")
        XCTAssertEqual(note.slug, "quick-capture-2026-09-24-14-32")
        XCTAssertTrue(note.markdown.contains("???!!"))
        XCTAssertTrue(note.markdown.contains("content survives"))
    }

    func testKebabSlugNormalization() {
        XCTAssertEqual(QuickCapture.kebabSlug(from: "My Great Idea"), "my-great-idea")
        XCTAssertEqual(QuickCapture.kebabSlug(from: "Auth: flow — (notes)!"), "auth-flow-notes")
        XCTAssertEqual(QuickCapture.kebabSlug(from: "  spaced  out  "), "spaced-out")
        XCTAssertEqual(QuickCapture.kebabSlug(from: "feat/auth-capture"), "feat-auth-capture")
    }

    func testCRLFLineEndingsAreHandled() throws {
        let note = try XCTUnwrap(
            QuickCapture.note(from: "Windows Title\r\nbody line", now: now)
        )

        XCTAssertEqual(note.title, "Windows Title")
        XCTAssertEqual(note.slug, "windows-title")
        XCTAssertTrue(note.markdown.contains("body line"))
        XCTAssertFalse(note.markdown.contains("\r"))
    }
}
