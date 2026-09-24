import XCTest
@testable import Brainbag
import BrainbagCore

/// Scriptable `BasicMemoryClient` mock for view-model tests: records the
/// calls the screens make and answers with configured results. No URLProtocol
/// is involved — drafts are captured as values before any encoding, so the
/// PR #13 body-stream lesson does not apply at this layer.
final class MockBasicMemoryClient: BasicMemoryClient, @unchecked Sendable {
    // Recorded calls.
    private(set) var projectsCallCount = 0
    private(set) var notesCallCount = 0
    private(set) var createdDrafts: [NoteDraft] = []
    private(set) var updates: [(id: String, draft: NoteDraft)] = []
    private(set) var deletedIDs: [String] = []

    // Scriptable outcomes.
    var projectsOutcome: Result<[Project], Error> = .success([])
    var notesOutcome: Result<NotePage, Error> = .success(
        NotePage(notes: [], page: 1, pageSize: 50, total: 0, hasMore: false)
    )
    var noteOutcome: Result<Note, Error> =
        .success(Sample.note(id: "note-1", title: "Untitled", content: ""))
    var createOutcome: Result<Note, Error> =
        .success(Sample.note(id: "created-1", title: "Untitled", content: ""))
    var updateOutcome: Result<Note, Error> =
        .success(Sample.note(id: "updated-1", title: "Untitled", content: ""))
    var deleteOutcome: Result<Void, Error> = .success(())

    func projects() async throws -> [Project] {
        projectsCallCount += 1
        return try projectsOutcome.get()
    }

    func notes(in projectID: String, page: Int) async throws -> NotePage {
        notesCallCount += 1
        return try notesOutcome.get()
    }

    func note(id: String, in projectID: String) async throws -> Note {
        try noteOutcome.get()
    }

    func createNote(_ draft: NoteDraft, in projectID: String) async throws -> Note {
        createdDrafts.append(draft)
        return try createOutcome.get()
    }

    func updateNote(id: String, _ draft: NoteDraft, in projectID: String) async throws -> Note {
        updates.append((id, draft))
        return try updateOutcome.get()
    }

    func deleteNote(id: String, in projectID: String) async throws {
        deletedIDs.append(id)
        try deleteOutcome.get()
    }

    func search(_ text: String, in projectID: String, page: Int) async throws -> SearchPage {
        SearchPage(hits: [], currentPage: 1, pageSize: 20, total: 0, totalIsExact: true, hasMore: false)
    }
}

/// Canned domain values shared by the app-layer test files.
enum Sample {
    static func project(name: String = "knowledge") -> Project {
        Project(
            externalID: "proj-\(name)",
            name: name,
            path: "~/basic-memory/\(name)",
            displayName: name
        )
    }

    static func noteSummary(id: String, title: String, updatedAt: Date? = nil) -> NoteSummary {
        NoteSummary(
            externalID: id,
            name: title.lowercased().replacingOccurrences(of: " ", with: "-"),
            title: title,
            updatedAt: updatedAt
        )
    }

    static func note(id: String, title: String, content: String) -> Note {
        Note(
            externalID: id,
            title: title,
            content: content,
            createdAt: Date(timeIntervalSince1970: 0),
            updatedAt: Date(timeIntervalSince1970: 1)
        )
    }
}
