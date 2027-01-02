import SwiftUI

/// D262: what needs this member today, as one list. A few show, so what the rest
/// of the page says is in view without scrolling.
struct NeedsYouList: View {
    let needs: [NeedRow]
    /// Customers waiting beyond the ones the server sent.
    let notSent: Int
    let emptyTitle: String
    let actions: ForYouActions

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    private var shown: [NeedRow] { showsAll ? needs : NeedsYou.first(needs) }

    var body: some View {
        PaperCard {
            if needs.isEmpty {
                EmptyState(
                    title: emptyTitle,
                    description: text("inbox.forYouNewLeadsHere"),
                    systemImage: "checkmark.circle",
                    size: .panel
                )
            } else {
                ForEach(Array(shown.enumerated()), id: \.element.key) { index, need in
                    if index > 0 { RowDivider() }
                    row(need)
                }
                if shown.count < needs.count {
                    ShowAllRow(count: needs.count + notSent) { showsAll = true }
                } else if notSent > 0 {
                    SeeAllRow(label: text("inbox.forYouMoreInInbox", ["count": String(notSent)]), onPress: actions.openUnanswered)
                }
            }
        }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    @ViewBuilder
    private func row(_ need: NeedRow) -> some View {
        switch need {
        case .textAlert(let alert): textAlertRow(alert)
        case .visit(let task), .work(let task):
            TaskQueueRow(
                task: task,
                onDone: finishing(task, actions.completeTask),
                onOpen: { actions.openTask(task.task_id) }
            )
        case .reminder(let reminder): reminderRow(reminder)
        case .waiting(let customer): waitingRow(customer)
        }
    }

    private func textAlertRow(_ alert: ForYouTextAlert) -> some View {
        let (symbol, words, color) = switch alert.kind {
        case "opt_out_hint": ("text.bubble", "inbox.forYouOptOutHint", BrandColor.overdueAmber)
        case "not_told": ("ellipsis.bubble", "inbox.forYouNotTold", BrandColor.overdueAmber)
        case "not_told_opted_out": ("bubble.left.and.exclamationmark.bubble.right", "inbox.forYouNotToldOptedOut", BrandColor.overdueAmber)
        default: ("exclamationmark.bubble", "inbox.forYouTextFailed", BrandColor.destructive)
        }
        return PersonRow(
            name: alert.contact.name,
            phone: alert.contact.phone_e164.isBlank ? nil : alert.contact.phone_e164,
            detail: plainText(text(words)),
            detailColor: color,
            sign: RowSign(symbol: symbol, color: color),
            onOpen: { actions.openConversation(alert.conversation_id) }
        )
    }

    /// Somebody they asked to be reminded about. The tick is for when it is dealt with some other way.
    private func reminderRow(_ reminder: ForYouFollowUp) -> some View {
        let name = menuRowName(reminder.contact?.name, reminder.contact?.phone_e164) ?? text("inbox.forYouUnknownCaller")
        return TickRow(
            title: name,
            tick: RowTick(says: text("inbox.forYouFinishReminder", ["name": name])) { actions.finishReminder(reminder) },
            onOpen: { actions.openConversation(reminder.conversation_id) },
            details: { RowDetail(text: reason(reminder), symbol: "bell.badge") }
        )
    }

    /// What they wrote down, which three days later is the only thing that says what to do.
    private func reason(_ reminder: ForYouFollowUp) -> TimedText {
        if let note = reminder.note, !note.isBlank { return plainText(note) }
        return timedText(locale: appLocale) { time in
            text("inbox.forYouWhyNoReply", ["when": time(reminder.last_message_at)])
        }
    }

    private func waitingRow(_ customer: WaitingCustomer) -> some View {
        let sign: RowSign? = badSign(customer).map { RowSign(symbol: $0, color: BrandColor.destructive) }
        return PersonRow(
            name: customer.contact?.name,
            phone: customer.contact?.phone_e164,
            detail: plainText(whyTheyWait(customer)),
            detailColor: sign == nil ? BrandColor.muted600 : BrandColor.destructive,
            at: customer.at,
            chip: chip(customer),
            sign: sign,
            onOpen: { actions.openConversation(customer.conversationId) }
        )
    }

    private func chip(_ customer: WaitingCustomer) -> DsChip? {
        if let name = customer.offToday {
            // The first name alone, so the customer's own name keeps its room.
            let first = name.split(separator: " ").first.map(String.init) ?? text("settingsMore.aTeammateCapital")
            return quietChip(text("inbox.forYouOff", ["name": first]))
        }
        if customer.isNew { return DsChip(text: text("inbox.forYouNewLead")) }
        guard customer.isUntaken else { return nil }
        return quietChip(text("thread.unassigned"))
    }

    private func quietChip(_ says: String) -> DsChip {
        DsChip(text: says, container: BrandColor.inset, content: BrandColor.muted700)
    }

    private func whyTheyWait(_ customer: WaitingCustomer) -> String {
        if let missed = customer.missed {
            return missed.voicemail ? text("thread.sysLeftVoicemail") : text("thread.sysMissedCall")
        }
        if customer.said?.failed == true { return text("inbox.forYouTextFailed") }
        return messagePreview(customer.said, locale: appLocale)
    }

    /// A call nobody took, or a text they never got, so it isn't their turn.
    private func badSign(_ customer: WaitingCustomer) -> String? {
        if let missed = customer.missed { return missed.voicemail ? "recordingtape" : "phone.down" }
        return customer.said?.failed == true ? "exclamationmark.bubble" : nil
    }
}

private extension NeedRow {
    /// A task and a conversation can share an id.
    var key: String { "\(kind.rawValue) \(id)" }
}
