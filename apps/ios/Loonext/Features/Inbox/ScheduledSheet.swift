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
struct ScheduledSheet: View {
    let rows: [ScheduledMessage]
    let loadState: LoadState<Void>
    let onRetry: @MainActor () -> Void
    let onOpenConversation: @MainActor (String) -> Void
    let onCancel: @MainActor (String) -> Void
    var lineMenu: PhoneLineMenu? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    private var held: [ScheduledMessage] { rows.filter(\.isHeld) }
    private var pending: [ScheduledMessage] { rows.filter { !$0.isHeld } }

    var body: some View {
        NavigationStack {
            Group {
                if rows.isEmpty {
                    switch loadState {
                    case .loading:
                        ProgressView()
                            .accessibilityLabel(AppStrings.translate(appLocale, "common.loading"))
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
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
                                        dismiss()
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
                                        dismiss()
                                        onOpenConversation(row.conversation_id)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                lineMenu
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 18)
                    .background(BrandColor.canvas)
            }
            .navigationTitle(AppStrings.translate(appLocale, "inbox.scheduledTitle"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction(placement: .confirmationAction) {
                    Button(AppStrings.translate(appLocale, "inbox.done")) { dismiss() }
                }
            }
        }
    }
}

@MainActor
private struct ScheduledSheetRow: View {
    let row: ScheduledMessage
    let onCancel: @MainActor (String) -> Void
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        // The thread, not a detail screen. A queued text only makes sense
        // beside what the customer last said, and that is one tap away.
        Button(action: onOpen) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: row.isHeld ? "exclamationmark.triangle" : "clock")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(row.isHeld ? NoteAmber.ink : BrandColor.muted500)
                    .padding(.top, 2)

                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(scheduledRecipient(row, appLocale))
                            .font(.golos(14, weight: .medium))
                            .foregroundStyle(BrandColor.ink)
                            .lineLimit(1)
                            .phoneNumberCopyOnHold((row.conversations?.contacts).flatMap { contact in
                                (contact.name?.trimmingCharacters(in: .whitespaces) ?? "").isEmpty ? contact.phone_e164 : nil
                            })
                        Spacer(minLength: 0)
                        Text(
                            row.isHeld
                                ? AppStrings.translate(
                                    appLocale, "inbox.scheduledWaiting"
                                )
                                : sendAtOf(row, locale: appLocale)
                        )
                            .font(.golos(11))
                            .monospacedDigit()
                            .foregroundStyle(row.isHeld ? NoteAmber.ink : BrandColor.muted500)
                    }
                    Text([row.body, scheduledMediaLabel(row) ?? ""].filter { !$0.isEmpty }.joined(separator: ", "))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted500)
                        .lineLimit(1)
                    // The reason, in the API's own words. Not paraphrased per
                    // surface: two surfaces paraphrasing one sentence is how
                    // they end up disagreeing about why a text did not go.
                    // #228: the key where this build has words for it, the
                    // stored English otherwise.
                    if row.isHeld,
                       let reason = ScheduledSend.holdText(
                           reasonKey: row.held_reason_key,
                           storedEnglish: row.held_reason,
                           locale: appLocale
                       ),
                       !reason.isEmpty {
                        Text(reason)
                            .font(.golos(11))
                            .foregroundStyle(NoteAmber.ink)
                    } else if !row.isHeld {
                        Text(ScheduledSend.clockProvenance(row.rung, locale: appLocale))
                            .font(.golos(11))
                            .foregroundStyle(BrandColor.muted500)
                    }
                }
            }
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
