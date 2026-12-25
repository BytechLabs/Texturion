import SwiftUI

extension View {
    /// What can be done to the picked rows of a list. It lies over the foot of the list, so picking
    /// the first row moves nothing, and the last row can still be scrolled clear of it.
    func selectionBar(
        isShown: Bool,
        @ViewBuilder bar: () -> some View
    ) -> some View {
        safeAreaInset(edge: .bottom, spacing: 0) {
            if isShown {
                bar()
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    // The shadow is the bar's own. On the whole view, every button would cast one too.
                    .background {
                        RoundedRectangle(cornerRadius: 22, style: .continuous)
                            .fill(BrandColor.cream)
                            .shadow(color: BrandColor.inkFixed.opacity(0.18), radius: 12, x: 0, y: 4)
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 8)
                    // No slivers of rows between the bar and what is under it.
                    .background {
                        VStack(spacing: 0) {
                            Color.clear
                            BrandColor.canvas
                        }
                        .ignoresSafeArea(edges: .bottom)
                    }
                    // Read before the list, which can be long.
                    .accessibilityElement(children: .contain)
                    .accessibilitySortPriority(1)
            }
        }
    }
}
