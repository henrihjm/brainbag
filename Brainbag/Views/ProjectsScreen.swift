import SwiftUI
import Observation
import BrainbagCore

/// The project list. Pull-to-refresh; a failed refresh keeps the fetched
/// list and raises the offline banner.
struct ProjectsScreen: View {
    @Environment(AppModel.self) private var appModel
    @State private var viewModel: ProjectsViewModel

    init(client: any BasicMemoryClient) {
        _viewModel = State(initialValue: ProjectsViewModel(client: client))
    }

    var body: some View {
        Group {
            switch viewModel.phase {
            case .loading:
                ProgressView()
            case .content:
                projectsList
            case .empty:
                List {
                    EmptyProjectsStateView()
                        .listRowBackground(Color.clear)
                }
            case .reauthRequired:
                ReauthStateView { appModel.path.append(.settings) }
            case .failed(let message):
                ErrorStateView(message: message) {
                    Task { await viewModel.refresh() }
                }
            }
        }
        .navigationTitle("Brainbag")
        .task { await viewModel.load() }
        .refreshable { await viewModel.refresh() }
        .safeAreaInset(edge: .top) {
            if viewModel.isStale {
                OfflineBanner()
            }
        }
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button {
                    appModel.path.append(.settings)
                } label: {
                    Image(systemName: "gearshape")
                }
            }
        }
    }

    private var projectsList: some View {
        List(viewModel.projects) { project in
            NavigationLink(value: Route.notes(project)) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(project.displayName ?? project.name)
                        .font(.headline)
                    Text(project.path)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
        }
    }
}
