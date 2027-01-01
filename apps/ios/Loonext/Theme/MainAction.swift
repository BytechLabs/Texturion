import SwiftUI

/// A tab's ONE main action. Calls "Dial", Contacts "New contact" and For you "New
/// message" float at the bottom-trailing edge, clear of the nav pill, through
/// `.mainAction(...)`. The inbox and Tasks have it at the end of their header, as
/// `HeaderMainAction`. Nothing else draws one; `MainActionWiringTests` pins that.
enum MainAction {
    static let size: CGFloat = 54
    static let trailing: CGFloat = 18
    static let bottom: CGFloat = 12
}

struct MainActionButton: View {
    let systemImage: String
    let label: String
    let action: @MainActor () -> Void

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            Image(systemName: systemImage)
                .font(.scaled(IconSize.large, weight: .medium, inside: MainAction.size))
                .foregroundStyle(BrandColor.paper)
                .frame(width: MainAction.size, height: MainAction.size)
                .background(BrandColor.ink, in: Circle())
                .shadow(color: BrandColor.inkFixed.opacity(0.28), radius: 14, x: 0, y: 8)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityIdentifier("main-action")
    }
}

/// The main action at the end of a tab's header, the size of the buttons beside it.
struct HeaderMainAction: View {
    let systemImage: String
    let label: String
    let action: @MainActor () -> Void

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            Image(systemName: systemImage)
                .font(.scaled(IconSize.standard, weight: .semibold, inside: 44))
                .foregroundStyle(BrandColor.paper)
                .frame(width: 44, height: 44)
                .background(BrandColor.ink, in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityIdentifier("main-action")
    }
}

extension View {
    /// The tab's main action, bottom-trailing. `isVisible` is for when it
    /// yields: while rows are being picked.
    func mainAction(
        systemImage: String,
        label: String,
        isVisible: Bool = true,
        action: @escaping @MainActor () -> Void
    ) -> some View {
        overlay(alignment: .bottomTrailing) {
            if isVisible {
                MainActionButton(systemImage: systemImage, label: label, action: action)
                    .padding(.trailing, MainAction.trailing)
                    .padding(.bottom, MainAction.bottom)
            }
        }
    }
}
