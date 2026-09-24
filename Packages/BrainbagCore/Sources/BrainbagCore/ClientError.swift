import Foundation

/// Typed failures from the Basic Memory API, mapped for the screens:
/// `unauthorized` drives the re-key flow, `isRetryable` drives offline
/// banners and retry buttons, everything else is a screen-level message.
public enum ClientError: Error, Equatable, Sendable {
    /// 401/403 — the credential is missing, invalid, or revoked.
    case unauthorized
    /// 404 — the entity or project no longer exists.
    case notFound
    /// Other 4xx — the request itself is wrong (validation, malformed id).
    case invalidRequest(status: Int, detail: String?)
    /// 5xx — the server failed; safe to retry with backoff.
    case serverError(status: Int, detail: String?)
    /// Transport failure — offline, timeout, DNS, TLS. Safe to retry.
    case network
    /// A 2xx answer whose payload does not match the verified API shapes.
    case decoding(String)
    /// The configured base URL or a route argument does not form a valid URL.
    case invalidEndpoint(String)

    /// 5xx and transport failures are retryable; everything else needs user action.
    public var isRetryable: Bool {
        switch self {
        case .serverError, .network: return true
        case .unauthorized, .notFound, .invalidRequest, .decoding, .invalidEndpoint: return false
        }
    }

    /// `true` when the failure means the credential must be re-entered.
    public var requiresReauthentication: Bool {
        if case .unauthorized = self { return true }
        return false
    }
}
