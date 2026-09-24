import SwiftUI
import Sparkle

@main
struct MenubarApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var monitor = StoreMonitor()

    var body: some Scene {
        MenuBarExtra("Brainbag", systemImage: "brain") {
            MenuPanelContent()
                .environmentObject(monitor)
        }
        .menuBarExtraStyle(.window)

        Settings {
            SettingsView()
                .environmentObject(monitor)
        }
    }
}

/// App-level glue that cannot live in a SwiftUI scene struct.
///
/// Sparkle is linked and initialized, but v1 is feed-less (locked decision:
/// unsigned build) — with no `SUFeedURL` the updater never phones home and
/// never prompts; the panel's "Updates: off" row states this. The release PR's
/// signing-enablement checklist is what turns updates on.
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var updaterController: SPUStandardUpdaterController?

    func applicationDidFinishLaunching(_ notification: Notification) {
        updaterController = SPUStandardUpdaterController(
            startingUpdater: true,
            updaterDelegate: nil,
            userDriverDelegate: nil
        )
    }
}
