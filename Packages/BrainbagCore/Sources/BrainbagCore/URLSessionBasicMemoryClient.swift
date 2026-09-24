import Foundation

/// URLSession-backed `BasicMemoryClient`.
///
/// Transport is one injected `URLSession`; URLs are built from the configured
/// base URL plus the verified `/api/v2` routes; the `Authorization: Bearer`
/// header is attached only when a credential is set, so a self-hosted server
/// that brings its own auth uses the same code path unchanged.
public struct URLSessionBasicMemoryClient: BasicMemoryClient {
    private let configuration: AppConfiguration
    private let session: URLSession

    /// Fixed v1 page sizes: the directory listing caps at 200 per page and a
    /// modest search page keeps payloads phone-sized.
    private static let directoryPageSize = 200
    private static let searchPageSize = 20

    public init(configuration: AppConfiguration, session: URLSession = .shared) {
        self.configuration = configuration
        self.session = session
    }

    // MARK: - BasicMemoryClient

    public func projects() async throws -> [Project] {
        let url = try Self.url(for: configuration.baseURL, path: "/api/v2/projects/")
        let request = makeRequest(.get, url)
        let payload: ProjectListPayload = try await send(request)
        return payload.projects
    }

    public func notes(in projectID: String, page: Int) async throws -> NotePage {
        let url = try Self.url(
            for: configuration.baseURL,
            path: "/api/v2/projects/\(projectID)/directory/list",
            query: [
                URLQueryItem(name: "depth", value: "10"),
                URLQueryItem(name: "file_name_glob", value: "*.md"),
                URLQueryItem(name: "sort", value: "updated_desc"),
                URLQueryItem(name: "page", value: String(page)),
                URLQueryItem(name: "page_size", value: String(Self.directoryPageSize)),
            ]
        )
        let request = makeRequest(.get, url)
        let payload: DirectoryListPayload = try await send(request)
        return NotePage(
            nodes: payload.nodes,
            page: payload.page,
            pageSize: payload.pageSize,
            total: payload.total,
            hasMore: payload.hasMore
        )
    }

    public func note(id: String, in projectID: String) async throws -> Note {
        let url = try Self.url(
            for: configuration.baseURL,
            path: "/api/v2/projects/\(projectID)/knowledge/entities/\(id)"
        )
        let request = makeRequest(.get, url)
        return try await send(request)
    }

    public func createNote(_ draft: NoteDraft, in projectID: String) async throws -> Note {
        let url = try Self.url(
            for: configuration.baseURL,
            path: "/api/v2/projects/\(projectID)/knowledge/entities"
        )
        let request = makeRequest(.post, url, body: try Self.encodeBody(draft))
        return try await send(request)
    }

    public func updateNote(
        id: String,
        _ draft: NoteDraft,
        in projectID: String
    ) async throws -> Note {
        let url = try Self.url(
            for: configuration.baseURL,
            path: "/api/v2/projects/\(projectID)/knowledge/entities/\(id)"
        )
        let request = makeRequest(.put, url, body: try Self.encodeBody(draft))
        return try await send(request)
    }

    public func deleteNote(id: String, in projectID: String) async throws {
        let url = try Self.url(
            for: configuration.baseURL,
            path: "/api/v2/projects/\(projectID)/knowledge/entities/\(id)"
        )
        let request = makeRequest(.delete, url)
        let _: DeletedEntityPayload = try await send(request)
    }

    public func search(_ text: String, in projectID: String, page: Int) async throws -> SearchPage {
        let url = try Self.url(
            for: configuration.baseURL,
            path: "/api/v2/projects/\(projectID)/search/",
            query: [
                URLQueryItem(name: "page", value: String(page)),
                URLQueryItem(name: "page_size", value: String(Self.searchPageSize)),
            ]
        )
        let request = makeRequest(.post, url, body: try Self.encodeBody(SearchRequestBody(text: text)))
        let payload: SearchResponsePayload = try await send(request)
        return SearchPage(payload: payload)
    }

    // MARK: - URL building

    /// Joins the configured base URL (server root, optionally carrying a
    /// self-hosted subpath) with one verified API path and optional query.
    private static func url(
        for baseURL: URL,
        path: String,
        query: [URLQueryItem] = []
    ) throws -> URL {
        var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false)
        components?.path += path
        if !query.isEmpty {
            components?.queryItems = query
        }
        guard let url = components?.url else {
            throw ClientError.invalidEndpoint("\(baseURL)\(path)")
        }
        return url
    }

    // MARK: - Transport

    /// Wire method names for the v2 surface.
    private enum HTTPMethod: String {
        case get = "GET"
        case post = "POST"
        case put = "PUT"
        case delete = "DELETE"
    }

    private func makeRequest(_ method: HTTPMethod, _ url: URL, body: Data? = nil) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method.rawValue
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let credential = configuration.credential {
            request.setValue("Bearer \(credential)", forHTTPHeaderField: "Authorization")
        }
        if body != nil {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return request
    }

    private func send<T: Decodable>(_ request: URLRequest) async throws -> T {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as CancellationError {
            throw error
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch {
            throw ClientError.network
        }

        guard let http = response as? HTTPURLResponse else {
            throw ClientError.network
        }

        switch http.statusCode {
        case 200...299:
            do {
                return try APIDecoding.decoder().decode(T.self, from: data)
            } catch {
                throw ClientError.decoding(String(describing: error))
            }
        case 401, 403:
            throw ClientError.unauthorized
        case 404:
            throw ClientError.notFound
        case 400...499:
            throw ClientError.invalidRequest(
                status: http.statusCode,
                detail: Self.errorDetail(from: data)
            )
        default:
            throw ClientError.serverError(
                status: http.statusCode,
                detail: Self.errorDetail(from: data)
            )
        }
    }

    private static func encodeBody<T: Encodable>(_ value: T) throws -> Data {
        try JSONEncoder().encode(value)
    }

    private static func errorDetail(from data: Data) -> String? {
        try? JSONDecoder().decode(ErrorPayload.self, from: data).detail
    }
}

/// FastAPI error envelope, `{"detail": "…"}`. Validation errors carry a list
/// detail that this tolerant decode answers with nil — the status code still
/// maps correctly.
private struct ErrorPayload: Decodable {
    let detail: String?
}

/// Wire shape of the delete answer, `DeleteEntitiesResponse`.
private struct DeletedEntityPayload: Decodable {
    let deleted: Bool
}

/// Wire shape of the search POST body — the API's `SearchQuery` narrowed to
/// the one mode v1 uses (full-text).
private struct SearchRequestBody: Encodable {
    let text: String
    let retrievalMode: String

    init(text: String, retrievalMode: String = "fts") {
        self.text = text
        self.retrievalMode = retrievalMode
    }

    private enum CodingKeys: String, CodingKey {
        case text
        case retrievalMode = "retrieval_mode"
    }
}
