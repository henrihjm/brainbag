import SwiftUI
import BrainbagCore

@main
struct BrainbagApp: App {
    @State private var appModel = AppModel(keychain: SecretKeychainStore())

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(appModel)
        }
    }
}
