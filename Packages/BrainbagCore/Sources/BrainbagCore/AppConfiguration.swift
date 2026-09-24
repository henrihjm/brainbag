import Foundation

/// How the app reaches a Basic Memory store.
///
/// Decision 2 of the v1 spec: Basic Memory Cloud is the default backend and the
/// endpoint is configuration, not code — a self-hosted server behind the user's
/// own tunnel uses the same client with a different `baseURL`.
public struct AppConfiguration: Codable, Equatable, Sendable {
    /// The single definition of the cloud endpoint. Self-hosted users override
    /// `baseURL` in Settings; this literal must not appear anywhere else in the
    /// codebase.
    public static let cloudBaseURL = URL(string: "https://cloud.basicmemory.com")!

    /// `bmc_…` key for the cloud; optional for a self-hosted endpoint that
    /// brings its own auth.
    public var credential: String?

    public var baseURL: URL

    public init(baseURL: URL = AppConfiguration.cloudBaseURL, credential: String? = nil) {
        self.baseURL = baseURL
        self.credential = credential
    }

    /// `true` when a credential is present, so the onboarding gate can resolve.
    public var isConfigured: Bool { credential != nil }
}

// DELIBERATE BREAK for CI-gate verification — reverted in the next commit.
let intentionalBreak = undefinedSymbol
