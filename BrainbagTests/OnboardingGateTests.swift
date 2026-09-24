import XCTest
@testable import Brainbag
import BrainbagCore

/// The onboarding gate: the credential is probed before it is ever stored,
/// and a rejected probe leaves the Keychain untouched.
@MainActor
final class OnboardingGateTests: XCTestCase {
    func test_noCredential_opensOnboarding() {
        let appModel = AppModel(keychain: InMemoryKeychainStore())
        XCTAssertEqual(appModel.gate, .onboarding)
    }

    func test_storedCredential_opensContent() throws {
        let keychain = InMemoryKeychainStore()
        try keychain.save(AppConfiguration(credential: "bmc_stored"))
        let appModel = AppModel(keychain: keychain)
        XCTAssertEqual(appModel.gate, .ready)
    }

    func test_onboarding_emptyKey_cannotSubmit() {
        let viewModel = OnboardingViewModel(appModel: AppModel(keychain: InMemoryKeychainStore()))
        XCTAssertFalse(viewModel.canSubmit)
    }

    func test_onboarding_validKey_persistsAndOpensContent() async throws {
        let keychain = InMemoryKeychainStore()
        let appModel = AppModel(keychain: keychain)
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .success([Sample.project()])
        let viewModel = OnboardingViewModel(appModel: appModel, clientFactory: { _ in mock })
        viewModel.apiKey = "bmc_valid"

        await viewModel.connect()

        XCTAssertEqual(viewModel.phase, .connected)
        XCTAssertEqual(appModel.gate, .ready)
        let stored = try XCTUnwrap(keychain.load())
        XCTAssertEqual(stored.credential, "bmc_valid")
    }

    func test_onboarding_rejectedKey_showsAuthMessageAndPersistsNothing() async throws {
        let keychain = InMemoryKeychainStore()
        let appModel = AppModel(keychain: keychain)
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .failure(ClientError.unauthorized)
        let viewModel = OnboardingViewModel(appModel: appModel, clientFactory: { _ in mock })
        viewModel.apiKey = "bmc_bad"

        await viewModel.connect()

        guard case .failed(let message) = viewModel.phase else {
            return XCTFail("expected failed phase, got \(viewModel.phase)")
        }
        XCTAssertTrue(message.contains("rejected"), "401 message must name the key: \(message)")
        XCTAssertEqual(appModel.gate, .onboarding, "a rejected key never opens the content stack")
        XCTAssertNil(keychain.load(), "a rejected key is never stored")
    }

    func test_onboarding_invalidCustomURL_failsBeforeProbe() async {
        let appModel = AppModel(keychain: InMemoryKeychainStore())
        let mock = MockBasicMemoryClient()
        let viewModel = OnboardingViewModel(appModel: appModel, clientFactory: { _ in mock })
        viewModel.apiKey = "bmc_valid"
        viewModel.usesCustomServer = true
        viewModel.serverURLText = "not a url"

        await viewModel.connect()

        guard case .failed = viewModel.phase else {
            return XCTFail("expected failed phase, got \(viewModel.phase)")
        }
        XCTAssertEqual(mock.projectsCallCount, 0, "an invalid endpoint is never probed")
    }

    func test_onboarding_customServer_success_persistsCustomBaseURL() async throws {
        let keychain = InMemoryKeychainStore()
        let appModel = AppModel(keychain: keychain)
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .success([Sample.project()])
        let viewModel = OnboardingViewModel(appModel: appModel, clientFactory: { _ in mock })
        viewModel.apiKey = "self-hosted-key"
        viewModel.usesCustomServer = true
        viewModel.serverURLText = "home.example.net:8000"

        await viewModel.connect()

        XCTAssertEqual(viewModel.phase, .connected)
        XCTAssertEqual(appModel.configuration?.baseURL.absoluteString, "https://home.example.net:8000")
    }
}
