import Foundation
import Observation
import BrainbagCore

/// Settings: endpoint configuration (cloud default, custom base URL for
/// self-hosted servers), credential replacement, and sign out. A change is
/// probed before it is persisted, so a bad key or URL never replaces a
/// working configuration.
@MainActor
@Observable
final class SettingsViewModel {
    enum Phase: Equatable {
        case idle
        case validating
        case saved
        case failed(String)
    }

    var usesCustomServer: Bool
    var serverURLText: String
    var apiKeyText = ""

    private(set) var phase: Phase = .idle

    private let initial: AppConfiguration
    private let appModel: AppModel
    private let clientFactory: (AppConfiguration) -> any BasicMemoryClient

    init(
        configuration: AppConfiguration,
        appModel: AppModel,
        clientFactory: @escaping (AppConfiguration) -> any BasicMemoryClient = {
            URLSessionBasicMemoryClient(configuration: $0)
        }
    ) {
        initial = configuration
        self.appModel = appModel
        self.clientFactory = clientFactory
        usesCustomServer = configuration.baseURL != AppConfiguration.cloudBaseURL
        serverURLText =
            configuration.baseURL == AppConfiguration.cloudBaseURL
            ? "" : configuration.baseURL.absoluteString
    }

    var hasStoredCredential: Bool {
        initial.credential != nil
    }

    func save() async {
        guard phase != .validating else { return }
        phase = .validating

        var baseURL = AppConfiguration.cloudBaseURL
        if usesCustomServer {
            guard let url = EndpointInput.parse(serverURLText) else {
                phase = .failed("That server address is not a valid URL.")
                return
            }
            baseURL = url
        }

        // An empty key field means "keep the current credential".
        let newKey = apiKeyText.trimmingCharacters(in: .whitespacesAndNewlines)
        let credential = newKey.isEmpty ? initial.credential : newKey
        guard credential != nil else {
            phase = .failed("Enter an API key first — there is none to save yet.")
            return
        }

        let configuration = AppConfiguration(baseURL: baseURL, credential: credential)
        let client = clientFactory(configuration)
        do {
            _ = try await client.projects()
            try appModel.saveConfiguration(configuration)
            phase = .saved
        } catch is CancellationError {
            phase = .idle
        } catch let error as ClientError {
            // The old configuration is still stored and still in use.
            phase = .failed(ClientMessage.describe(error))
        } catch {
            phase = .failed("Unexpected error: \(error.localizedDescription)")
        }
    }

    func signOut() {
        do {
            try appModel.signedOut()
        } catch {
            phase = .failed("Sign-out failed: the credential could not be removed from the Keychain.")
        }
    }
}
