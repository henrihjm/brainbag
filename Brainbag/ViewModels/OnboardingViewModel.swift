import Foundation
import Observation
import BrainbagCore

/// State for the onboarding gate: collect a `bmc_` key (and optionally a
/// self-hosted endpoint), probe it with the projects call, and persist only
/// on success — a rejected or unreachable credential never reaches the
/// Keychain, and the gate never flashes content screens.
@MainActor
@Observable
final class OnboardingViewModel {
    enum Phase: Equatable {
        case idle
        case connecting
        case connected
        case failed(String)
    }

    var apiKey = ""
    var usesCustomServer = false
    var serverURLText = ""

    private(set) var phase: Phase = .idle
    private(set) var connectedConfiguration: AppConfiguration?

    private let appModel: AppModel
    private let clientFactory: (AppConfiguration) -> any BasicMemoryClient

    init(
        appModel: AppModel,
        clientFactory: @escaping (AppConfiguration) -> any BasicMemoryClient = {
            URLSessionBasicMemoryClient(configuration: $0)
        }
    ) {
        self.appModel = appModel
        self.clientFactory = clientFactory
    }

    var canSubmit: Bool {
        !trimmedKey.isEmpty && (!usesCustomServer || !trimmedServerURL.isEmpty)
    }

    /// Probes the endpoint with `GET /api/v2/projects`; the credential is
    /// persisted only after the server accepts it.
    func connect() async {
        guard canSubmit, phase != .connecting else { return }

        let configuration: AppConfiguration
        if usesCustomServer {
            guard let url = EndpointInput.parse(serverURLText) else {
                phase = .failed("That server address is not a valid URL.")
                return
            }
            configuration = AppConfiguration(baseURL: url, credential: trimmedKey)
        } else {
            configuration = AppConfiguration(
                baseURL: AppConfiguration.cloudBaseURL,
                credential: trimmedKey
            )
        }

        phase = .connecting
        let client = clientFactory(configuration)
        do {
            _ = try await client.projects()
            try appModel.saveConfiguration(configuration)
            connectedConfiguration = configuration
            phase = .connected
        } catch is CancellationError {
            phase = .idle
        } catch let error as ClientError {
            // Nothing was persisted: the gate stays on onboarding.
            phase = .failed(ClientMessage.describe(error))
        } catch {
            phase = .failed("Unexpected error: \(error.localizedDescription)")
        }
    }

    private var trimmedKey: String { apiKey.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var trimmedServerURL: String { serverURLText.trimmingCharacters(in: .whitespacesAndNewlines) }
}
