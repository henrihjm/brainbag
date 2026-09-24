import Foundation

/// The API v2 surface the screens use.
///
/// Route verification notes (basicmachines-co/basic-memory source, this
/// release's pinned shapes): every note route is project-scoped under
/// `/api/v2/projects/{projectID}/…`, entity identifiers are external UUID
/// strings, and search is a POST — hence the `projectID` parameter that the
/// v1 spec's pre-verification contract did not carry.
public protocol BasicMemoryClient: Sendable {
    /// `GET /api/v2/projects/` — also the onboarding credential probe.
    func projects() async throws -> [Project]

    /// One page of a project's notes, newest first (server `updated_desc` sort).
    func notes(in projectID: String, page: Int) async throws -> NotePage

    /// Full note content for the Reader.
    func note(id: String, in projectID: String) async throws -> Note

    /// Creates a note; the server answers 202 with the stored entity.
    func createNote(_ draft: NoteDraft, in projectID: String) async throws -> Note

    /// Replaces a note's content; also answers 202.
    func updateNote(id: String, _ draft: NoteDraft, in projectID: String) async throws -> Note

    /// Deletes a note; idempotent server-side (a repeated delete still answers 202).
    func deleteNote(id: String, in projectID: String) async throws

    /// Full-text search within one project, one page at a time.
    func search(_ text: String, in projectID: String, page: Int) async throws -> SearchPage
}
