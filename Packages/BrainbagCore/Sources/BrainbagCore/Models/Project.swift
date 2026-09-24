import Foundation

/// A Basic Memory knowledge project — one Markdown tree with its own graph.
///
/// `externalID` is the stable UUID that every project-scoped API v2 route is
/// addressed by; the numeric `id` on the wire is internal to the server and
/// deliberately not modeled here.
public struct Project: Identifiable, Equatable, Hashable, Sendable, Decodable {
    public let externalID: String
    public let name: String
    public let path: String
    public let displayName: String?
    public let isPrivate: Bool
    public let isDefault: Bool

    public var id: String { externalID }

    /// Memberwise initializer for tests and previews; decoding is the
    /// production path.
    public init(
        externalID: String,
        name: String,
        path: String,
        displayName: String? = nil,
        isPrivate: Bool = false,
        isDefault: Bool = false
    ) {
        self.externalID = externalID
        self.name = name
        self.path = path
        self.displayName = displayName
        self.isPrivate = isPrivate
        self.isDefault = isDefault
    }

    private enum CodingKeys: String, CodingKey {
        case externalID = "external_id"
        case name
        case path
        case displayName = "display_name"
        case isPrivate = "is_private"
        case isDefault = "is_default"
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        externalID = try container.decode(String.self, forKey: .externalID)
        name = try container.decode(String.self, forKey: .name)
        path = try container.decode(String.self, forKey: .path)
        displayName = try container.decodeIfPresent(String.self, forKey: .displayName)
        isPrivate = try container.decodeIfPresent(Bool.self, forKey: .isPrivate) ?? false
        isDefault = try container.decodeIfPresent(Bool.self, forKey: .isDefault) ?? false
    }
}

/// Wire envelope of `GET /api/v2/projects/` (`ProjectList` in the API schemas).
struct ProjectListPayload: Decodable, Sendable {
    let projects: [Project]
    let defaultProject: String?

    private enum CodingKeys: String, CodingKey {
        case projects
        case defaultProject = "default_project"
    }
}
