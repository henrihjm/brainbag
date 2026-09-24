import Foundation

/// One JSONDecoder for every response in the package, with the timestamp
/// strategy the API demands: ISO-8601 instants that appear both with and
/// without fractional seconds.
enum APIDecoding {
    static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom(decodeDate)
        return decoder
    }

    static func decodeDate(_ decoder: Decoder) throws -> Date {
        let container = try decoder.singleValueContainer()
        let raw = try container.decode(String.self)
        guard let date = parseTimestamp(raw) else {
            throw DecodingError.typeMismatch(
                Date.self,
                DecodingError.Context(
                    codingPath: decoder.codingPath,
                    debugDescription: "Unrecognized timestamp format: \(raw)"
                )
            )
        }
        return date
    }

    /// Tries fractional-seconds ISO-8601 first, then the bare form; returns
    /// nil when neither matches so the caller can raise a decoding error.
    static func parseTimestamp(_ raw: String) -> Date? {
        if let date = fractionalSecondsFormatter.date(from: raw) { return date }
        if let date = secondsFormatter.date(from: raw) { return date }
        return nil
    }

    private static let fractionalSecondsFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    private static let secondsFormatter = ISO8601DateFormatter()
}
