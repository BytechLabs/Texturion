import SwiftUI

/// One thing about a task: an icon, and the value you press to change it.
struct TaskRow<Content: View>: View {
    /// Nil keeps the space, for a line that belongs to the row above.
    let icon: String?
    /// None for a field or a chip, which is a full touch target itself.
    var verticalPadding: CGFloat = 12
    var iconColor: Color = BrandColor.muted600
    @ViewBuilder let content: () -> Content

    var body: some View {
        // An empty text field has no first line to line the icon up with, so both start at the
        // top and the icon is centred on a first line of text.
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon ?? "circle")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(iconColor)
                .opacity(icon == nil ? 0 : 1)
                .frame(
                    width: TypeScale.scaledValue(for: 22),
                    height: max(44, 24 + TypeScale.scaledValue(for: 18))
                )
                .accessibilityHidden(true)
            content()
                .padding(.vertical, verticalPadding)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
        .font(.golos(15))
        .foregroundStyle(BrandColor.ink)
        .multilineTextAlignment(.leading)
        .contentShape(Rectangle())
    }
}

/// The margin of the pages these rows are on, so a late one's colour reaches both edges.
private let taskPageMargin: CGFloat = 18

/// A row with buttons of its own at the end. They go below it at the largest text sizes.
struct TaskRowWithActions<Row: View, Actions: View>: View {
    /// In the colour of everything late, as in the conversation.
    var isLate = false
    @ViewBuilder let row: () -> Row
    @ViewBuilder let actions: () -> Actions

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 4))
        layout {
            row()
            HStack(spacing: 4) { actions() }
                .frame(minHeight: 44)
                .font(.golos(14))
                .foregroundStyle(BrandColor.muted600)
        }
        .padding(.horizontal, taskPageMargin)
        .background(isLate ? LeadTone.late.fill : Color.clear)
        .padding(.horizontal, -taskPageMargin)
    }
}

/// An icon that does one thing to the row beside it.
struct TaskRowIconButton: View {
    let title: String
    let icon: String
    let action: @MainActor () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
    }
}

/// Offers something the task doesn't have yet.
struct TaskAddLabel: View {
    let title: String
    let icon: String

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: icon)
                .font(.scaled(IconSize.small))
                .accessibilityHidden(true)
            Text(title)
        }
    }
}

/// The ring that says whether a task is done.
struct TaskDoneRing: View {
    let isDone: Bool
    var outline = BrandColor.muted500

    var body: some View {
        ZStack {
            if isDone {
                Circle().fill(BrandColor.lime)
                Image(systemName: "checkmark")
                    .font(.scaled(IconSize.small, weight: .bold, inside: 22))
                    .foregroundStyle(BrandColor.onLime)
            } else {
                Circle().strokeBorder(outline, lineWidth: 1.5)
            }
        }
        .frame(width: 22, height: 22)
        .frame(width: 44, height: 44)
        .contentShape(Rectangle())
    }
}

/// Over a part of the task's screen: what it is, in plain words.
struct TaskSectionTitle: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.golos(17, weight: .semibold))
            .foregroundStyle(BrandColor.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}
