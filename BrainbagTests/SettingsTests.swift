import XCTest
@testable import Brainbag
import BrainbagCore

/// Settings states: a validated change replaces the stored configuration,
/// a rejected change keeps the old one, and sign-out is the only path that
/// clears the credential.
@MainActor
final class SettingsTests: XCTestCase {
    private var keychain: InMemoryKeychainStore!

    override func setUp() async throws {
        keychain = InMemoryKeychainStore()
    }

    private func makeAppModel(stored: AppConfiguration?) throws -> AppModel {
        if let stored {
            try keychain.save(stored)
        }
        return AppModel(keychain: keychain)
    }

    func test_settings_newKey_validatedThenPersisted() async throws {
        let appModel = try makeAppModel(stored: AppConfiguration(credential: "bmc_old"))
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .success([Sample.project()])
        let viewModel = SettingsViewModel(
            configuration: AppConfiguration(credential: "bmc_old"),
            appModel: appModel,
            clientFactory: { _ in mock }
        )
        viewModel.apiKeyText = "bmc_new"

        await viewModel.save()

        XCTAssertEqual(viewModel.phase, .saved)
        XCTAssertEqual(appModel.configuration?.credential, "bmc_new")
        XCTAssertEqual(try keychain.load()?.credential, "bmc_new")
        XCTAssertEqual(appModel.gate, .ready)
    }

    func test_settings_rejectedKey_keepsPreviousConfiguration() async throws {
        let appModel = try makeAppModel(stored: AppConfiguration(credential: "bmc_old"))
        let mock = MockBasicMemoryClient()
        mock.projectsOutcome = .failure(ClientError.unauthorized)
        let viewModel = SettingsViewModel(
            configuration: AppConfiguration(credential: "bmc_old"),
            appModel: appModel,
            clientFactory: { _ in mock }
        )
        viewModel.apiKeyText = "bmc_bad"

        await viewModel.save()

        guard case .failed = viewModel.phase else {
            return XCTFail("expected failed phase, got \(viewModel.phase)")
        }
        XCTAssertEqual(appModel.configuration?.credential, "bmc_old", "a failed probe keeps the old configuration")
        XCTAssertEqual(try keychain.load()?.credential, "bmc_old")
        XCTAssertEqual(appModel.gate, .ready)
    }

    func test_settings_invalidCustomURL_failsWithoutProbe() async throws {
        let appModel = try makeAppModel(stored: AppConfiguration(credential: "bmc_old"))
        let mock = MockBasicMemoryClient()
        let viewModel = SettingsViewModel(
            configuration: AppConfiguration(credential: "bmc_old"),
            appModel: appModel,
            clientFactory: { _ in mock }
        )
        viewModel.usesCustomServer = true
        viewModel.serverURLText = "not a url"

        await viewModel.save()

        guard case .failed = viewModel.phase else {
            return XCTFail("expected failed phase, got \(viewModel.phase)")
        }
        XCTAssertEqual(mock.projectsCallCount, 0, "an invalid endpoint is never probed")
    }

    func test_settings_noCredentialAnywhere_saveFails() async throws {
        let appModel = try makeAppModel(stored: nil)
        let mock = MockBasicMemoryClient()
        let viewModel = SettingsViewModel(
            configuration: AppConfiguration(credential: nil),
            appModel: appModel,
            clientFactory: { _ in mock }
        )

        await viewModel.save()

        guard case .failed = viewModel.phase else {
            return XCTFail("expected failed phase, got \(viewModel.phase)")
        }
        XCTAssertEqual(mock.projectsCallCount, 0)
    }

    func test_settings_signOut_clearsCredentialAndReopensOnboarding() throws {
        let appModel = try makeAppModel(stored: AppConfiguration(credential: "bmc_old"))
        let viewModel = SettingsViewModel(
            configuration: AppConfiguration(credential: "bmc_old"),
            appModel: appModel
        )

        viewModel.signOut()

        XCTAssertEqual(appModel.gate, .onboarding)
        XCTAssertNil(try keychain.load(), "sign-out is the only credential-clearing path")
        XCTAssertNil(appModel.configuration)
    }
}
