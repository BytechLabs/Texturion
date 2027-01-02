import SwiftUI

/// What the confirm button looks like: red for something that cannot be undone, the
/// ordinary accent for a yes/no that merely commits.
enum ConfirmTone {
    case destructive
    case standard
}

// MARK: - Confirm sheet

/// Shared confirmation surface: calm body copy, optional destructive confirm,
/// inline error, and a pending state that disables both buttons and blocks
/// interactive dismissal. Presented via `.sheet`. Use it where the dialog carries
/// more than a sentence (an extra body, an inline error, a pending state); a plain
/// yes/no is `.confirmDialog(...)` below.
struct ConfirmSheet<Extra: View>: View {
    let title: String
    /// Nil when the title already says all of it.
    let message: String?
    /// What VoiceOver says in place of `message`, when it holds a compact time.
    var messageSpoken: String?
    let confirmLabel: String
    var destructive: Bool = false
    var pending: Bool = false
    var error: String?
    var confirmEnabled: Bool = true
    /// Nil is the catalogue's Cancel. Empty hides the dismiss button entirely, for
    /// the one sheet that must not be closeable by accident: #314 shows recovery
    /// codes exactly once, and somebody who backs out of that screen has armed a
    /// lock and thrown away the spare key. Everywhere else, leave it.
    var dismissLabel: String?
    let onConfirm: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void
    @ViewBuilder let extra: () -> Extra

    @Environment(\.appLocale) private var appLocale

    /// The sheet is as tall as what it holds: a one line question is a short sheet.
    @State private var titleHeight: CGFloat = 0
    @State private var contentHeight: CGFloat = 0
    @State private var buttonsHeight: CGFloat = 0
    private let edge: CGFloat = 20
    private let buttonsGap: CGFloat = 16

    init(
        title: String,
        message: String?,
        messageSpoken: String? = nil,
        confirmLabel: String,
        destructive: Bool = false,
        pending: Bool = false,
        error: String? = nil,
        confirmEnabled: Bool = true,
        dismissLabel: String? = nil,
        onConfirm: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void,
        @ViewBuilder extra: @escaping () -> Extra
    ) {
        self.title = title
        self.message = message
        self.messageSpoken = messageSpoken
        self.confirmLabel = confirmLabel
        self.destructive = destructive
        self.pending = pending
        self.error = error
        self.confirmEnabled = confirmEnabled
        self.dismissLabel = dismissLabel
        self.onConfirm = onConfirm
        self.onDismiss = onDismiss
        self.extra = extra
    }

    private var resolvedDismissLabel: String {
        dismissLabel ?? AppStrings.translate(appLocale, "common.cancel")
    }

    /// Half a screen until the parts are measured. What is taller than the screen scrolls.
    private var detents: Set<PresentationDetent> {
        guard titleHeight > 0, buttonsHeight > 0 else { return [.medium, .large] }
        let parts = titleHeight + contentHeight + buttonsGap + buttonsHeight
        return [.height((parts + edge * 2).rounded(.up)), .large]
    }

    var body: some View {
        let dismissText = resolvedDismissLabel
        return VStack(alignment: .leading, spacing: 0) {
            Text(title)
                .font(.golos(17, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .fixedSize(horizontal: false, vertical: true)
                .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { titleHeight = $0 }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if let message {
                        Text(message)
                            .accessibilityLabel(messageSpoken ?? message)
                            .font(.golos(16))
                            .padding(.top, 8)
                    }
                    extra()
                    InlineError(error)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { contentHeight = $0 }
            }
            .scrollBounceBehavior(.basedOnSize)
            ButtonsAtEnds {
                if !dismissText.isEmpty {
                    Button(dismissText) { onDismiss() }
                        .buttonStyle(.secondary)
                        .disabled(pending)
                }
            } main: {
                Button(pending ? AppStrings.translate(appLocale, "common.working") : confirmLabel) {
                    onConfirm()
                }
                .buttonStyle(.filled(destructive ? BrandColor.destructive : BrandColor.ink))
                .disabled(!confirmEnabled || pending)
            }
            .fixedSize(horizontal: false, vertical: true)
            .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { buttonsHeight = $0 }
            .padding(.top, buttonsGap)
        }
        .padding(edge)
        .presentationDetents(detents)
        .presentationDragIndicator(.visible)
        // A sheet with no dismiss button must not be swipeable away either, or
        // the hidden button is decoration and the gesture is a silent trap. With
        // something to fill in, a swipe would lose it.
        .interactiveDismissDisabled(pending || dismissText.isEmpty || Extra.self != EmptyView.self)
    }
}

extension ConfirmSheet where Extra == EmptyView {
    init(
        title: String,
        message: String?,
        messageSpoken: String? = nil,
        confirmLabel: String,
        destructive: Bool = false,
        pending: Bool = false,
        error: String? = nil,
        confirmEnabled: Bool = true,
        dismissLabel: String? = nil,
        onConfirm: @escaping @MainActor () -> Void,
        onDismiss: @escaping @MainActor () -> Void
    ) {
        self.init(
            title: title,
            message: message,
            messageSpoken: messageSpoken,
            confirmLabel: confirmLabel,
            destructive: destructive,
            pending: pending,
            error: error,
            confirmEnabled: confirmEnabled,
            dismissLabel: dismissLabel,
            onConfirm: onConfirm,
            onDismiss: onDismiss,
            extra: { EmptyView() }
        )
    }
}

// MARK: - Confirm dialog (a plain yes / no)

extension View {
    /// #733: the one "are you sure" for a plain yes / no, the system alert with Cancel
    /// and one confirm button (web: `ConfirmDialog`). `cancelLabel` is only for wording
    /// like "Keep it"; nil is the catalogue's Cancel.
    func confirmDialog(
        _ title: String,
        isPresented: Binding<Bool>,
        message: String,
        messageSpoken: String? = nil,
        confirmLabel: String,
        cancelLabel: String? = nil,
        tone: ConfirmTone = .destructive,
        confirmDisabled: Bool = false,
        onConfirm: @escaping @MainActor () -> Void
    ) -> some View {
        modifier(
            ConfirmDialogModifier(
                title: title,
                isPresented: isPresented,
                message: message,
                messageSpoken: messageSpoken,
                confirmLabel: confirmLabel,
                cancelLabel: cancelLabel,
                tone: tone,
                confirmDisabled: confirmDisabled,
                onConfirm: onConfirm
            )
        )
    }

    /// The same dialog for a yes / no about one record: it shows while `item` holds
    /// one, and `onConfirm` receives it.
    func confirmDialog<Item>(
        _ title: String,
        item: Binding<Item?>,
        message: @escaping (Item) -> String,
        confirmLabel: String,
        cancelLabel: String? = nil,
        tone: ConfirmTone = .destructive,
        onCancel: @escaping @MainActor () -> Void = {},
        onConfirm: @escaping @MainActor (Item) -> Void
    ) -> some View {
        modifier(
            ConfirmItemDialogModifier(
                title: title,
                item: item,
                messageFor: message,
                confirmLabel: confirmLabel,
                cancelLabel: cancelLabel,
                tone: tone,
                onCancel: onCancel,
                onConfirm: onConfirm
            )
        )
    }
}

private struct ConfirmDialogModifier: ViewModifier {
    let title: String
    let isPresented: Binding<Bool>
    let message: String
    /// What VoiceOver says in place of `message`, when it holds a compact time.
    let messageSpoken: String?
    let confirmLabel: String
    let cancelLabel: String?
    let tone: ConfirmTone
    let confirmDisabled: Bool
    let onConfirm: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var role: ButtonRole? {
        tone == .destructive ? ButtonRole.destructive : nil
    }

    func body(content: Content) -> some View {
        content.alert(title, isPresented: isPresented) {
            Button(
                cancelLabel ?? AppStrings.translate(appLocale, "common.cancel"),
                role: .cancel
            ) {}
            Button(confirmLabel, role: role) { onConfirm() }
                .disabled(confirmDisabled)
        } message: {
            Text(message).accessibilityLabel(messageSpoken ?? message)
        }
    }
}

private struct ConfirmItemDialogModifier<Item>: ViewModifier {
    let title: String
    let item: Binding<Item?>
    /// The caller's sentence for this item, already in the reader's language.
    let messageFor: (Item) -> String
    let confirmLabel: String
    let cancelLabel: String?
    let tone: ConfirmTone
    let onCancel: @MainActor () -> Void
    let onConfirm: @MainActor (Item) -> Void

    @Environment(\.appLocale) private var appLocale

    private var role: ButtonRole? {
        tone == .destructive ? ButtonRole.destructive : nil
    }

    private var shown: Binding<Bool> {
        Binding(
            get: { item.wrappedValue != nil },
            set: { if !$0 { item.wrappedValue = nil } }
        )
    }

    func body(content: Content) -> some View {
        content.alert(title, isPresented: shown, presenting: item.wrappedValue) { data in
            Button(
                cancelLabel ?? AppStrings.translate(appLocale, "common.cancel"),
                role: .cancel
            ) { onCancel() }
            Button(confirmLabel, role: role) { onConfirm(data) }
        } message: { data in
            Text(messageFor(data))
        }
    }
}
