import Foundation
import Observation
import BrainbagCore

/// Root state: decides between the onboarding gate and the content stack,
/// owns the persisted configuration, and builds clients from it.
///
/// The gate resolves synchronously from the Keychain at init, so no empty
/// data screen can flash before the credential check finishes.
@MainActor
@Observable
final class AppModel {
    enum Gate: Equatable {
        case onboarding
        case ready
    }

    private(set) var gate: Gate
    private(set) var configuration: AppConfiguration?

    /// Bumped whenever configuration changes, so the content root recreates
    /// its view models with a client built from the new configuration.
    private(set) var contentVersion = 0

    /// The single root navigation path.
    var path: [Route] = []

    private let keychain: any KeychainStore

    init(keychain: any KeychainStore) {
        self.keychain = keychain
        let stored = keychain.load()
        configuration = stored
        gate = stored?.isConfigured == true ? .ready : .onboarding
    }

    /// A client speaking to the current configuration.
    func makeClient() -> any BasicMemoryClient {
        URLSessionBasicMemoryClient(configuration: configuration ?? AppConfiguration())
    }

    /// Persists a configuration that a probe (onboarding or Settings) already
    /// validated, then moves the gate accordingly.
    func saveConfiguration(_ configuration: AppConfiguration) throws {
        try keychain.save(configuration)
        self.configuration = configuration
        gate = configuration.isConfigured ? .ready : .onboarding
        contentVersion += 1
        path = []
    }

    /// Removes the stored credential and endpoint; the gate reopens onboarding.
    /// The credential was never wiped by a failed request — only by this call.
    func signedOut() throws {
        try keychain.clear()
        configuration = nil
        gate = .onboarding
        contentVersion += 1
        path = []
    }
}
