import SwiftUI

/// Everything that can be done with a conversation: its status, when it comes back, and
/// the rest as rows. What is known about the customer is under their name, and what they
/// need is on the line below it. Every row either changes something through the
/// controller and closes the sheet, or opens the next surface in place.
@MainActor
struct ConversationSheet: View {
    @Bindable var controller: ThreadController
    let detail: ConversationDetail
    let onFind: @MainActor () -> Void
    let onAssign: @MainActor () -> Void
    let onNewTask: @MainActor () -> Void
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

    /// #293: the custom-date sheet, owned here rather than inside the row, so
    /// dismissing the actions sheet cannot take the picker with it. The value
    /// is WHICH ladder it is completing; nil is closed.
    @State private var snoozePickerKind: DeferralKind?

    /// #694: the mute durations are open in the sheet.
    @State private var choosingMute = false

    @Environment(\.appLocale) private var appLocale

    private let statuses = [
        ConversationStatus.new,
        ConversationStatus.open,
        ConversationStatus.waiting,
        ConversationStatus.closed,
    ]

    private var assigneeLabel: String {
        let name = controller.members
            .first { $0.user_id == detail.assigned_user_id }?
            .display_name
        guard let name, !name.isBlank else {
            return AppStrings.translate(appLocale, "thread.assignToEllipsis")
        }
        return AppStrings.translate(
            appLocale, "thread.assignedTo", ["name": name]
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                // #712: the sheet draws the conversation's one action list, in its order.
                // Close and reopen are the status pills; snooze, unsnooze and follow-up are
                // the deferral card; everything else is a row.
                ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                    blockView(block)
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 16)
            .padding(.bottom, 24)
        }
        .background(BrandColor.canvas)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private var statusSection: some View {
        VStack(alignment: .leading, spacing: 7) {
            SectionLabel(AppStrings.translate(appLocale, "thread.statusHeading"))
                .padding(.leading, 6)
            statusControl
        }
    }

    private var statusControl: some View {
        // #722: a move the server would refuse is not offered.
        let offered = statuses.filter { status in
            status == detail.status
                || detail.allowed_actions.allows(
                    ConversationAllowed.statusMove(from: detail.status, to: status)
                )
        }
        let options = offered.map { status in
            SegmentedOption(status, title: statusLabel(status, locale: appLocale))
        }
        return SegmentedControl(
            options: options,
            selected: detail.status,
            size: .compact,
            fill: false
        ) { next in
            if detail.status != next { controller.setStatus(next) }
            onDismiss()
        }
    }

    /// The conversation's one action list for this thread. The thread being open IS
    /// the read state, so leaving it unread is the one choice.
    private var actions: [RecordAction] {
        conversationActions(
            ConversationActionsInput(
                unread: false,
                closed: detail.status == ConversationStatus.closed,
                pinned: detail.pinned_at != nil,
                deferred: detail.snoozed_until.map { isSnoozed($0) } ?? false,
                muted: detail.muted == true,
                followed: detail.followed == true,
                spam: detail.is_spam,
                blocked: controller.blockedSender != nil,
                optOut: controller.threadOptedOut.map {
                    OptOutState(
                        optedOut: $0,
                        carrierEnforced: isCarrierEnforcedOptOut(controller.threadOptOutSource)
                    )
                },
                viewer: RecordViewer(canWrite: canWrite, canDelete: onDeleteConversation != nil),
                hasMembers: !controller.members.isEmpty,
                surface: ConversationSurface(
                    canOpen: false,
                    hasCatchUp: onCatchUp != nil,
                    hasNewTask: true
                ),
                allowedActions: detail.allowed_actions
            )
        )
    }

    private var blocks: [ConversationSheetBlock] {
        conversationSheetBlocks(actions)
    }

    @ViewBuilder
    private func blockView(_ block: ConversationSheetBlock) -> some View {
        switch block {
        case .status:
            statusSection
        case .deferral:
            snoozeCard
        case .rows(let rows):
            let isFirst = block == blocks.first
            VStack(spacing: 0) {
                if isFirst {
                    sheetRow(
                        AppStrings.translate(appLocale, "thread.findInThread"),
                        icon: "magnifyingglass", action: onFind
                    )
                }
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, action in
                    if isFirst || index > 0 { RowDivider() }
                    actionRow(action)
                }
            }
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
    }

    /// One row of the list. Pinned, followed and spam are STATES, drawn and named as
    /// such (#465): a trailing mark means state, and the label names the state.
    @ViewBuilder
    private func actionRow(_ action: RecordAction) -> some View {
        let label = AppStrings.translate(appLocale, action.labelKey)
        let symbol = recordActionSymbol(action.id)
        switch action.id {
        case ConversationActionId.markRead, ConversationActionId.markUnread:
            sheetRow(label, icon: symbol, action: onMarkUnread)
        case ConversationActionId.assign:
            sheetRow(assigneeLabel, icon: symbol, action: onAssign)
        case ConversationActionId.pin:
            toggleRow(label, icon: symbol, on: action.checked == true) {
                controller.toggleConversationPin()
                onDismiss()
            }
        case ConversationActionId.catchUp:
            sheetRow(label, icon: symbol) { onCatchUp?() }
        case ConversationActionId.newTask:
            sheetRow(label, icon: symbol, action: onNewTask)
        // #694: mute and follow are this member's own. Mute opens the durations in place
        // rather than a second sheet. #710: Mute reads like Snooze, so its row says what
        // it keeps and what it drops.
        case ConversationActionId.unmute:
            sheetRow(label, icon: symbol) {
                controller.unmute()
                onDismiss()
            }
        case ConversationActionId.mute:
            sheetRow(
                label,
                icon: symbol,
                supporting: AppStrings.translate(appLocale, "thread.muteHint")
            ) {
                choosingMute.toggle()
            }
            if choosingMute {
                ForEach(recordMuteChoices) { choice in
                    sheetRow(
                        AppStrings.translate(appLocale, choice.labelKey ?? choice.id),
                        icon: "clock"
                    ) {
                        controller.mute(choice.id)
                        onDismiss()
                    }
                }
            }
        case ConversationActionId.follow:
            toggleRow(label, icon: symbol, on: action.checked == true) {
                controller.setFollowed(detail.followed != true)
                onDismiss()
            }
        case ConversationActionId.spam:
            toggleRow(label, icon: symbol, on: action.checked == true) {
                controller.setSpam(!detail.is_spam)
                onDismiss()
            }
        // #696: a block sends this number's future texts and calls straight to spam.
        // Unblocking needs no confirmation: it only lets the next one through.
        case ConversationActionId.unblock:
            sheetRow(label, icon: symbol) {
                controller.unblockNumber()
                onDismiss()
            }
        case ConversationActionId.block:
            sheetRow(label, icon: symbol, action: onBlock)
        case ConversationActionId.delete:
            if let onDeleteConversation {
                sheetRow(label, icon: symbol, action: onDeleteConversation)
            }
        // #407: a STOP the customer sent is a CARRIER block, and only they can lift it.
        // So the row becomes a note, which the customer acts on, not an undo we cannot
        // honour.
        case ConversationActionId.carrierStop:
            sheetNote(label)
        case ConversationActionId.optIn:
            sheetRow(label, icon: symbol, action: onRevokeOptOut)
        case ConversationActionId.optOut:
            sheetRow(label, icon: symbol, action: onOptOut)
        default:
            EmptyView()
        }
    }

    /// #293 — "needs attention, but on Thursday".
    ///
    /// Its own card rather than a row in `actionsCard`, because deferring is a
    /// CHOICE (which "later") not a toggle, and four presets folded into that
    /// list would bury the actions that are one tap each.
    ///
    /// Chunking: at most four presets, and the ladder SHRINKS as the day goes —
    /// at 4pm there is no "This afternoon" to offer, so it is not offered. A
    /// disabled row is a worse answer than a shorter list. Once deferred the
    /// card collapses to a single "Bring back now", because at that point there
    /// is exactly one thing a person wants from it.
    @ViewBuilder
    private var snoozeCard: some View {
        let isFollowUp = detail.snooze_kind == DeferralKind.followUp.rawValue
        VStack(spacing: 0) {
            if let until = detail.snoozed_until, isSnoozed(until) {
                sheetNote(
                    snoozeReturnLabel(until, lead: .of(detail.snooze_kind), locale: appLocale)
                )
                RowDivider()
                sheetRow(
                    AppStrings.translate(
                        appLocale,
                        isFollowUp
                            ? "thread.cancelReminder"
                            : "thread.bringBackNow"
                    ),
                    icon: "alarm.slash"
                ) {
                    controller.unsnooze()
                    onDismiss()
                }
            } else {
                sheetNote(
                    AppStrings.translate(appLocale, "thread.snoozeUntil"),
                    hint: AppStrings.translate(appLocale, "thread.snoozeHint")
                )
                ForEach(snoozePresets(locale: appLocale)) { preset in
                    RowDivider()
                    sheetRow(preset.label, trailing: presetClock(preset.at)) {
                        controller.snooze(untilISO: snoozeInstantISO(preset.at))
                        onDismiss()
                    }
                }
                RowDivider()
                sheetRow(
                    AppStrings.translate(appLocale, "thread.pickADate"),
                    icon: "calendar"
                ) { snoozePickerKind = .snooze }

                // #293: a SECOND ladder, not a second label on the first.
                // "This afternoon" is a sensible time to pick a thread back up
                // and a meaningless time to chase a quote — one ladder for both
                // would put three useless options in front of whichever job you
                // were actually doing.
                sheetNote(
                    AppStrings.translate(appLocale, "thread.remindMeToChase")
                )
                ForEach(followUpPresets(locale: appLocale)) { preset in
                    RowDivider()
                    sheetRow(preset.label, trailing: presetClock(preset.at)) {
                        controller.snooze(
                            untilISO: snoozeInstantISO(preset.at),
                            kind: .followUp
                        )
                        onDismiss()
                    }
                }
                RowDivider()
                sheetRow(
                    AppStrings.translate(appLocale, "thread.pickADate"),
                    icon: "calendar"
                ) { snoozePickerKind = .followUp }
            }
        }
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .sheet(item: $snoozePickerKind) { kind in
            SnoozeDatePicker(kind: kind) { picked, note in
                snoozePickerKind = nil
                controller.snooze(
                    untilISO: snoozeInstantISO(picked),
                    note: note,
                    kind: kind
                )
                onDismiss()
            }
        }
    }

    private func presetClock(_ date: Date) -> String {
        TimestampFormat.clock(date)
    }

    /// A row that says something rather than doing something (#407).
    ///
    /// Deliberately NOT a disabled `sheetRow`: a greyed-out row still reads as
    /// an action somebody could earn, and the whole point here is that this one
    /// is not ours to take at all. Same metrics as its tappable sibling so the
    /// sheet keeps its rhythm; muted, smaller and wrapping so it never reads as
    /// pressable.
    ///
    /// #710: `hint` is a second, quieter line saying what the section does.
    private func sheetNote(_ text: String, hint: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(text)
                .font(.golos(11.5))
                .foregroundStyle(BrandColor.muted500)
            if let hint {
                Text(hint)
                    .font(.golos(11))
                    .foregroundStyle(BrandColor.muted500)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 15)
        .padding(.vertical, 13)
    }

    /// #465: these rows were text-only, so assign, pin and spam all read as one
    /// undifferentiated list. The icon is the fastest way to find the row you
    /// came for. `icon` is optional because the snooze presets are a list of
    /// times, where eight identical clock glyphs would be noise, not help.
    private func sheetRow(
        _ label: String,
        icon: String? = nil,
        trailing: String? = nil,
        supporting: String? = nil,
        action: @escaping @MainActor () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                if let icon {
                    Image(systemName: icon)
                        .font(.scaled(IconSize.standard, weight: .regular))
                        .foregroundStyle(BrandColor.muted500)
                        .frame(width: 20, alignment: .leading)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(label)
                        .font(.golos(13.5, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                    if let supporting {
                        Text(supporting)
                            .font(.golos(11))
                            .foregroundStyle(BrandColor.muted500)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let trailing {
                    Text(trailing)
                        .font(.golos(11.5))
                        .foregroundStyle(BrandColor.muted500)
                }
            }
            .padding(.horizontal, 15)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func toggleRow(
        _ label: String,
        icon: String? = nil,
        on: Bool,
        action: @escaping @MainActor () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                if let icon {
                    Image(systemName: icon)
                        .font(.scaled(IconSize.standard, weight: .regular))
                        .foregroundStyle(on ? BrandColor.olive : BrandColor.muted500)
                        .frame(width: 20, alignment: .leading)
                }
                Text(label)
                    .font(.golos(13.5, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                Spacer()
                // #465: the box is drawn in BOTH states. A bare checkmark that
                // appears only when on leaves an unchecked row pixel-identical
                // to the plain action rows around it, which is the complaint.
                Image(systemName: on ? "checkmark.square.fill" : "square")
                    .font(.scaled(IconSize.standard, weight: .regular))
                    .foregroundStyle(on ? BrandColor.olive : BrandColor.muted400)
            }
            .padding(.horizontal, 15)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
