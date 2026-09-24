import SwiftUI
import Observation
import BrainbagCore

/// Endpoint configuration, credential management, sign out. The default is
/// the cloud; a custom base URL serves self-hosted servers through the same
/// client. Saving validates before persisting — a bad key is never stored.
struct SettingsScreen: View {
    @State private var viewModel: SettingsViewModel
    @State private var showsSignOutConfirm = false

    private let apiKeyHelpURL = URL(string: "https://docs.basicmemory.com/cloud/api-keys")!

    init(configuration: AppConfiguration, appModel: AppModel) {
        _viewModel = State(initialValue: SettingsViewModel(configuration: configuration, appModel: appModel))
    }

    var body: some View {
        Form {
            Section {
                Toggle("Custom server", isOn: $viewModel.useCustomServer)
                if viewModel.useCustomServer {
                    TextField("https://your-server.example.com", text: $viewModel.serverURLText)
                        .keyboardType(.URL)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                } else {
                    LabeledContent("Endpoint", value: viewModel.defaultEndpointLabel)
                }
            } header: {
                Text("Server")
            } footer: {
                Text("The default endpoint is Basic Memory Cloud. A custom server points the app at your own Basic Memory instance.")
            }

            Section("API key") {
                SecureField("bmc_ API key", text: $viewModel.apiKeyText)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                Link("Get a key at Basic Memory", destination: apiKeyHelpURL)
                    .font(.footnote)
            }

            statusMessage

            Section {
                Button("Save") {
                    Task { await viewModel.save() }
                }
                .disabled(viewModel.phase == .validating)
            }

            Section {
                Button("Sign Out", role: .destructive) {
                    showsSignOutConfirm = true
                }
            } footer: {
                Text("Sign out removes the stored credential from this device. Your notes stay in your Basic Memory store.")
            }
        }
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(
            "Sign out of Brainbag?",
            isPresented: $showsSignOutConfirm,
            titleVisibility: .visible
        ) {
            Button("Sign Out", role: .destructive) {
                viewModel.signOut()
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    /// Save/sign-out outcomes, derived from the view model's phase.
    @ViewBuilder
    private var statusMessage: some View {
        switch viewModel.phase {
        case .failed(let message):
            Text(message)
                .font(.footnote)
                .foregroundStyle(.red)
                .listRowBackground(Color.clear)
        case .saved:
            Text("✓ Saved — the new configuration is active.")
                .font(.footnote)
                .foregroundStyle(.green)
                .listRowBackground(Color.clear)
        default:
            EmptyView()
        }
    }
}
