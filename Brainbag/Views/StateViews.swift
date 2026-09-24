import SwiftUI

/// Shared consequential-state views from the spec's table: offline banner,
/// retryable error, re-key (401), and the two empty states.

struct OfflineBanner: View {
    var body: some View {
        Label("Offline — showing your last fetched results. Pull to refresh.", systemImage: "wifi.slash")
            .font(.footnote)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
            .background(Color.yellow.opacity(0.15))
    }
}

struct ErrorStateView: View {
    let message: String
    var onRetry: (() -> Void)?

    var body: some View {
        ContentUnavailableView {
            Label("Something went wrong", systemImage: "exclamationmark.triangle")
        } description: {
            Text(message)
        } actions: {
            if let onRetry {
                Button("Retry", action: onRetry)
                    .buttonStyle(.borderedProminent)
            }
        }
    }
}

/// 401: the cause is named and the fix is a new key — never a credential wipe.
struct ReauthStateView: View {
    var onOpenSettings: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("API key rejected", systemImage: "key.slash")
        } description: {
            Text("Your key is invalid or has expired. Enter a new one in Settings.")
        } actions: {
            Button("Open Settings", action: onOpenSettings)
                .buttonStyle(.borderedProminent)
        }
    }
}

struct EmptyProjectsStateView: View {
    var body: some View {
        ContentUnavailableView {
            Label("No projects", systemImage: "tray")
        } description: {
            Text("Create a project in Basic Memory on your desktop, then refresh here.")
        }
    }
}

struct EmptyNotesStateView: View {
    var onWriteFirstNote: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("No notes yet", systemImage: "square.and.pencil")
        } description: {
            Text("This project is empty. Capture your first thought from right here.")
        } actions: {
            Button("Write your first note", action: onWriteFirstNote)
                .buttonStyle(.borderedProminent)
        }
    }
}
