import SwiftUI

/// D262: what needs this member today, as one list. A few show, so what the rest
/// of the page says is in view without scrolling.
struct NeedsYouList: View {
    let needs: [NeedRow]
    /// The time a customer picked that nobody has booked, by their conversation.
    let picked: [String: VisitOffer]
    /// Customers waiting beyond the ones the server sent.
    let notSent: Int
    let emptyTitle: String
    let actions: ForYouActions

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone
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
        case .dispute(let dispute): disputeRow(dispute)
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

    private func disputeRow(_ dispute: ForYouDispute) -> some View {
        let amount = MoneyTotal(currency: dispute.currency, amount_cents: dispute.amount_cents).label(locale: appLocale)
        let day = answerDay(dispute.answer_by, locale: appLocale) ?? ""
        return PersonRow(
            name: dispute.contact.name,
            phone: dispute.contact.phone_e164.isBlank ? nil : dispute.contact.phone_e164,
            detail: plainText(text("inbox.forYouDispute", ["amount": amount, "date": day])),
            detailColor: BrandColor.overdueAmber,
            sign: RowSign(symbol: "exclamationmark.triangle", color: BrandColor.overdueAmber),
            onOpen: { actions.openConversation(dispute.conversation_id) }
        )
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
        let offer = picked[customer.conversationId]
        let bad = badSign(customer).map { RowSign(symbol: $0, color: BrandColor.destructive) }
        return PersonRow(
            name: customer.contact?.name,
            phone: customer.contact?.phone_e164,
            detail: plainText(customer.why(
                picked: offer, clock: TaskClock(in: workspaceZone), locale: appLocale
            )),
            detailColor: bad == nil ? BrandColor.muted600 : BrandColor.destructive,
            at: customer.at,
            chip: chip(customer, hasPicked: offer != nil && bad == nil),
            sign: bad ?? (offer == nil ? nil : RowSign(symbol: "calendar.badge.clock")),
            onOpen: { actions.openConversation(customer.conversationId) }
        )
    }

    /// Whose conversation it is says nothing beside a visit, where it would read as if nobody had the visit.
    private func chip(_ customer: WaitingCustomer, hasPicked: Bool) -> DsChip? {
        if let name = customer.offToday {
            // The first name alone, so the customer's own name keeps its room.
            let first = name.split(separator: " ").first.map(String.init) ?? text("settingsMore.aTeammateCapital")
            return quietChip(text("inbox.forYouOff", ["name": first]))
        }
        if customer.isNew { return DsChip(text: text("inbox.forYouNewLead")) }
        guard customer.isUntaken, !hasPicked else { return nil }
        return quietChip(text("thread.unassigned"))
    }

    private func quietChip(_ says: String) -> DsChip {
        DsChip(text: says, container: BrandColor.inset, content: BrandColor.muted700)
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
