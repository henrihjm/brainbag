import SwiftUI
import Observation
import BrainbagCore

/// Onboarding: paste a `bmc_` key, probe it, store it in the Keychain. The
/// custom-server disclosure is the self-hosted door — same client, different
/// base URL, no code branches.
struct OnboardingScreen: View {
    @State private var viewModel: OnboardingViewModel

    private let apiKeyHelpURL = URL(string: "https://docs.basicmemory.com/cloud/api-keys")!

    init(appModel: AppModel) {
        _viewModel = State(initialValue: OnboardingViewModel(appModel: appModel))
    }

    var body: some View {
        VStack(spacing: 24) {
            Image(systemName: "bag.fill")
                .font(.system(size: 56))
                .foregroundStyle(.tint)
            Text("Brainbag")
                .font(.largeTitle.weight(.bold))
            Text("Your Basic Memory, in your pocket.")
                .font(.subheadline)
                .foregroundStyle(.secondary)

            VStack(alignment: .leading, spacing: 12) {
                SecureField("bmc_ API key", text: $viewModel.apiKey)
                    .textFieldStyle(.roundedBorder)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)

                DisclosureGroup("Use a custom server", isExpanded: $viewModel.usesCustomServer) {
                    TextField("https://your-server.example.com", text: $viewModel.serverURLText)
                        .keyboardType(.URL)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .textFieldStyle(.roundedBorder)
                }

                if case .failed(let message) = viewModel.phase {
                    Text(message)
                        .font(.footnote)
                        .foregroundStyle(.red)
                }

                Button {
                    Task { await viewModel.connect() }
                } label: {
                    HStack {
                        if viewModel.phase == .connecting {
                            ProgressView()
                        }
                        Text("Connect")
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!viewModel.canSubmit || viewModel.phase == .connecting)
            }
            .padding()

            Link("Where do I find my API key?", destination: apiKeyHelpURL)
                .font(.footnote)
        }
        .padding()
    }
}
