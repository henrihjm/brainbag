import Foundation

/// One full-text search hit. Entity hits carry `externalID` and link straight
/// into the Reader; observation and relation hits point at their parent note
/// through `filePath`.
public struct SearchHit: Identifiable, Equatable, Sendable, Decodable {
    public let title: String
    public let kind: String
    public let score: Double
    public let externalID: String?
    public let permalink: String?
    public let filePath: String
    public let content: String?
    public let updatedAt: Date?

    /// Stable within one result set: entity hits are UUID-unique; the file
    /// path is the API's own fallback identity for the parent note.
    public var id: String { externalID ?? filePath }

    private enum CodingKeys: String, CodingKey {
        case title
        case kind = "type"
        case score
        case externalID = "external_id"
        case permalink
        case filePath = "file_path"
        case content
        case updatedAt = "updated_at"
    }
}

/// One page of full-text search results with the pagination the API reports.
public struct SearchPage: Equatable, Sendable {
    public let hits: [SearchHit]
    public let currentPage: Int
    public let pageSize: Int
    public let total: Int
    public let totalIsExact: Bool
    public let hasMore: Bool

    /// Memberwise initializer for tests and previews; the search-response
    /// mapping is the production path.
    public init(
        hits: [SearchHit],
        currentPage: Int,
        pageSize: Int,
        total: Int,
        totalIsExact: Bool,
        hasMore: Bool
    ) {
        self.hits = hits
        self.currentPage = currentPage
        self.pageSize = pageSize
        self.total = total
        self.totalIsExact = totalIsExact
        self.hasMore = hasMore
    }
}

extension SearchPage {
    init(payload: SearchResponsePayload) {
        self.hits = payload.results
        self.currentPage = payload.currentPage
        self.pageSize = payload.pageSize
        self.total = payload.total
        self.totalIsExact = payload.totalIsExact
        self.hasMore = payload.hasMore
    }
}

/// Wire envelope of `SearchResponse` — internal; screens see `SearchPage`.
struct SearchResponsePayload: Decodable, Sendable {
    let results: [SearchHit]
    let currentPage: Int
    let pageSize: Int
    let total: Int
    let totalIsExact: Bool
    let hasMore: Bool

    private enum CodingKeys: String, CodingKey {
        case results
        case currentPage = "current_page"
        case pageSize = "page_size"
        case total
        case totalIsExact = "total_is_exact"
        case hasMore = "has_more"
    }
}
