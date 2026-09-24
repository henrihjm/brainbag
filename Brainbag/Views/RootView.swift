import SwiftUI
import BrainbagCore

/// The gate: onboarding when no valid credential exists, the content stack
/// once one does. The gate resolves before either screen can render.
struct RootView: View {
    @Environment(AppModel.self) private var appModel

    var body: some View {
        switch appModel.gate {
        case .onboarding:
            OnboardingScreen(appModel: appModel)
        case .ready:
            MainContentView()
        }
    }
}

/// One navigation stack for all content; the Settings push is reachable from
/// any screen, including the 401 error states.
struct MainContentView: View {
    @Environment(AppModel.self) private var appModel

    var body: some View {
        @Bindable var appModel = appModel
        NavigationStack(path: $appModel.path) {
            ProjectsScreen(client: appModel.makeClient())
                .id(appModel.contentVersion)
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .notes(let project):
                        NotesScreen(project: project, client: appModel.makeClient())
                    case .reader(let summary, let projectID):
                        ReaderScreen(summary: summary, projectID: projectID, client: appModel.makeClient())
                    case .settings:
                        SettingsScreen(
                            configuration: appModel.configuration ?? AppConfiguration(),
                            appModel: appModel
                        )
                    }
                }
        }
    }
}
