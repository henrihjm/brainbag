import Foundation

/// One node from the project directory listing — a folder or a note file.
///
/// `kind` stays a raw string because the API's literal set (`directory`,
/// `file`) has no client behavior beyond `isFile`.
public struct DirectoryNode: Equatable, Sendable, Decodable {
    public let name: String
    public let filePath: String?
    public let kind: String
    public let children: [DirectoryNode]
    public let title: String?
    public let permalink: String?
    public let externalID: String?
    public let noteType: String?
    public let updatedAt: Date?

    public var isFile: Bool { kind == "file" }

    private enum CodingKeys: String, CodingKey {
        case name
        case filePath = "file_path"
        case kind = "type"
        case children
        case title
        case permalink
        case externalID = "external_id"
        case noteType = "note_type"
        case updatedAt = "updated_at"
    }
}

/// A note-file row for the list screen: enough to display, sort, and open.
public struct NoteSummary: Identifiable, Equatable, Hashable, Sendable {
    public let externalID: String
    public let name: String
    public let title: String
    public let filePath: String?
    public let permalink: String?
    public let noteType: String?
    public let updatedAt: Date?

    public var id: String { externalID }

    /// Memberwise initializer for tests and previews; the directory listing
    /// is the production path.
    public init(
        externalID: String,
        name: String,
        title: String,
        filePath: String? = nil,
        permalink: String? = nil,
        noteType: String? = nil,
        updatedAt: Date? = nil
    ) {
        self.externalID = externalID
        self.name = name
        self.title = title
        self.filePath = filePath
        self.permalink = permalink
        self.noteType = noteType
        self.updatedAt = updatedAt
    }
}

/// One page of a project's notes, as the list screen sees it.
public struct NotePage: Equatable, Sendable {
    public let notes: [NoteSummary]
    public let page: Int
    public let pageSize: Int
    public let total: Int
    public let hasMore: Bool

    /// Memberwise initializer for tests and previews; the directory listing
    /// mapping is the production path.
    public init(
        notes: [NoteSummary],
        page: Int,
        pageSize: Int,
        total: Int,
        hasMore: Bool
    ) {
        self.notes = notes
        self.page = page
        self.pageSize = pageSize
        self.total = total
        self.hasMore = hasMore
    }
}

extension NotePage {
    /// Maps one directory-listing page down to note files: directories ride
    /// along in `total`, and nodes arrive nested or flat depending on the
    /// route, so the walk handles both shapes.
    init(nodes: [DirectoryNode], page: Int, pageSize: Int, total: Int, hasMore: Bool) {
        self.notes = nodes.noteFileNodes.compactMap(Self.noteSummary(from:))
        self.page = page
        self.pageSize = pageSize
        self.total = total
        self.hasMore = hasMore
    }

    private static func noteSummary(from node: DirectoryNode) -> NoteSummary? {
        guard let externalID = node.externalID else { return nil }
        return NoteSummary(
            externalID: externalID,
            name: node.name,
            title: node.title ?? node.name,
            filePath: node.filePath,
            permalink: node.permalink,
            noteType: node.noteType,
            updatedAt: node.updatedAt
        )
    }
}

public extension Sequence where Element == DirectoryNode {
    /// Depth-first walk collecting the note-file nodes of a listing.
    var noteFileNodes: [DirectoryNode] {
        var files: [DirectoryNode] = []
        for node in self {
            if node.isFile { files.append(node) }
            files.append(contentsOf: node.children.noteFileNodes)
        }
        return files
    }
}

/// Wire envelope of `GET /api/v2/projects/{id}/directory/list`.
struct DirectoryListPayload: Decodable, Sendable {
    let nodes: [DirectoryNode]
    let page: Int
    let pageSize: Int
    let total: Int
    let hasMore: Bool

    private enum CodingKeys: String, CodingKey {
        case nodes
        case page
        case pageSize = "page_size"
        case total
        case hasMore = "has_more"
    }
}
