import Foundation

/// A full note — the API's `EntityResponseV2`, the currency of the Reader and
/// Editor screens. The external UUID is the primary identifier in API v2.
public struct Note: Identifiable, Equatable, Hashable, Sendable, Decodable {
    public let externalID: String
    public let title: String
    public let noteType: String
    public let permalink: String?
    public let filePath: String
    public let content: String?
    public let observations: [NoteObservation]
    public let relations: [NoteRelation]
    public let createdAt: Date
    public let updatedAt: Date

    public var id: String { externalID }

    /// Memberwise initializer for tests and previews; decoding is the
    /// production path.
    public init(
        externalID: String,
        title: String,
        noteType: String = "note",
        permalink: String? = nil,
        filePath: String = "",
        content: String? = nil,
        observations: [NoteObservation] = [],
        relations: [NoteRelation] = [],
        createdAt: Date,
        updatedAt: Date
    ) {
        self.externalID = externalID
        self.title = title
        self.noteType = noteType
        self.permalink = permalink
        self.filePath = filePath
        self.content = content
        self.observations = observations
        self.relations = relations
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    private enum CodingKeys: String, CodingKey {
        case externalID = "external_id"
        case title
        case noteType = "note_type"
        case permalink
        case filePath = "file_path"
        case content
        case observations
        case relations
        case createdAt = "created_at"
        case updatedAt = "updated_at"
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        externalID = try container.decode(String.self, forKey: .externalID)
        title = try container.decode(String.self, forKey: .title)
        noteType = try container.decode(String.self, forKey: .noteType)
        permalink = try container.decodeIfPresent(String.self, forKey: .permalink)
        filePath = try container.decode(String.self, forKey: .filePath)
        content = try container.decodeIfPresent(String.self, forKey: .content)
        // Collections default to empty: the API's exclude_none serialization
        // can drop them for bare notes.
        observations = try container.decodeIfPresent([NoteObservation].self, forKey: .observations) ?? []
        relations = try container.decodeIfPresent([NoteRelation].self, forKey: .relations) ?? []
        createdAt = try container.decode(Date.self, forKey: .createdAt)
        updatedAt = try container.decode(Date.self, forKey: .updatedAt)
    }
}

/// One `[category] content` line recorded on a note.
public struct NoteObservation: Equatable, Hashable, Sendable, Decodable {
    public let category: String?
    public let content: String
    public let context: String?
    public let permalink: String?
}

/// One directed `- relation_type [[Target]]` link from a note.
public struct NoteRelation: Equatable, Hashable, Sendable, Decodable {
    public let permalink: String?
    public let fromID: String?
    public let toID: String?
    public let toName: String?
    public let relationType: String?
    public let context: String?

    public init(
        permalink: String? = nil,
        fromID: String? = nil,
        toID: String? = nil,
        toName: String? = nil,
        relationType: String? = nil,
        context: String? = nil
    ) {
        self.permalink = permalink
        self.fromID = fromID
        self.toID = toID
        self.toName = toName
        self.relationType = relationType
        self.context = context
    }

    private enum CodingKeys: String, CodingKey {
        case permalink
        case fromID = "from_id"
        case toID = "to_id"
        case toName = "to_name"
        case relationType = "relation_type"
        case context
    }
}

/// The create/update request body — the API's `Entity` schema. Every field
/// beyond title and content defaults here so a phone-captured note only has
/// to carry the Markdown and a heading.
public struct NoteDraft: Codable, Equatable, Sendable {
    public var title: String
    public var content: String?
    public var directory: String
    public var noteType: String
    public var contentType: String

    public init(
        title: String,
        content: String? = nil,
        directory: String = "",
        noteType: String = "note",
        contentType: String = "text/markdown"
    ) {
        self.title = title
        self.content = content
        self.directory = directory
        self.noteType = noteType
        self.contentType = contentType
    }

    private enum CodingKeys: String, CodingKey {
        case title
        case content
        case directory
        case noteType = "note_type"
        case contentType = "content_type"
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(title, forKey: .title)
        try container.encodeIfPresent(content, forKey: .content)
        try container.encode(directory, forKey: .directory)
        try container.encode(noteType, forKey: .noteType)
        try container.encode(contentType, forKey: .contentType)
    }
}
