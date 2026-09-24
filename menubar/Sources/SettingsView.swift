import SwiftUI
import UniformTypeIdentifiers
import ServiceManagement
import KeyboardShortcuts
import BrainbagCore

extension KeyboardShortcuts.Name {
    /// Global quick-capture hotkey, defaulted to the spec's ⌥⇧Space. The
    /// shortcut is recorded here but registered system-wide when capture
    /// ships (PR 3).
    static let capture = Self("capture", default: .init(.space, modifiers: [.option, .shift]))
}

/// Settings window: capture hotkey, store path, launch at login.
struct SettingsView: View {
    @EnvironmentObject private var monitor: StoreMonitor

    @AppStorage(SettingsKeys.storePath) private var storePath = ""
    @AppStorage(SettingsKeys.launchAtLogin) private var launchAtLogin = false

    @State private var showPathPicker = false
    @State private var settingsError: String?

    var body: some View {
        Form {
            Section("Quick capture") {
                KeyboardShortcuts.Recorder(for: .capture)
                Text("The shortcut takes effect when capture ships.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Section("Store") {
                LabeledContent("Location", value: displayPath)
                HStack {
                    Button("Choose…") { showPathPicker = true }
                    Button("Reset to default") {
                        storePath = ""
                        monitor.storeLocationChanged()
                    }
                }
            }

            Section("General") {
                Toggle("Launch at login", isOn: $launchAtLogin)
                if let settingsError {
                    Text(settingsError)
                        .font(.caption)
                        .foregroundStyle(.red)
                }
            }
        }
        .padding(20)
        .frame(width: 440)
        .fileImporter(
            isPresented: $showPathPicker,
            allowedContentTypes: [.folder],
            allowsMultipleSelection: false
        ) { result in
            switch result {
            case .success(let urls):
                guard let url = urls.first else { return }
                storePath = url.path
                monitor.storeLocationChanged()
            case .failure(let error):
                // A user cancel is a choice, not an error.
                if (error as? CocoaError)?.code == .userCancelled { return }
                settingsError = error.localizedDescription
            }
        }
        .onChange(of: launchAtLogin) { _, wantsLogin in
            updateLoginItem(wantsLogin)
        }
    }

    private var displayPath: String {
        storePath.isEmpty
            ? PanelText.storePath(StoreLocation().url) + " (default)"
            : storePath
    }

    private func updateLoginItem(_ wants: Bool) {
        do {
            if wants {
                try SMAppService.mainApp.register()
            } else {
                try SMAppService.mainApp.unregister()
            }
            settingsError = nil
        } catch {
            // Surface and revert — a failed toggle must not pretend it worked.
            settingsError = "Launch at login failed: \(error.localizedDescription)"
            launchAtLogin = SMAppService.mainApp.status == .enabled
        }
    }
}
