import Foundation

/// One row of the list at the top of For you.
enum NeedRow: Need {
    case dispute(ForYouDispute)
    case textAlert(ForYouTextAlert)
    case visit(ForYouTask)
    case work(ForYouTask)
    case reminder(ForYouFollowUp)
    case waiting(WaitingCustomer)

    var kind: NeedKind {
        switch self {
        case .dispute, .textAlert: return .textAlert
        case .visit: return .visit
        case .work: return .task
        case .reminder: return .reminder
        case .waiting(let customer): return customer.isNew ? .lead : .waiting
        }
    }

    var id: String {
        switch self {
        case .dispute(let dispute): return dispute.conversation_id
        case .textAlert(let alert): return alert.conversation_id
        case .visit(let task), .work(let task): return task.task_id
        case .reminder(let reminder): return reminder.conversation_id
        case .waiting(let customer): return customer.conversationId
        }
    }

    var at: String? {
        switch self {
        case .visit(let task): return task.scheduled_at
        case .waiting(let customer): return customer.at
        default: return nil
        }
    }
}

/// A customer nobody has answered: this member's, or nobody's yet.
struct WaitingCustomer {
    let conversationId: String
    let at: String
    let isNew: Bool
    let contact: ContactSummary?
    let said: ConversationSnippet?
    /// The call nobody took or returned, when that is why they wait.
    let missed: ForYouMissedCall?
    /// Nobody has this customer yet, and there is a crew to take them.
    var isUntaken = false
    /// Whose customer this is, when that person is off today. Blank without a name.
    var offToday: String?

    /// The call nobody took, the text they never got, the time they picked for a visit, or the last thing they wrote.
    func why(picked: VisitOffer?, clock: TaskClock, locale: String?) -> String {
        if let missed {
            return AppStrings.translate(locale, missed.voicemail ? "thread.sysLeftVoicemail" : "thread.sysMissedCall")
        }
        if said?.failed == true { return AppStrings.translate(locale, "inbox.forYouTextFailed") }
        guard let picked else { return messagePreview(said, locale: locale) }
        return AppStrings.translate(locale, "inbox.forYouNotBooked", ["picked": picked.line(clock: clock, locale: locale)])
    }
}

extension ForYouTask {
    /// Late, today, or to sort out. A visit only a teammate is going to is theirs.
    func isForToday(_ clock: TaskClock) -> Bool {
        if calendar_hold == true { return true }
        guard teammate_visit == nil,
              let when = taskWhen(scheduledAt: scheduled_at, dueOn: due_on, dueAt: due_at, clock: clock)
        else { return false }
        return when.day <= clock.today
    }

    /// Booked for today, so somebody is expected.
    func isVisitToday(_ clock: TaskClock) -> Bool {
        guard calendar_hold != true, teammate_visit == nil,
              let when = taskWhen(scheduledAt: scheduled_at, dueOn: due_on, dueAt: due_at, clock: clock)
        else { return false }
        return when.booked && when.day == clock.today
    }
}

extension ForYou {
    /// D262: everything that needs this member today, in the order to deal with it.
    func needsYou(_ clock: TaskClock) -> [NeedRow] {
        // First, because it has a day after which the money is gone.
        var rows: [NeedRow] = disputes.map { .dispute($0) }
        rows += (text_alerts + notTold).map { .textAlert($0) }
        rows += my_tasks.filter { $0.isForToday(clock) }.map { $0.isVisitToday(clock) ? .visit($0) : .work($0) }
        rows += follow_ups.map { .reminder($0) }
        for row in waiting_on_you {
            rows.append(.waiting(WaitingCustomer(
                conversationId: row.conversation_id, at: row.missed_call?.at ?? row.last_message_at,
                isNew: row.status == "new", contact: row.contact, said: row.last_message, missed: row.missed_call
            )))
        }
        for row in covering ?? [] {
            rows.append(.waiting(WaitingCustomer(
                conversationId: row.conversation_id, at: row.missed_call?.at ?? row.last_message_at,
                isNew: row.status == "new", contact: row.contact, said: row.last_message, missed: row.missed_call,
                offToday: row.assignee_name ?? ""
            )))
        }
        for row in triage?.conversations ?? [] {
            rows.append(.waiting(WaitingCustomer(
                conversationId: row.conversation_id, at: row.missed_call?.at ?? row.last_message_at,
                isNew: row.status == "new", contact: row.contact, said: row.last_message, missed: row.missed_call,
                isUntaken: has_teammates == true
            )))
        }
        return NeedsYou.inOrder(rows)
    }

    private var notTold: [ForYouTextAlert] {
        not_told.map {
            let contact = ContactSummary(id: "", name: $0.recipient, phone_e164: $0.phone_e164 ?? "")
            return ForYouTextAlert(conversation_id: $0.conversation_id, kind: $0.opted_out == true ? "not_told_opted_out" : "not_told", contact: contact)
        }
    }

    /// Customers waiting that the server counted and did not send: it sends twenty of each (#306).
    var waitingNotSent: Int {
        guard let totals else { return 0 }
        return max(0, totals.waiting_on_you - waiting_on_you.count)
            + max(0, (totals.covering ?? 0) - (covering ?? []).count)
            + max(0, totals.triage_conversations - (triage?.conversations.count ?? 0))
    }
}
