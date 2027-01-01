import SwiftUI

/// #733: the one place a transient notice gets its shape (web: `undoableToast` in
/// `optimistic-undo.tsx` and `createdToast` in `created-toast.ts`).
///
/// Three shapes, and each screen picks one rather than building its own:
///
/// - **Undo**: a change the product can put back. One Undo action, held for
///   `undoSeconds`. `Toast.undoable`.
/// - **Open**: something created somewhere else. One Open action, held as long as an
///   Undo would be. `Toast.created`.
/// - **Plain**: success or error with nothing to take back. `plainSeconds`.
///
/// A delete the product cannot put back asks first through `ConfirmDialog` and then
/// reports with a plain notice.
///
/// `undoSeconds` is ten, not web's five, on purpose: a phone undo follows a gesture that
/// can be made by accident, and `docs/UNDO-AUDIT.md` records the difference.
enum Toast {
    static let undoSeconds: Double = 10
    static let plainSeconds: Double = 3

    /// How long a notice stays up: longer when it carries an action.
    static func seconds(undoable: Bool) -> Double {
        undoable ? undoSeconds : plainSeconds
    }

    static func undoLabel(_ locale: String?) -> String {
        AppStrings.translate(locale, "thread.undo")
    }

    static func openLabel(_ locale: String?) -> String {
        AppStrings.translate(locale, "common.open")
    }

    /// The notice for a change the product can put back. `trashLabel` adds the "View
    /// Trash" action to a delete.
    static func undoable(
        id: Int64,
        text: String,
        locale: String?,
        trashLabel: String? = nil,
        undo: @escaping @MainActor () -> Void
    ) -> ThreadNotice {
        ThreadNotice(
            id: id,
            text: text,
            actionLabel: undoLabel(locale),
            action: undo,
            trashLabel: trashLabel
        )
    }

    /// The notice for something made elsewhere, with a way to it.
    static func created(
        id: Int64,
        text: String,
        locale: String?,
        open: @escaping @MainActor () -> Void
    ) -> ThreadNotice {
        ThreadNotice(
            id: id,
            text: text,
            actionLabel: openLabel(locale),
            action: open
        )
    }
}

extension ThreadNotice {
    /// How long this notice stays up.
    var seconds: Double { Toast.seconds(undoable: actionLabel != nil) }
}

/// One-line transient notice with an optional action and a "View Trash" link: the
/// Android snackbar's calm iOS stand-in. Every screen that shows a `ThreadNotice` draws
/// it with this.
struct ToastView: View {
    let notice: ThreadNotice
    let onDismiss: @MainActor () -> Void
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { content }
            VStack(alignment: .leading, spacing: 8) { content }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .padding(.horizontal, 24)
        .onTapGesture { onDismiss() }
        // A question about a customer's text has no time limit, so this stands above it.
        .visualEffect { [top = AskToText.shared.top] toast, place in
            toast.offset(y: top.map { min(0, $0 - 8 - place.frame(in: .global).maxY) } ?? 0)
        }
    }

    /// Beside "View Trash" the Undo is the main one. Alone it needs no rank.
    private var actionStyle: CapsuleButtonStyle { notice.trashLabel == nil ? .secondary : .filled }

    @ViewBuilder
    private var content: some View {
        Text(notice.text)
            .font(.golos(12.5))
            .foregroundStyle(BrandColor.ink)
            .lineLimit(4)
        if notice.actionLabel != nil || notice.trashLabel != nil {
            HStack(spacing: 8) {
                // #710: a delete notice also leads to the Trash. Undo stays the main button, in the corner.
                if let trashLabel = notice.trashLabel {
                    Button(trashLabel) {
                        AppRouter.shared.openTrash = true
                        onDismiss()
                    }
                }
                if let label = notice.actionLabel {
                    Button(label) {
                        notice.action?()
                        onDismiss()
                    }
                    .buttonStyle(actionStyle)
                }
            }
            .buttonStyle(.secondary)
            .controlSize(.small)
        }
    }
}
