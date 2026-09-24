import SwiftUI

/// Placeholder root — the onboarding gate and project browser replace this
/// in a later PR of the v1 release.
struct PlaceholderScreen: View {
    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "bag.fill")
                .font(.system(size: 56))
                .foregroundStyle(Color.accentColor)
            Text("Brainbag")
                .font(.largeTitle.weight(.bold))
            Text("Your Basic Memory, in your pocket.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .padding()
    }
}
