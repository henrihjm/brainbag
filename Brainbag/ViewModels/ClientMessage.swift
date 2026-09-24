import Foundation
import BrainbagCore

/// One place that turns a client failure into a sentence a user can act on.
/// The 401 wording names the cause (a rejected key) instead of a generic
/// "something went wrong", per the spec's consequential-state table.
enum ClientMessage {
    static func describe(_ error: ClientError) -> String {
        switch error {
        case .unauthorized:
            return "Your API key was rejected. Re-enter it in Settings."
        case .notFound:
            return "That item no longer exists — it may have been deleted on another device."
        case .invalidRequest(_, let detail):
            if let detail { return "The request was rejected: \(detail)" }
            return "The request was rejected."
        case .serverError(_, let detail):
            if let detail { return "The server failed: \(detail)" }
            return "The server failed. Try again shortly."
        case .network:
            return "You appear to be offline. Check your connection and retry."
        case .decoding:
            return "The server answered in an unexpected shape. Update the app if this persists."
        case .invalidEndpoint:
            return "The server address is not a valid URL."
        }
    }
}

/// Normalizes user-entered server addresses: bare hosts get `https://`, and
/// anything unparseable is rejected before a request is made.
enum EndpointInput {
    static func parse(_ text: String) -> URL? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let normalized =
            trimmed.hasPrefix("https://") || trimmed.hasPrefix("http://")
            ? trimmed
            : "https://\(trimmed)"
        guard let url = URL(string: normalized), let host = url.host(), !host.isEmpty else {
            return nil
        }
        return url
    }
}
