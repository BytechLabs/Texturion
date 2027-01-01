import SwiftUI

/// #233 — everything the workspace has queued, in one place.
///
/// The issue asks for this "so nobody is surprised", and that phrasing is the
/// whole brief. A crew shares one inbox: the owner writing six follow-ups on a
/// Sunday night is invisible to the tech who answers the same customer on
/// Monday morning, and the tech finds out when the customer replies to a
/// message they never saw.
///
/// Design notes, and the principles behind them:
///
/// - **Chunking.** Held rows lift to the top. A held message is the only kind
///   that needs a decision, and mixed into a chronological list it reads as one
///   more thing that is going fine.
/// - **Zen of Clarity.** Who, when, and the words. The reason is the only
///   second line, and only when there is one.
/// - **No ethical friction.** Cancelling something that has not gone is
///   reversible in the only sense that counts, so it is one tap.
///
/// Rows deliberately do NOT offer editing: a body worth rewriting is worth
/// rewriting in the thread it belongs to, where the conversation above it is
/// visible.
///
/// Mirrors apps/web/src/components/scheduled/scheduled-view.tsx and the Android
/// ScheduledSheet.kt.
@MainActor
struct ScheduledList: View {
    let rows: [ScheduledMessage]
    let loadState: LoadState<Void>
    let onRetry: @MainActor () -> Void
    let onOpenConversation: @MainActor (String) -> Void
    let onCancel: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    private var held: [ScheduledMessage] { rows.filter(\.isHeld) }
    private var pending: [ScheduledMessage] { rows.filter { !$0.isHeld } }

    var body: some View {
        Group {
            if rows.isEmpty {
                switch loadState {
                case .loading:
                    ListSkeleton(rows: 4, lines: 2)
                case .failed(let message):
                    LoadError(message: message, onRetry: onRetry)
                case .ready:
                    EmptyState(
                        title: AppStrings.translate(appLocale, "inbox.scheduledEmptyTitle"),
                        description: ScheduledSend.copyLine(
                            "nothing_scheduled", locale: appLocale
                        ),
                        systemImage: "calendar.badge.clock",
                        fill: true
                    )
                }
            } else {
                List {
                    if !held.isEmpty {
                        Section(
                            heading: AppStrings.translate(appLocale, "inbox.scheduledNeedsYou")
                        ) {
                            ForEach(held) { row in
                                ScheduledSheetRow(row: row, onCancel: onCancel) {
                                    onOpenConversation(row.conversation_id)
                                }
                            }
                        }
                    }
                    if !pending.isEmpty {
                        Section(
                            heading: AppStrings.translate(appLocale, "inbox.scheduledGoingOut")
                        ) {
                            ForEach(pending) { row in
                                ScheduledSheetRow(row: row, onCancel: onCancel) {
                                    onOpenConversation(row.conversation_id)
                                }
                            }
                        }
                    }
                }
                .scrollContentBackground(.hidden)
            }
        }
        .background(BrandColor.canvas)
    }
}

@MainActor
private struct ScheduledSheetRow: View {
    let row: ScheduledMessage
    let onCancel: @MainActor (String) -> Void
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var recipient: some View {
        Text(scheduledRecipient(row, appLocale))
            .font(.golos(14, weight: .medium))
            .foregroundStyle(BrandColor.ink)
            .lineLimit(1)
    }

    // D317: one nobody sent only waits for somebody to send it, in the conversation where all of it can be read.
    private var ink: Color { row.isHeld && !row.isUnasked ? NoteAmber.ink : BrandColor.muted500 }

    private var when: some View {
        Text(sendAtOf(row, locale: appLocale).capitalizedFirst)
            .font(.golos(11))
            .monospacedDigit()
            .foregroundStyle(BrandColor.muted500)
    }

    var body: some View {
        // The thread, not a detail screen. A queued text only makes sense
        // beside what the customer last said, and that is one tap away.
        Button(action: onOpen) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: row.sign)
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(ink)
                    .padding(.top, 2)

                VStack(alignment: .leading, spacing: 2) {
                    // A long time goes under the name rather than cutting the name short.
                    ViewThatFits(in: .horizontal) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            recipient
                            Spacer(minLength: 0)
                            when.lineLimit(1)
                        }
                        VStack(alignment: .leading, spacing: 2) {
                            recipient
                            when
                        }
                    }
                    Text([row.body, scheduledMediaLabel(row, locale: appLocale) ?? ""].filter { !$0.isEmpty }.joined(separator: ", "))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted500)
                        .lineLimit(1)
                    if row.isHeld {
                        Text(scheduledWords(row, locale: appLocale))
                            .font(.golos(11))
                            .foregroundStyle(ink)
                    }
                }
            }
            // The whole row opens, its empty part included.
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        // #712: the scheduled text's one action list. The swipe's Cancel and the
        // long-press menu both run it.
        .recordContextMenu(
            scheduledActions(allowedActions: row.allowed_actions),
            exactTime: TimestampFormat.exact(row.send_at, locale: appLocale)
        ) { actionId, _ in
            switch actionId {
            case ScheduledActionId.open:
                Haptics.tap()
                onOpen()
            case ScheduledActionId.cancel:
                Haptics.tap()
                onCancel(row.id)
            default:
                break
            }
        }
        .swipeActions(edge: .trailing) {
            // #722: no cancel where the server will not take it.
            if row.allowed_actions.allows("cancel") {
                Button(
                    AppStrings.translate(appLocale, "common.cancel"),
                    role: .destructive
                ) { onCancel(row.id) }
            }
        }
    }
}

/// Who this text is going to.
///
/// The list route embeds the contact, because the workspace view is a list of
/// texts to DIFFERENT people and a list of bodies with no names is the surprise
/// #233 asks us to prevent rather than the answer to it.
func scheduledRecipient(_ row: ScheduledMessage, _ locale: String? = nil) -> String {
    guard let contact = row.conversations?.contacts else {
        return AppStrings.translate(locale, "inbox.scheduledThisConversation")
    }
    let name = contact.name?.trimmingCharacters(in: .whitespaces) ?? ""
    return name.isEmpty ? formatPhone(contact.phone_e164) : name
}
