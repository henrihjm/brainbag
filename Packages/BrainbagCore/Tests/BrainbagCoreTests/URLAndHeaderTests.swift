import Foundation
import XCTest

@testable import BrainbagCore

/// URL construction and header behavior for every verified route, against
/// both the cloud configuration and a self-hosted base URL.
final class URLAndHeaderTests: XCTestCase {
    private let projectID = "project-uuid"

    override func setUp() {
        super.setUp()
        StubURLProtocol.reset()
    }

    // MARK: - Cloud base URL

    func testProjectsRequestHitsV2ProjectsWithTrailingSlashAndBearerHeader() async throws {
        StubURLProtocol.reset(stubs: [.init(statusCode: 200, "projects")])

        _ = try await ClientFactory.cloudClient().projects()

        let request = try XCTUnwrap(StubURLProtocol.lastRequest)
        XCTAssertEqual(
            request.url?.absoluteString,
            "https://cloud.basicmemory.com/api/v2/projects/"
        )
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertEqual(
            request.value(forHTTPHeaderField: "Authorization"),
            "Bearer stub-credential-for-tests"
        )
        XCTAssertEqual(request.value(forHTTPHeaderField: "Accept"), "application/json")
    }

    func testOmitsAuthorizationHeaderWhenNoCredential() async throws {
        StubURLProtocol.reset(stubs: [.init(statusCode: 200, "projects")])

        _ = try await ClientFactory.selfHostedClient().projects()

        let request = try XCTUnwrap(StubURLProtocol.lastRequest)
        XCTAssertEqual(
            request.url?.absoluteString,
            "https://memory.local.example:8000/api/v2/projects/"
        )
        Assert.noAuthorizationHeader(request)
    }

    func testNoteRequestUsesProjectScopedKnowledgeEntityRoute() async throws {
        StubURLProtocol.reset(stubs: [.init(statusCode: 202, "note")])

        _ = try await ClientFactory.cloudClient().note(
            id: "e5a1c9d2-7b3f-4a21-9c44-0f2e6d8b9a10",
            in: projectID
        )

        let request = try XCTUnwrap(StubURLProtocol.lastRequest)
        XCTAssertEqual(
            request.url?.absoluteString,
            "https://cloud.basicmemory.com/api/v2/projects/\(projectID)/knowledge/entities/e5a1c9d2-7b3f-4a21-9c44-0f2e6d8b9a10"
        )
    }

    func testNotesListRequestUsesDirectoryListRouteWithUpdatedDescSort() async throws {
        StubURLProtocol.reset(stubs: [.init(statusCode: 200, "directory-list")])

        _ = try await ClientFactory.cloudClient().notes(in: projectID, page: 1)

        let request = try XCTUnwrap(StubURLProtocol.lastRequest)
        let url = try XCTUnwrap(request.url)
        let components = try XCTUnwrap(
            URLComponents(url: url, resolvingAgainstBaseURL: false)
        )
        XCTAssertEqual(components.path, "/api/v2/projects/\(projectID)/directory/list")
        XCTAssertEqual(components.queryItems?.count, 5)
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "sort" })?.value, "updated_desc")
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "depth" })?.value, "10")
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "file_name_glob" })?.value, "*.md")
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "page" })?.value, "1")
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "page_size" })?.value, "200")
    }

    func testSearchPostsQueryBodyWithFTSModeAndPagination() async throws {
        StubURLProtocol.reset(stubs: [.init(statusCode: 200, "search")])

        _ = try await ClientFactory.cloudClient().search("coffee", in: projectID, page: 2)

        let request = try XCTUnwrap(StubURLProtocol.lastRequest)
        let url = try XCTUnwrap(request.url)
        let components = try XCTUnwrap(
            URLComponents(url: url, resolvingAgainstBaseURL: false)
        )
        XCTAssertEqual(components.path, "/api/v2/projects/\(projectID)/search/")
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "page" })?.value, "2")
        XCTAssertEqual(components.queryItems?.first(where: { $0.name == "page_size" })?.value, "20")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")

        let body = try XCTUnwrap(request.httpBody)
        let decoded = try XCTUnwrap(JSONSerialization.jsonObject(with: body) as? [String: String])
        XCTAssertEqual(decoded["text"], "coffee")
        XCTAssertEqual(decoded["retrieval_mode"], "fts")
    }

    func testCreateNotePostsDraftToKnowledgeEntities() async throws {
        StubURLProtocol.reset(stubs: [.init(statusCode: 202, "note")])

        let draft = NoteDraft(title: "New note", content: "# New note", directory: "notes")
        _ = try await ClientFactory.cloudClient().createNote(draft, in: projectID)

        let request = try XCTUnwrap(StubURLProtocol.lastRequest)
        XCTAssertEqual(
            request.url?.absoluteString,
            "https://cloud.basicmemory.com/api/v2/projects/\(projectID)/knowledge/entities"
        )
        XCTAssertEqual(request.httpMethod, "POST")

        let body = try XCTUnwrap(request.httpBody)
        let decoded = try XCTUnwrap(JSONSerialization.jsonObject(with: body) as? [String: String])
        XCTAssertEqual(decoded["title"], "New note")
        XCTAssertEqual(decoded["content"], "# New note")
        XCTAssertEqual(decoded["directory"], "notes")
        XCTAssertEqual(decoded["note_type"], "note")
        XCTAssertEqual(decoded["content_type"], "text/markdown")
    }

    func testUpdateNotePutsDraftToEntityRoute() async throws {
        StubURLProtocol.reset(stubs: [.init(statusCode: 202, "note")])

        let draft = NoteDraft(title: "Renamed", content: "# Renamed")
        _ = try await ClientFactory.cloudClient().updateNote(id: "note-uuid", draft, in: projectID)

        let request = try XCTUnwrap(StubURLProtocol.lastRequest)
        XCTAssertEqual(
            request.url?.absoluteString,
            "https://cloud.basicmemory.com/api/v2/projects/\(projectID)/knowledge/entities/note-uuid"
        )
        XCTAssertEqual(request.httpMethod, "PUT")
    }

    func testDeleteNoteSendsDeleteToEntityRoute() async throws {
        StubURLProtocol.reset(stubs: [.init(statusCode: 202, data: Data(#"{"deleted": true}"#.utf8))])

        try await ClientFactory.cloudClient().deleteNote(id: "note-uuid", in: projectID)

        let request = try XCTUnwrap(StubURLProtocol.lastRequest)
        XCTAssertEqual(
            request.url?.absoluteString,
            "https://cloud.basicmemory.com/api/v2/projects/\(projectID)/knowledge/entities/note-uuid"
        )
        XCTAssertEqual(request.httpMethod, "DELETE")
    }
}
