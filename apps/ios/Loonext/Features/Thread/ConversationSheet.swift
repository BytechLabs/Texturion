import SwiftUI

/// Everything that can be done with a conversation, as the one action list its row in the
/// inbox shows too (#712), the serious ones last in a card of their own (#710). A line with
/// an arrow shows what is behind it in the sheet's own place.
@MainActor
struct ConversationSheet: View {
    @Bindable var controller: ThreadController
    let detail: ConversationDetail
    let onFind: @MainActor () -> Void
    let onAssign: @MainActor () -> Void
    /// #712: leave the thread unread, then leave it.
    let onMarkUnread: @MainActor () -> Void
    /// #716: nil when the thread does not offer a catch-up, which hides the row.
    let onCatchUp: (@MainActor () -> Void)?
    let onOptOut: @MainActor () -> Void
    let onRevokeOptOut: @MainActor () -> Void
    let onBlock: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void
    /// #691: nil when this member may not delete, which hides the row.
    let onDeleteConversation: (@MainActor () -> Void)?
    /// `conversations.note`: status, assignment, pin, spam and block.
    let canWrite: Bool

    @State var openedId: String?
    @State private var isPickingDate = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let opened = actions.first(where: { $0.id == openedId }) {
                    choices(of: opened)
                } else {
                    ForEach(Array(cards.enumerated()), id: \.offset) { index, card in
                        cardView(card, isFirst: index == 0)
                    }
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 16)
            .padding(.bottom, 24)
        }
        .background(BrandColor.canvas)
        .presentationDetents([.fraction(0.72), .large])
        .presentationDragIndicator(.visible)
        .sheet(isPresented: $isPickingDate) {
            SnoozeDatePicker(kind: kind) { picked, note in
                isPickingDate = false
                controller.snooze(untilISO: snoozeInstantISO(picked), note: note, kind: kind)
                onDismiss()
            }
        }
    }

    // MARK: - What it lists

    /// Whose turn it is decides when "later" is.
    private var kind: DeferralKind {
        laterKind(controller.messages.first { $0.direction != MessageDirection.note }?.direction)
    }

    private var hears: Bool {
        detail.followed == true || detail.assigned_user_id == nil || detail.assigned_user_id == controller.meUserId
    }

    private var actions: [RecordAction] {
        let pickADate = RecordSubAction(id: ConversationChoiceId.pickADate, labelKey: "thread.pickADate")
        return conversationActions(
            ConversationActionsInput(
                // The thread being open IS the read state, so leaving it unread is the one choice.
                unread: false,
                closed: detail.status == ConversationStatus.closed,
                waiting: detail.status == ConversationStatus.waiting,
                urgent: isConversationFlaggedUrgent(emergencyAt: detail.emergency_at, closedAt: detail.closed_at),
                pinned: detail.pinned_at != nil,
                hasReminder: isSnoozed(detail.snoozed_until),
                muted: detail.muted == true,
                followed: detail.followed == true,
                hears: hears,
                spam: detail.is_spam,
                blocked: controller.blockedSender != nil,
                optOut: optOut,
                viewer: RecordViewer(canWrite: canWrite, canDelete: onDeleteConversation != nil),
                surface: ConversationSurface(canOpen: false, hasCatchUp: onCatchUp != nil),
                hasTeammates: controller.members.hasTeammates,
                laterChoices: laterChoices(kind, locale: appLocale) + [pickADate],
                allowedActions: detail.allowed_actions
            )
        ).visible
    }

    private var optOut: OptOutState? {
        guard let optedOut = controller.threadOptedOut else { return nil }
        return OptOutState(
            optedOut: optedOut,
            carrierEnforced: isCarrierEnforcedOptOut(controller.threadOptOutSource),
            canOptIn: detail.viewer_level == "text"
        )
    }

    private var cards: [[RecordAction]] {
        let shown = actions
        return [shown.filter { $0.group != .danger }, shown.filter { $0.group == .danger }].filter { !$0.isEmpty }
    }

    // MARK: - What a press does

    private func press(_ actionId: String, choice: String? = nil) {
        switch actionId {
        case ConversationActionId.markUnread: onMarkUnread()
        case ConversationActionId.catchUp: onCatchUp?()
        case ConversationActionId.assign: onAssign()
        case ConversationActionId.block: onBlock()
        case ConversationActionId.optIn: onRevokeOptOut()
        case ConversationActionId.optOut: onOptOut()
        case ConversationActionId.delete: onDeleteConversation?()
        case ConversationActionId.later where choice == ConversationChoiceId.pickADate: isPickingDate = true
        default:
            change(actionId, choice: choice)
            onDismiss()
        }
    }

    /// Something that is done at once.
    private func change(_ actionId: String, choice: String?) {
        switch actionId {
        case ConversationActionId.close: controller.setStatus(ConversationStatus.closed)
        case ConversationActionId.reopen, ConversationActionId.stopWaiting:
            controller.setStatus(ConversationStatus.open)
        case ConversationActionId.notUrgent: controller.notUrgent()
        case ConversationActionId.pin: controller.toggleConversationPin()
        case ConversationActionId.unsnooze: controller.unsnooze()
        case ConversationActionId.later: putOff(choice)
        case ConversationActionId.unmute: controller.unmute()
        case ConversationActionId.mute: mute(choice)
        case ConversationActionId.follow: controller.setFollowed(true)
        case ConversationActionId.spam: controller.setSpam(!detail.is_spam)
        case ConversationActionId.unblock: controller.unblockNumber()
        default: break
        }
    }

    private func putOff(_ choice: String?) {
        guard let choice else { return }
        if choice == ConversationChoiceId.whenTheyReply {
            controller.setStatus(ConversationStatus.waiting)
        } else {
            controller.snooze(untilISO: choice, kind: kind)
        }
    }

    private func mute(_ choice: String?) {
        guard let choice else { return }
        if choice == ConversationChoiceId.unfollow {
            controller.setFollowed(false)
        } else {
            controller.mute(choice)
        }
    }

    // MARK: - How it looks

    private func cardView(_ card: [RecordAction], isFirst: Bool) -> some View {
        SheetCard {
            if isFirst {
                SheetRow(
                    label: AppStrings.translate(appLocale, "thread.findInThread"),
                    symbol: "magnifyingglass", action: onFind
                )
            }
            ForEach(Array(card.enumerated()), id: \.element.id) { index, action in
                if isFirst || index > 0 { RowDivider() }
                actionRow(action)
            }
        }
    }

    private func choices(of opened: RecordAction) -> some View {
        SheetCard {
            SheetRow(
                label: AppStrings.translate(appLocale, opened.labelKey),
                symbol: "chevron.left", weight: .bold
            ) { openedId = nil }
            ForEach(opened.inside) { action in
                RowDivider()
                actionRow(action)
            }
            ForEach(opened.submenu) { choice in
                RowDivider()
                SheetRow(
                    label: choice.label ?? AppStrings.translate(appLocale, choice.labelKey ?? choice.id),
                    trailing: choice.trailing
                ) { press(opened.id, choice: choice.id) }
            }
        }
    }

    @ViewBuilder
    private func actionRow(_ action: RecordAction) -> some View {
        let label = AppStrings.translate(appLocale, action.labelKey)
        if action.note {
            // #407: a STOP the customer sent is lifted by them alone. It says so, and is not pressed.
            Text(label)
                .font(.golos(11.5))
                .foregroundStyle(BrandColor.muted500)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 15)
                .padding(.vertical, 13)
        } else {
            SheetRow(
                label: label,
                symbol: recordActionSymbol(action.id),
                isDestructive: action.destructive,
                isOn: action.checked,
                opens: action.opens || action.id == ConversationActionId.assign
            ) { open(action) }
        }
    }

    private func open(_ action: RecordAction) {
        if action.opens {
            openedId = action.id
        } else {
            press(action.id)
        }
    }
}

private struct SheetCard<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(spacing: 0) { content() }
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }
}

private struct SheetRow: View {
    let label: String
    var symbol: String?
    var weight: Font.Weight = .medium
    var trailing: String?
    var isDestructive = false
    /// #465: a state shows its box whether it is on or off, so it never reads as something to do.
    var isOn: Bool?
    var opens = false
    let action: @MainActor () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                if let symbol {
                    Image(systemName: symbol)
                        .font(.scaled(IconSize.standard, weight: .regular))
                        .foregroundStyle(isDestructive ? BrandColor.destructive : BrandColor.muted500)
                        .frame(width: 20, alignment: .leading)
                }
                Text(label)
                    .font(.golos(13.5, weight: weight))
                    .foregroundStyle(isDestructive ? BrandColor.destructive : BrandColor.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                atTheEnd
            }
            .padding(.horizontal, 15)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(trailing.map { "\(label), \($0)" } ?? label)
        .accessibilityAddTraits(isOn == true ? .isSelected : [])
    }

    @ViewBuilder
    private var atTheEnd: some View {
        if let isOn {
            Image(systemName: isOn ? "checkmark.square.fill" : "square")
                .font(.scaled(IconSize.standard, weight: .regular))
                .foregroundStyle(isOn ? BrandColor.olive : BrandColor.muted400)
        } else if opens {
            Image(systemName: "chevron.right")
                .font(.scaled(IconSize.small, weight: .semibold))
                .foregroundStyle(BrandColor.muted500)
        } else if let trailing {
            Text(trailing)
                .font(.golos(11.5))
                .foregroundStyle(BrandColor.muted500)
        }
    }
}
