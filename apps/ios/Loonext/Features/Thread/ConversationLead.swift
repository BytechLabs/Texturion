import Foundation

// What the line under a customer's name says (D245): the one thing in this
// conversation that needs somebody now or, when nothing does, what comes next.
//
// Ported from packages/shared/src/conversation-lead.ts. ConversationLeadTests runs
// the same cases as the website and Android.

/// How long after today's work was to start the question turns from "on my way" to "is it done".
private let workUnderWay: TimeInterval = 30 * 60

/// About how many lines of a conversation a phone shows.
let linesInSight = 26

/// About how many lines a text or note takes up on a phone, with its photo and the space around it.
func linesOf(_ body: String, hasMedia: Bool) -> Int {
    2 + (body.count + 31) / 32 + (hasMedia ? 8 : 0)
}

/// Most pressing first.
enum LeadKind: String, Codable, CaseIterable, Sendable {
    case disputed, today, undelivered, picked
    case toBook = "to_book"
    case toBill = "to_bill"
    case owed, overdue, note, paid, draft, unanswered, offered, next, asked, sent

    /// It can wait: said with no colour and no button.
    var isQuiet: Bool { self == .offered || self == .next || self == .asked || self == .sent }
}

struct Lead: Codable, Equatable, Sendable {
    let kind: LeadKind
    /// The payment, quote, task or note it is about.
    let id: String
    /// Only for today's work: whether it should have begun by now.
    var under_way: Bool?
}

struct LeadFacts: Codable, Sendable {
    let now: String
    /// The last time this person had the conversation open before now. Nil when they never did.
    let seen_until: String?
    let payments: [LeadPayment]
    let quotes: [LeadQuote]
    /// The open ones, soonest first.
    let tasks: [LeadTask]
    /// The newest note somebody else wrote.
    let note: LeadNote?
    /// Times they were texted for a visit (D277), while the task still waits for one.
    var offers: [LeadOffer]? = nil
}

struct LeadPayment: Codable, Sendable {
    let id: String
    let state: String
    let paid_at: String?
    /// Still owed, and long enough that a reminder is allowed or was sent.
    let late: Bool
    /// The text that asked for it never arrived.
    let undelivered: Bool
}

struct LeadQuote: Codable, Sendable {
    let id: String
    let status: String
    /// They said yes, and the work has no day and no times offered for it.
    let to_book: Bool
    /// The work is done, and nobody has asked for all of its money.
    let to_bill: Bool
    let can_send: Bool
    let can_remind: Bool
    /// The text with it never arrived.
    let undelivered: Bool
}

struct LeadTask: Codable, Sendable {
    let id: String
    /// Booked or due today, and the time when it has one.
    let today: Bool
    let today_at: String?
    let overdue: Bool
}

struct LeadOffer: Codable, Sendable {
    let task_id: String
    /// They answered with one that couldn't be booked by itself.
    let picked: Bool
}

struct LeadNote: Codable, Sendable {
    let id: String
    let created_at: String
    /// About how many lines of a phone's screen came after it.
    let lines_since: Int
}

/// The most pressing thing, then what comes next. Nil when no money and no task is open.
func conversationLead(_ facts: LeadFacts) -> Lead? {
    for kind in LeadKind.allCases {
        guard let id = leadId(kind, facts) else { continue }
        guard kind == .today else { return Lead(kind: kind, id: id) }
        let startsAt = facts.tasks.first { $0.id == id }?.today_at
        return Lead(kind: kind, id: id, under_way: isUnderWay(startsAt, now: facts.now))
    }
    return nil
}

private func leadId(_ kind: LeadKind, _ facts: LeadFacts) -> String? {
    switch kind {
    case .disputed: return facts.payments.first { $0.state == "disputed" }?.id
    case .today: return facts.tasks.first { $0.today }?.id
    // They were never asked, whatever else the quote or the payment says.
    case .undelivered:
        return facts.payments.first { $0.undelivered }?.id ?? facts.quotes.first { $0.undelivered }?.id
    case .picked: return facts.offers?.first { $0.picked }?.task_id
    case .toBook: return facts.quotes.first { $0.to_book }?.id
    case .toBill: return facts.quotes.first { $0.to_bill }?.id
    case .owed: return facts.payments.first { $0.late }?.id
    case .overdue: return facts.tasks.first { $0.overdue }?.id
    case .note:
        guard let note = facts.note, note.lines_since >= linesInSight,
              isAfter(note.created_at, facts.seen_until)
        else { return nil }
        return note.id
    case .paid:
        return facts.payments.first { $0.state == "paid" && isAfter($0.paid_at, facts.seen_until) }?.id
    case .draft: return facts.quotes.first { $0.status == "draft" && $0.can_send }?.id
    case .unanswered: return facts.quotes.first { $0.can_remind }?.id
    case .offered: return facts.offers?.first { !$0.picked }?.task_id
    case .next: return facts.tasks.first?.id
    case .asked: return facts.payments.first { $0.state == "requested" }?.id
    case .sent: return facts.quotes.first { $0.status == "sent" || $0.status == "viewed" }?.id
    }
}

private func isAfter(_ at: String?, _ than: String?) -> Bool {
    guard let moment = parseWireTimestamp(at) else { return false }
    guard let before = parseWireTimestamp(than) else { return true }
    return moment > before
}

private func isUnderWay(_ startsAt: String?, now: String) -> Bool {
    guard let start = parseWireTimestamp(startsAt), let moment = parseWireTimestamp(now) else { return false }
    return moment.timeIntervalSince(start) >= workUnderWay
}
