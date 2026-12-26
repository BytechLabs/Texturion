import Foundation

/// One row of the list at the top of For you.
enum NeedRow: Need {
    case textAlert(ForYouTextAlert)
    case work(ForYouTask)
    case reminder(ForYouFollowUp)
    case waiting(WaitingCustomer)

    var kind: NeedKind {
        switch self {
        case .textAlert: return .textAlert
        case .work: return .task
        case .reminder: return .reminder
        case .waiting: return .waiting
        }
    }

    var id: String {
        switch self {
        case .textAlert(let alert): return alert.conversation_id
        case .work(let task): return task.task_id
        case .reminder(let reminder): return reminder.conversation_id
        case .waiting(let customer): return customer.conversationId
        }
    }

    var at: String? {
        if case .waiting(let customer) = self { return customer.at }
        return nil
    }

    var late: Bool {
        if case .waiting(let customer) = self { return customer.late }
        return false
    }
}

/// A customer nobody has answered: this member's, or nobody's yet.
struct WaitingCustomer {
    let conversationId: String
    let at: String
    let late: Bool
    let isNew: Bool
    let contact: ContactSummary?
    let said: ConversationSnippet?
}

extension ForYouTask {
    /// Late, today, or to sort out. A visit only a teammate is going to is theirs.
    func isForToday(_ now: Date) -> Bool {
        if calendar_hold == true { return true }
        guard teammate_visit == nil,
              let when = taskWhen(scheduledAt: scheduled_at, dueOn: due_on, dueAt: due_at, now: now)
        else { return false }
        return when.day <= taskDateKey(now)
    }
}

extension ForYou {
    /// D247: everything that needs this member today, in the order to deal with it.
    func needsYou(now: Date) -> [NeedRow] {
        var rows: [NeedRow] = text_alerts.map { .textAlert($0) }
        rows += my_tasks.filter { $0.isForToday(now) }.map { .work($0) }
        rows += follow_ups.map { .reminder($0) }
        for row in waiting_on_you {
            rows.append(.waiting(WaitingCustomer(
                conversationId: row.conversation_id, at: row.last_message_at, late: row.has_overdue_task,
                isNew: row.status == "new", contact: row.contact, said: row.last_message
            )))
        }
        for row in triage?.conversations ?? [] {
            rows.append(.waiting(WaitingCustomer(
                conversationId: row.conversation_id, at: row.last_message_at, late: false,
                isNew: row.status == "new", contact: row.contact, said: row.last_message
            )))
        }
        return NeedsYou.inOrder(rows)
    }

    /// Customers waiting that the server counted and did not send: it sends twenty of each (#306).
    var waitingNotSent: Int {
        guard let totals else { return 0 }
        return max(0, totals.waiting_on_you - waiting_on_you.count)
            + max(0, totals.triage_conversations - (triage?.conversations.count ?? 0))
    }
}
