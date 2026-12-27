import SwiftUI

/// The button in a sheet's top bar that does what the sheet is for, such as Save. The system
/// draws it like Cancel, so it is filled instead, without the glass behind it.
struct SheetMainAction<Content: View>: ToolbarContent {
    @ViewBuilder let button: () -> Content

    var body: some ToolbarContent {
        // iOS 17 and 18 put nothing behind a bar button.
        if #available(iOS 26.0, *) {
            item.sharedBackgroundVisibility(.hidden)
        } else {
            item
        }
    }

    private var item: some ToolbarContent {
        ToolbarItem(placement: .confirmationAction) {
            // Without a fixed size, a long title squeezes the button's word down to "…".
            button().buttonStyle(.filled(minHeight: 44)).fixedSize()
        }
    }
}

/// Cancel or Close in a sheet's top bar.
struct SheetDismissAction<Content: View>: ToolbarContent {
    var placement = ToolbarItemPlacement.cancellationAction
    @ViewBuilder let button: () -> Content

    var body: some ToolbarContent {
        ToolbarItem(placement: placement) {
            button().tint(BrandColor.ink)
        }
    }
}
