import Foundation
import XCTest

@testable import BrainbagCore

/// Codable decoding of the captured-shape fixtures — the check that the
/// models match the real API payloads.
final class FixtureDecodingTests: XCTestCase {
    func testProjectListFixtureDecodes() throws {
        let projects = try Fixtures.decode(ProjectListPayload.self, "projects")

        XCTAssertEqual(projects.projects.count, 2)
        XCTAssertEqual(projects.defaultProject, "main")

        let main = projects.projects[0]
        XCTAssertEqual(main.externalID, "11111111-1111-4111-8111-111111111111")
        XCTAssertEqual(main.name, "main")
        XCTAssertTrue(main.isDefault)
        XCTAssertNil(main.displayName)
        XCTAssertFalse(main.isPrivate)

        let work = projects.projects[1]
        XCTAssertEqual(work.displayName, "Work")
        XCTAssertTrue(work.isPrivate)
    }

    func testNoteFixtureDecodesBothTimestampStylesObservationsAndRelations() throws {
        let note = try Fixtures.decode(Note.self, "note")

        XCTAssertEqual(note.externalID, "e5a1c9d2-7b3f-4a21-9c44-0f2e6d8b9a10")
        XCTAssertEqual(note.title, "API v2 verification")
        XCTAssertEqual(note.permalink, "notes/api-v2-verification")
        XCTAssertEqual(
            note.filePath,
            "notes/API v2 verification.md"
        )
        XCTAssertTrue(note.content?.contains("POST endpoint") == true)

        // created_at carries fractional seconds; updated_at does not.
        XCTAssertNotNil(note.createdAt)
        XCTAssertNotNil(note.updatedAt)
        XCTAssertGreaterThan(note.updatedAt, note.createdAt)

        XCTAssertEqual(note.observations.count, 1)
        XCTAssertEqual(note.observations.first?.category, "fact")
        XCTAssertEqual(note.relations.count, 1)
        XCTAssertEqual(note.relations.first?.toID, "specs/basic-memory")
        XCTAssertEqual(note.relations.first?.relationType, "relates_to")
    }

    func testDirectoryListFixtureMapsNoteFilesOnly() throws {
        let payload = try Fixtures.decode(DirectoryListPayload.self, "directory-list")
        let page = NotePage(
            nodes: payload.nodes,
            page: payload.page,
            pageSize: payload.pageSize,
            total: payload.total,
            hasMore: payload.hasMore
        )

        XCTAssertEqual(page.total, 3)
        XCTAssertFalse(page.hasMore)
        XCTAssertEqual(page.notes.count, 2, "Directory nodes are excluded; nested and flat files map")

        let nested = page.notes[0]
        XCTAssertEqual(nested.externalID, "e5a1c9d2-7b3f-4a21-9c44-0f2e6d8b9a10")
        XCTAssertEqual(nested.title, "API v2 verification")

        // A file node without a title falls back to its file name.
        let flat = page.notes[1]
        XCTAssertEqual(flat.externalID, "33333333-3333-4333-8333-333333333333")
        XCTAssertEqual(flat.title, "Inbox.md")
        XCTAssertNil(flat.permalink)
        XCTAssertNotNil(flat.updatedAt)
    }

    func testSearchFixtureDecodesEntityAndObservationHits() throws {
        let payload = try Fixtures.decode(SearchResponsePayload.self, "search")
        let page = SearchPage(payload: payload)

        XCTAssertEqual(page.total, 2)
        XCTAssertTrue(page.totalIsExact)
        XCTAssertFalse(page.hasMore)
        XCTAssertEqual(page.hits.count, 2)

        let entityHit = page.hits[0]
        XCTAssertEqual(entityHit.kind, "entity")
        XCTAssertEqual(
            entityHit.externalID,
            "e5a1c9d2-7b3f-4a21-9c44-0f2e6d8b9a10"
        )
        XCTAssertEqual(entityHit.id, "e5a1c9d2-7b3f-4a21-9c44-0f2e6d8b9a10")
        XCTAssertNotNil(entityHit.updatedAt)

        // Observation hits have no external id; the file path is their identity.
        let observationHit = page.hits[1]
        XCTAssertEqual(observationHit.kind, "observation")
        XCTAssertNil(observationHit.externalID)
        XCTAssertEqual(observationHit.id, "Coffee Notes/Coffee Brewing Methods.md")
        XCTAssertNil(observationHit.updatedAt)
    }

    func testTimestampParsing() throws {
        let fractional = try XCTUnwrap(
            APIDecoding.parseTimestamp("2026-09-20T10:15:30.123456Z")
        )
        let bare = try XCTUnwrap(
            APIDecoding.parseTimestamp("2026-09-24T08:00:00Z")
        )
        XCTAssertGreaterThan(bare, fractional)
        XCTAssertNil(APIDecoding.parseTimestamp("yesterday, probably"))
    }
}
