import SwiftUI
import AppKit
import BrainbagCore

/// The menu bar panel: store header, sync status, stats, and actions.
///
/// Every value comes from `StoreMonitor`, which reads `StoreIndex`/`GitStatus`
/// fresh — the panel holds no state of its own.
struct MenuPanelContent: View {
    @EnvironmentObject private var monitor: StoreMonitor
    @Environment(\.openSettings) private var openSettings

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            PanelRow(label: "store", value: PanelText.storePath(monitor.snapshot.storeURL))

            syncRow

            Divider().padding(.vertical, 2)

            stats

            Divider().padding(.vertical, 2)

            actions
        }
        .padding(12)
        .frame(width: 300, alignment: .leading)
        .task { await monitor.refreshOnOpen() }
    }

    /// Sync status: all five `GitStatus.State` cases, plus the store-missing
    /// row with its choose-location escape hatch.
    @ViewBuilder
    private var syncRow: some View {
        if monitor.snapshot.storeExists {
            PanelRow(
                label: "git",
                value: monitor.snapshot.gitState.map { PanelText.gitRow(for: $0) } ?? "reading…"
            )
        } else {
            Text(PanelText.storeNotFound(monitor.snapshot.storeURL))
                .foregroundStyle(.secondary)
            PanelButton("Choose location…") { openSettings() }
        }
    }

    private var stats: some View {
        let stats = monitor.snapshot.stats
        return VStack(alignment: .leading, spacing: 6) {
            PanelRow(label: "notes", value: stats.map { "\($0.noteCount)" } ?? "…")
            PanelRow(label: "this week", value: stats.map { "\($0.modifiedLast7Days) modified" } ?? "…")
            PanelRow(label: "top tags", value: stats.map { PanelText.tagsLine(from: $0.topTags) } ?? "…")
            PanelRow(label: "last capture", value: lastCaptureLine(stats?.lastCapture))
        }
    }

    private var actions: some View {
        VStack(alignment: .leading, spacing: 2) {
            PanelButton("Open Store Folder") {
                NSWorkspace.shared.open(monitor.snapshot.storeURL)
            }
            .disabled(!monitor.snapshot.storeExists)

            PanelButton("Settings…") { openSettings() }

            // Dormant updater (locked decision: v1 unsigned). The Sparkle
            // machinery is linked but feed-less — see MenubarApp.swift.
            Text("Updates: off — unsigned build")
                .foregroundStyle(.secondary)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)

            PanelButton("Quit Brainbag") { NSApplication.shared.terminate(nil) }
        }
    }

    private func lastCaptureLine(_ date: Date?) -> String {
        guard let date else { return "—" }
        return RelativeDateTimeFormatter().localizedString(for: date, relativeTo: Date())
    }
}

/// A label-value panel row: secondary label column, wrapping value.
private struct PanelRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label)
                .foregroundStyle(.secondary)
                .frame(width: 88, alignment: .leading)
            Text(value)
                .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// A full-width, menu-item-feeling button for the window-style panel.
private struct PanelButton: View {
    let title: String
    let action: () -> Void

    @State private var hovered = false

    init(_ title: String, action: @escaping () -> Void) {
        self.title = title
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(hovered ? Color.accentColor.opacity(0.12) : Color.clear)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovered = $0 }
    }
}
