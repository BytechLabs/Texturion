import Foundation

/// Nothing has come of it yet, and the money behind the line under the name says so.
private let stillOpen: Set<String> = ["payment_requested", "quote_sent"]

/// Taking something back leaves the line there was before it.
private let takesBack: Set<String> = [
    "quote_acceptance_reverted", "message_undone", "tag_removed", "spam_unmarked",
]

/// What a line is about, when several lines can be about one thing.
private func subject(of event: ConversationEvent) -> String? {
    if event.type == "assigned" || event.type == "status_changed" { return event.type }
    let key: String
    switch event.type.prefix(while: { $0 != "_" }) {
    case "spam": return "spam"
    case "payment": key = "payment_request_id"
    case "quote": key = "quote_id"
    case "task": key = "task_id"
    case "tag": key = "tag_id"
    case "message": key = "message_id"
    default: return nil
    }
    return event.payload[key]?.stringValue.map { "\(key):\($0)" }
}

/// One line per thing, with the latest that happened to it (D243, D245): each
/// payment, quote, task, tag and finished text, who has the conversation, and
/// whether it is open. Something done and taken back leaves no line. While somebody
/// still owes it or hasn't answered it, the money says so, and this says nothing.
/// `fold-events.ts` and `Timeline.kt` fold the same way.
func foldEvents(_ events: [ConversationEvent]) -> [ConversationEvent] {
    var histories: [String: [ConversationEvent]] = [:]
    for event in events.sorted(by: { $0.created_at < $1.created_at }) {
        guard let about = subject(of: event) else { continue }
        var history = histories[about] ?? []
        let undone = event.payload["reopened"]?.boolValue == true || takesBack.contains(event.type)
        if event.type == "assigned", event.payload["to"]?.stringValue == nil {
            // Nobody has it, whoever had it before.
            history = []
        } else if event.type == "task_assigned", event.payload["to_user_id"]?.stringValue == nil {
            history.removeAll { $0.type == "task_assigned" }
        } else if undone, !history.isEmpty {
            history.removeLast()
        } else {
            history.append(event)
        }
        histories[about] = history
    }
    let shown = Set(histories.values.compactMap(\.last).filter { !stillOpen.contains($0.type) }.map(\.id))
    return events.filter { subject(of: $0) == nil || shown.contains($0.id) }
}

/// What sits among the texts: the calls, and a file of theirs that could not be kept.
private let amongTheTexts: Set<String> = ["call_completed", "media_refused"]

/// The events drawn among the texts. A call that ended in a voicemail is only the voicemail.
func eventsAmongTexts(_ events: [ConversationEvent]) -> [ConversationEvent] {
    func kind(_ event: ConversationEvent) -> String? { event.payload["kind"]?.stringValue }
    func session(_ event: ConversationEvent) -> String? { event.payload["call_session_id"]?.stringValue }
    let voicemails = Set(events.filter { kind($0) == "voicemail" }.map(session))
    return events.filter { event in
        guard amongTheTexts.contains(event.type) else { return false }
        let becameVoicemail = kind(event) == nil && event.payload["outcome"]?.stringValue == "voicemail"
        return !(becameVoicemail && voicemails.contains(session(event)))
    }
}

/// What the conversation already shows, or what says nothing on its own.
private let toldElsewhere: Set<String> = ["call_completed", "missed_call", "note_attachment_added"]

/// What happened in a conversation that nobody said, newest first: behind "What happened" (D245).
func whatHappened(_ events: [ConversationEvent]) -> [ConversationEvent] {
    let shown = Set(eventsAmongTexts(events).map(\.id))
    return foldEvents(events.filter { !shown.contains($0.id) && !toldElsewhere.contains($0.type) })
        .sorted { $0.created_at > $1.created_at }
}

func foldTapbacks(_ messages: [Message]) -> (messages: [Message], reactions: [String: String]) {
    let loaded = Set(messages.map(\.id))
    var reactions: [String: String] = [:]
    var folded = Set<String>()
    let ordered = messages.filter { $0.reaction_to_message_id != nil }.sorted {
        ($0.created_at, $0.id) < ($1.created_at, $1.id)
    }
    for event in ordered {
        guard let target = event.reaction_to_message_id,
              let emoji = event.reaction_emoji, loaded.contains(target)
        else { continue }
        if event.reaction_removed {
            if reactions[target] == emoji { reactions.removeValue(forKey: target) }
        } else {
            reactions[target] = emoji
        }
        folded.insert(event.id)
    }
    return (messages.filter { !folded.contains($0.id) }, reactions)
}

/// A locally-queued outbound send awaiting the server's queued row.
///
/// #234 gave this row two more lives. It used to mean only "in flight,
/// waiting for the server" — and a send that could not REACH the server
/// dropped the row entirely, restored the draft and showed a toast, which is
/// how a message typed in a basement went nowhere while the person believed
/// it had gone.
///
/// The three states are deliberately one type rather than three, because they
/// are one message at different moments and the timeline has to keep its place
/// in the thread throughout.
struct PendingSend: Identifiable, Equatable, Sendable {
    let localId: String
    let body: String
    let mediaCount: Int
    let createdAt: String
    let idempotencyKey: String
    /// #234: written to the durable outbox and waiting for signal, rather than
    /// in flight right now. It MUST read differently from "Sending…" — a
    /// queued message presented as on-its-way is the failure this prevents.
    var queued: Bool = false
    /// #234: the server answered NO at flush (a STOP arrived while this sat
    /// queued, the cap was reached, registration lapsed). Not retried
    /// automatically — an answer is not an outage — so the row waits for the
    /// person and says why.
    var blockedReason: String? = nil
    /// D226: set for a private note, which the customer never sees.
    var note: WaitingNote? = nil

    var id: String { localId }
}

enum TimelineItem: Identifiable {
    /// `opensRun` is true on the first of several from one person in a row.
    /// `isNamed` is true when ours before it came from the same automation, which is named
    /// there. This one only says it was sent automatically.
    case message(Message, opensRun: Bool, isNamed: Bool)
    case pending(PendingSend)
    /// A call carries the time a heading would have said: one line, not two.
    case event(ConversationEvent, time: String?)
    /// When a stretch of talk began: "Today 8:27 AM", so no text needs a time of its own.
    case timeHeading(label: String, firstKey: String)

    var key: String {
        switch self {
        case .message(let message, _, _): "m:\(message.id)"
        case .pending(let pending): "p:\(pending.localId)"
        case .event(let event, _): "e:\(event.id)"
        case .timeHeading(_, let firstKey): "t:\(firstKey)"
        }
    }

    var id: String { key }
}

/// After this long a new time heading starts.
private let timeGap: TimeInterval = 60 * 60

/// Texts from one person this close together are one run, and the name is said once.
private let runGap: TimeInterval = 3 * 60

/// The events to draw among the texts. One older than the oldest loaded text would
/// sit in the wrong place, so it waits until the texts go back that far.
func visibleEvents(
    _ events: [ConversationEvent],
    oldestLoadedMessageAt: String?,
    allMessagesLoaded: Bool,
    /// #718: set while the window stops short of the newest message. Events
    /// newer than the newest loaded message are left out, so the window has no
    /// stray lines floating above a gap.
    newestLoadedMessageAt: String? = nil
) -> [ConversationEvent] {
    let lines = eventsAmongTexts(events)
    let inWindow: [ConversationEvent]
    if allMessagesLoaded {
        inWindow = lines
    } else if let oldestLoadedMessageAt {
        inWindow = lines.filter { $0.created_at >= oldestLoadedMessageAt }
    } else {
        return []
    }
    guard let newestLoadedMessageAt else { return inWindow }
    return inWindow.filter { $0.created_at <= newestLoadedMessageAt }
}

/// How long after a text didn't go the same words are still that text.
private let sentAgainWithin: TimeInterval = 24 * 60 * 60

/// The texts that didn't go and were sent again, each with the text that stands for it
/// now: the last one with the same words, within a day. Left in the conversation, a
/// failed text still says "Send again", and the customer gets the same price twice. A
/// photo that didn't go stays: only its words were sent again. `resent-texts.ts` and
/// `Timeline.kt` decide it the same way.
func resentTexts(_ messages: [Message]) -> [String: String] {
    var resent: [String: String] = [:]
    var latest: [String: (at: Date, id: String)] = [:]
    let sent = messages.filter { $0.direction == MessageDirection.outbound && !$0.body.isBlank }
    let newestFirst = sent
        .compactMap { message in parseWireTimestamp(message.created_at).map { (at: $0, message: message) } }
        .sorted { $0.at > $1.at }
    for (at, message) in newestFirst {
        let words = message.body.trimmingCharacters(in: .whitespacesAndNewlines)
        if let later = latest[words], later.at.timeIntervalSince(at) <= sentAgainWithin,
           message.status == MessageStatus.failed, message.attachments.isEmpty {
            resent[message.id] = later.id
        } else {
            latest[words] = (at: at, id: message.id)
        }
    }
    return resent
}

private func sender(of message: Message) -> String {
    if message.direction == MessageDirection.inbound { return message.direction }
    // An automated text is written in the owner's name; it is still not theirs.
    if message.automated { return "\(message.direction):automation:\(message.automation ?? "")" }
    return "\(message.direction):\(message.sent_by_user_id ?? "")"
}

private struct Said {
    let at: Date
    let id: String
    let item: TimelineItem
}

/// What the conversation draws (D245): texts and the crew's notes, the calls where
/// they happened, and a heading for each new day and each long silence. Newest
/// first, because the list is drawn from the bottom up. A text still going out was
/// typed just now, so it is always the newest. One that didn't go and was sent again is
/// only the one sent last.
func buildTimeline(
    messages: [Message],
    events: [ConversationEvent],
    pending: [PendingSend],
    allMessagesLoaded: Bool,
    calendar: Calendar,
    now: Date,
    /// #228: the reader's language, for the headings. Nil reads as English.
    locale: String? = nil,
    /// #718: the window ends below the newest message (see `visibleEvents`).
    awayFromNewest: Bool = false
) -> [TimelineItem] {
    let shownEvents = visibleEvents(
        events,
        oldestLoadedMessageAt: messages.last?.created_at,
        allMessagesLoaded: allMessagesLoaded,
        newestLoadedMessageAt: awayFromNewest ? messages.first?.created_at : nil
    )
    func said(_ at: String, _ id: String, _ item: TimelineItem) -> Said? {
        parseWireTimestamp(at).map { Said(at: $0, id: id, item: item) }
    }
    let resent = resentTexts(messages)
    let texts = messages.filter { resent[$0.id] == nil }.compactMap {
        said($0.created_at, $0.id, .message($0, opensRun: true, isNamed: false))
    }
    let calls = shownEvents.compactMap { said($0.created_at, $0.id, .event($0, time: nil)) }
    let waiting = pending
        .sorted { $0.createdAt < $1.createdAt }
        .compactMap { said($0.createdAt, $0.localId, .pending($0)) }
    let rows = (texts + calls).sorted { ($0.at, $0.id) < ($1.at, $1.id) } + waiting

    var out: [TimelineItem] = []
    out.reserveCapacity(rows.count + 8)
    var last: Date?
    var lastSaid: Message?
    var lastOfOurs: Message?
    for row in rows {
        let starts = last.map {
            row.at.timeIntervalSince($0) >= timeGap || !calendar.isDate($0, inSameDayAs: row.at)
        } ?? true
        last = row.at
        let heading = starts ? headingLabel(row.at, now: now, calendar: calendar, locale: locale) : nil
        if case .event(let event, _) = row.item,
           event.type == "call_completed", event.payload["kind"]?.stringValue == nil {
            out.append(.event(event, time: heading))
            lastSaid = nil
            lastOfOurs = nil
            continue
        }
        if let heading { out.append(.timeHeading(label: heading, firstKey: row.item.key)) }
        if case .message(let message, _, _) = row.item {
            if starts { lastOfOurs = nil }
            let isNamed = message.automated && lastOfOurs.map { sender(of: $0) == sender(of: message) } ?? false
            out.append(.message(message, opensRun: starts || !isSameRun(lastSaid, message), isNamed: isNamed))
            lastSaid = message
            if message.direction == MessageDirection.outbound { lastOfOurs = message }
        } else {
            out.append(row.item)
            lastSaid = nil
            lastOfOurs = nil
        }
    }
    return out.reversed()
}

private func isSameRun(_ earlier: Message?, _ message: Message) -> Bool {
    guard let earlier, sender(of: earlier) == sender(of: message),
          let from = parseWireTimestamp(earlier.created_at),
          let to = parseWireTimestamp(message.created_at)
    else { return false }
    return to.timeIntervalSince(from) <= runGap
}

private func headingLabel(_ at: Date, now: Date, calendar: Calendar, locale: String?) -> String {
    let day = dayLabel(calendar.startOfDay(for: at), now: now, calendar: calendar, locale: locale)
    return "\(day) \(TimestampFormat.clock(at, locale: locale, timeZone: calendar.timeZone))"
}

/// "2026-07-15"
func isoDayString(_ day: Date, calendar: Calendar) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: day)
}

/// "Today", "Yesterday", "Jul 14" or "Jul 14, 2025".
func dayLabel(
    _ day: Date,
    now: Date,
    calendar: Calendar,
    locale: String? = nil
) -> String {
    let today = calendar.startOfDay(for: now)
    if day == today { return AppStrings.translate(locale, "thread.dayToday") }
    if let yesterday = calendar.date(byAdding: .day, value: -1, to: today), day == yesterday {
        return AppStrings.translate(locale, "thread.dayYesterday")
    }
    let sameYear = calendar.component(.year, from: day) == calendar.component(.year, from: now)
    return TimestampFormat.shortDate(day, includeYear: !sameYear, locale: locale, timeZone: calendar.timeZone)
}

/// "3:04 PM" for the quiet line under a bubble.
func bubbleTime(_ iso: String, calendar: Calendar = .current) -> String {
    guard let date = parseWireTimestamp(iso) else { return "" }
    return TimestampFormat.clock(date, timeZone: calendar.timeZone)
}

/// Human delivery-state line for an outbound bubble.
///
/// #228: `locale` defaults to English so the pure callers (and their tests) read
/// exactly as they did; every view call site passes the reader's. The FAILED arm
/// is the API's own sentence, which is translated where it is written.
func deliveryLabel(_ message: Message, locale: String? = nil) -> String? {
    switch message.status {
    case MessageStatus.queued: AppStrings.translate(locale, "thread.sending")
    case MessageStatus.sent: AppStrings.translate(locale, "thread.sent")
    case MessageStatus.delivered: AppStrings.translate(locale, "thread.delivered")
    // #228: the locale goes on, exactly as it does on Android. Without it this
    // one branch rendered English while "Sending", "Sent" and "Delivered" above
    // it were translated — and it is the branch that says why a text did NOT go.
    case MessageStatus.failed: sendFailureMessage(message.error_code, locale: locale)
    default: nil
    }
}

/// What a voicemail on this timeline line SAYS, when it was transcribed. Nil
/// for every other event, for an older line written before transcription
/// existed, and whenever there was nothing worth writing down.
func voicemailTranscript(of event: ConversationEvent) -> String? {
    guard event.type == "call_completed",
          event.payload["kind"]?.stringValue == "voicemail",
          let text = event.payload["transcript"]?.stringValue,
          !text.isBlank
    else { return nil }
    return text
}

// MARK: - System event lines

/// #465: where a timeline line goes when it is tapped.
///
/// The complaint was that these lines are only ever text: "X created a task"
/// names a task and could not open it, and a done line quotes a message and
/// could not reach it. Only the two that genuinely name a destination are
/// actionable — an assignment or a tag change names nothing to open, and a
/// false affordance is worse than a quiet line.
///
/// `task_deleted` is deliberately absent: the task it names no longer exists.
///
/// Kept pure and here (not in the view) so it is unit-tested directly and
/// stays the single answer web, Android and iOS all give.
enum EventTarget: Equatable {
    case openTask(String)
    case jumpToMessage(String)
}

private let taskEventTypes: Set<String> = [
    "task_created",
    "task_assigned",
    "task_due_set",
    "task_attachment_added",
    "task_attachment_removed",
]

func eventTarget(of event: ConversationEvent) -> EventTarget? {
    if taskEventTypes.contains(event.type) {
        guard let taskId = event.payload["task_id"]?.stringValue else { return nil }
        return .openTask(taskId)
    }
    if event.type == "message_done" || event.type == "message_undone" {
        guard let messageId = event.payload["message_id"]?.stringValue else {
            return nil
        }
        return .jumpToMessage(messageId)
    }
    return nil
}

/// #607 A3 — the `payment_*` types this timeline narrates, and the ONLY list of
/// them on this client.
///
/// A named set rather than five case labels alone, because the set is what a
/// guard can hold against the API's own `ConversationEventType` union in BOTH
/// directions (`PaymentTimelineLineTests`). #548's lesson is that a per-client
/// copy of a shared vocabulary drifts silently, and that an incomplete union is
/// one the next writer routes around; the failure this prevents is a sixth
/// `payment_*` type landing on the server and rendering here as "Payment held"
/// while web renders nothing at all.
///
/// All five, not the three the database broadcasts. The broadcast set is about
/// which changes arrive live; this set is about which facts the history states,
/// and a thread that narrates a refund but not the ask it refunded would be a
/// history with a hole in the middle of it.
let paymentTimelineEventTypes: Set<String> = [
    "payment_requested",
    "payment_paid",
    "payment_cancelled",
    "payment_refunded",
    "payment_disputed",
    "payment_dispute_won",
    "payment_dispute_lost",
]

/// An event type read as words — the line for something this build does not
/// narrate.
///
/// Extracted from `eventLine`'s `default` so the payment guards can name the
/// thing they refuse rather than retyping "Payment paid" and pinning a phrase
/// that would still pass if the arm were deleted and the fallback re-appeared
/// spelled the same way.
func humanizedEventType(_ type: String) -> String {
    let plain = type.replacingOccurrences(of: "_", with: " ")
    return plain.prefix(1).uppercased() + plain.dropFirst()
}

/// Human line for an audit event. Unknown types fall back to a plain reading
/// of the type name so a lagging app build never renders raw snake_case.
///
/// #228: every sentence here is Android's `thread.sys…` key with Android's own
/// French — a crew comparing the phone and the laptop must not read two
/// different histories for one conversation, and that argument does not stop at
/// the language boundary. `locale` is defaulted and LAST, so the assertion
/// table and the previews read exactly as they did.
func eventLine(
    _ event: ConversationEvent,
    memberNames: [String: String],
    contactName: String,
    locale: String? = nil,
    /// The words of a text that is loaded, so a line about it can quote it.
    bodyOf: (_ messageId: String) -> String? = { _ in nil }
) -> String {
    func say(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }
    let actor = event.actor_user_id.flatMap { memberNames[$0] }
        ?? AppStrings.translate(locale, "thread.sysSomeone")
    let system = event.actor_user_id == nil
    switch event.type {
    case "status_changed":
        if let to = event.payload["to"]?.stringValue {
            return say(
                "thread.sysMovedTo",
                ["by": actor, "status": statusLabel(to, locale: locale)]
            )
        }
        return say("thread.sysStatusChanged", ["by": actor])

    case "assigned":
        if let to = event.payload["to"]?.stringValue {
            let name = memberNames[to]
                ?? AppStrings.translate(locale, "thread.sysATeammate")
            return say("thread.sysAssignedTo", ["by": actor, "name": name])
        }
        return say("thread.sysUnassigned", ["by": actor])

    case "tag_added":
        if let name = event.payload["name"]?.stringValue {
            return say("thread.sysTagAdded", ["by": actor, "name": name])
        }
        return say("thread.sysTagAddedGeneric", ["by": actor])

    case "tag_removed": return say("thread.sysTagRemoved", ["by": actor])
    case "opted_out":
        return system
            ? say("thread.sysOptedOutSystem", ["name": contactName])
            : say("thread.sysOptedOutBy", ["by": actor, "name": contactName])
    case "opt_out_revoked":
        return system
            ? say("thread.sysOptedInSystem", ["name": contactName])
            : say("thread.sysOptOutRevoked", ["by": actor])
    case "consent_attested":
        return say("thread.sysConsentAttested", ["by": actor, "name": contactName])
    // #225: names the FACT (a send landed in the customer's quiet window), not an
    // attestation. With the confirmation switched off the same event is written
    // and nobody confirmed anything, so "confirmed" would be a lie — and web has
    // always said it this way, so this is parity too.
    case "quiet_hours_confirmed": return say("thread.sysQuietHours", ["by": actor])
    // #237: the actor is the CUSTOMER, who has no user row, so this line
    // carries no name. "Sam confirmed the appointment" would credit the crew
    // with the customer's answer.
    case "appointment_confirmed": return say("thread.sysAppointmentConfirmed")
    // #313: the customer again, so no name. The SCORE is the whole line.
    case "job_rated":
        return say(
            "thread.sysJobRated",
            ["score": event.payload["score"]?.intValue.map(String.init) ?? "?"]
        )
    case "spam_marked": return say("thread.sysSpamMarked", ["by": actor])
    case "spam_unmarked": return say("thread.sysSpamUnmarked", ["by": actor])
    case "message_done", "message_undone":
        let body = event.payload["message_id"]?.stringValue.flatMap(bodyOf)
        return say(
            event.type == "message_done" ? "thread.doneMarkedDone" : "thread.doneMarkedNotDone",
            ["by": actor, "excerpt": excerpt(of: body, locale: locale)]
        )
    case "task_created": return say("thread.sysTaskCreated", ["by": actor])
    case "task_assigned": return say("thread.sysTaskAssigned", ["by": actor])
    case "task_due_set": return say("thread.sysTaskDueSet", ["by": actor])
    case "task_deleted": return say("thread.sysTaskDeleted", ["by": actor])
    // #317 — a file this customer sent that we would not store. Same copy as
    // web (system-line.tsx) and Android (Timeline.kt), word for word: a crew
    // comparing the phone and the laptop must not read two different histories
    // for one conversation.
    case "media_refused": return mediaRefusedLine(event, locale: locale)
    case "note_attachment_added":
        return say("thread.sysNoteAttachmentAdded", ["by": actor])
    case "note_attachment_removed":
        return say("thread.sysNoteAttachmentRemoved", ["by": actor])
    case "task_attachment_added":
        return say("thread.sysTaskAttachmentAdded", ["by": actor])
    case "task_attachment_removed":
        return say("thread.sysTaskAttachmentRemoved", ["by": actor])
    case "missed_call":
        return say("thread.sysMissedCallFrom", ["name": contactName])
    // #273: the server puts direction, outcome, forward_seconds and a transfer
    // pair on this payload, and this arm read ONE of them. Every shape that was
    // not a voicemail collapsed to "Call with X ended", so a 4:32 outbound call,
    // a missed call and a transfer were indistinguishable on the phone while web
    // showed all three — one conversation with two different histories.
    case "call_completed":
        return callCompletedLine(event, memberNames: memberNames, locale: locale)
    case "auto_reply_sent": return say("thread.sysAutoReplySent")
    // #607 A3 — money, said out loud. Same five arms and the same words on web
    // (system-line.tsx) and Android (Timeline.kt); see `paymentEventLine`.
    case "payment_requested",
         "payment_paid",
         "payment_cancelled",
         "payment_refunded",
         "payment_disputed",
         "payment_dispute_won",
         "payment_dispute_lost":
        return paymentEventLine(event, actor: actor, locale: locale)
    case "quote_sent",
         "quote_accepted",
         "quote_declined",
         "quote_withdrawn",
         "quote_acceptance_reverted":
        return quoteEventLine(event, actor: actor, locale: locale)
    default:
        return humanizedEventType(event.type)
    }
}

/// The start of a text, in quotes.
private func excerpt(of body: String?, locale: String?) -> String {
    guard let body else { return AppStrings.translate(locale, "thread.doneExcerptMessage") }
    let words = body.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    if words.isEmpty { return AppStrings.translate(locale, "thread.doneExcerptAttachment") }
    let start = words.count <= excerptMax
        ? words
        : String(words.prefix(excerptMax)).trimmingCharacters(in: .whitespaces) + "…"
    return AppStrings.translate(locale, "trash.quoted", ["text": start])
}

private let excerptMax = 48

/**
 #607 A3 — what a payment did, in the history that outlives the strip.

 ## Why the timeline says this at all

 The line under the name is the live surface and it is deliberately short-lived:
 `paymentRequestWorthShowing` keeps a settled request for a week and its own
 comment already states where it goes afterwards — "the request is history and
 the timeline holds it". It did not hold it. All five `payment_*` rows fell
 through to `humanizedEventType`, so the phones showed "Payment refunded" — a
 column value with the underscore taken out, no amount, no context — while web
 narrated nothing at all and rendered no row. One conversation, two histories,
 and the worse of the two on the device the crew actually carries.

 So every fact the server already writes into the payload is read here: the
 amount, what it was for, and for a refund the amount that actually went back.
 Nothing is invented — a field the payload does not carry drops out of the
 sentence rather than being guessed at.

 ## Who each line credits

 `payment_paid`, `payment_refunded` and `payment_disputed` carry
 `actor_user_id: null` because NOBODY IN THE WORKSPACE DID THEM — the customer
 paid, the business refunded from Stripe's own dashboard, the customer's bank
 pulled the money back. So those three name nobody, exactly as
 `appointment_confirmed` and `job_rated` name nobody. The two that a crew member
 really does perform in this app, `payment_requested` and `payment_cancelled`,
 carry their name.

 Every verb here is one this feature already ships: "asked for" is the composer's
 own button, "called off" is what the money rows call cancelling an ask,
 "went back to them" is the strip's refund line verbatim, and the strip's dispute
 row already says their bank pulled it back.

 Word for word with web and Android, like `mediaRefusedLine` and
 `callCompletedLine` above and for the same reason.
 */
func paymentEventLine(
    _ event: ConversationEvent,
    actor: String,
    locale: String? = nil
) -> String {
    func say(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }
    // #270: these are JSON NUMBERS. Read through `intValue`, never
    // `stringValue` — which returns nil for `.number` and would make every
    // amount silently vanish into the no-amount arms below.
    let cents = event.payload["amount_cents"]?.intValue
    let refunded = event.payload["amount_refunded_cents"]?.intValue

    // What the figure is written in, decided exactly as `PaymentRequest.amountLabel`
    // decides it: the CONNECTED account's currency, and the reader is that
    // account. Passing it as both amount and audience is what drops the "US$" /
    // "CA$" qualifier — a business reading its own money in its own thread is
    // not the case #522 exists for. Unknown or absent reads as USD, matching
    // `billingCurrencyOf` on the server: a figure must never fail to render
    // because a field was missing from an older row.
    let currency = BillingCurrency(
        rawValue: (event.payload["currency"]?.stringValue ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
    ) ?? .usd

    // Through the formatter, never typed. `check-money-literals.mjs` refuses a
    // signed amount in a phone string literal precisely because a typed price is
    // a price in a currency nobody chose.
    func money(_ amount: Int?) -> String? {
        guard let amount = amount else { return nil }
        return formatMoneyIn(amount, currency, audience: currency, locale: locale)
    }

    let head: String
    switch event.type {
    // D259: written down by the crew, so it was never asked for.
    case "payment_requested" where money(cents) != nil && event.payload["reopened"]?.boolValue == true:
        head = say("thread.sysPaymentReopened", ["by": actor, "amount": money(cents) ?? ""])

    case "payment_requested" where money(cents) != nil && event.payload["written_down"]?.boolValue == true:
        head = say("thread.sysPaymentOwed", ["by": actor, "amount": money(cents) ?? ""])

    // Paid by hand names whoever wrote it down, because the customer didn't press anything.
    case "payment_paid" where money(cents) != nil && paidByHand.contains(event.payload["paid_by"]?.stringValue ?? ""):
        let how = say(paidByKey(event.payload["paid_by"]?.stringValue) ?? "payments.byOther").lowercased()
        head = say("thread.sysPaymentByHand", ["by": actor, "amount": money(cents) ?? "", "how": how])

    case "payment_requested":
        head = money(cents)
            .map { say("thread.sysPaymentRequested", ["by": actor, "amount": $0]) }
            ?? say("thread.sysPaymentRequestedGeneric", ["by": actor])

    case "payment_paid":
        head = money(cents).map { say("thread.sysPaymentPaid", ["amount": $0]) }
            ?? say("thread.sysPaymentPaidGeneric")

    case "payment_cancelled":
        head = money(cents)
            .map { say("thread.sysPaymentCancelled", ["by": actor, "amount": $0]) }
            ?? say("thread.sysPaymentCancelledGeneric", ["by": actor])

    case "payment_refunded":
        // THE AMOUNT THAT WENT BACK, not the amount that was charged. A partial
        // refund is the ordinary case — a deposit returned less a call-out fee —
        // and quoting the original here would tell the crew the customer got
        // more back than they did. Zero is treated as absent rather than
        // rendered: `amount_refunded_cents` is nullable and a stored zero means
        // the webhook did not know the figure, never that nothing moved.
        let back = (refunded ?? 0) > 0 ? refunded : cents
        head = money(back).map { say("thread.sysPaymentRefunded", ["amount": $0]) }
            ?? say("thread.sysPaymentRefundedGeneric")

    case "payment_disputed":
        head = money(cents).map { say("thread.sysPaymentDisputed", ["amount": $0]) }
            ?? say("thread.sysPaymentDisputedGeneric")

    // How it ended (D365).
    case "payment_dispute_won":
        head = money(cents).map { say("thread.sysPaymentDisputeWon", ["amount": $0]) }
            ?? say("thread.sysPaymentDisputeWonGeneric")

    case "payment_dispute_lost":
        head = money(cents).map { say("thread.sysPaymentDisputeLost", ["amount": $0]) }
            ?? say("thread.sysPaymentDisputeLostGeneric")

    default:
        // Unreachable through `eventLine`, which routes only the five above.
        // The fallback rather than an empty string, so a future caller that
        // mis-routes a type gets today's behaviour instead of a blank row — and
        // `PaymentTimelineLineTests` asserts none of the five can reach it.
        return humanizedEventType(event.type)
    }

    // ONE rule for the trailing clause rather than five. `payment_cancelled` is
    // the only payload the API writes without a description, so its arm simply
    // never appends — which is a fact about the writer, not a fourth branch to
    // keep in step across three clients.
    let description = event.payload["description"]?.stringValue ?? ""
    return description.isBlank
        ? head
        : say(
            "thread.sysPaymentWithDescription",
            ["line": head, "description": description]
        )
}

/// The five quote lines (D223). Word for word with web and Android.
func quoteEventLine(_ event: ConversationEvent, actor: String, locale: String? = nil) -> String {
    let line: String
    switch event.type {
    case "quote_sent":
        line = AppStrings.translate(locale, "thread.sysQuoteSent", ["by": actor])
    case "quote_accepted":
        // The customer from their link, or somebody here who heard it on the phone.
        line = event.actor_user_id == nil
            ? AppStrings.translate(locale, "thread.sysQuoteAccepted")
            : AppStrings.translate(locale, "thread.sysQuoteAcceptedBy", ["by": actor])
    case "quote_declined":
        line = event.actor_user_id == nil
            ? AppStrings.translate(locale, "thread.sysQuoteDeclined")
            : AppStrings.translate(locale, "thread.sysQuoteDeclinedBy", ["by": actor])
    case "quote_withdrawn":
        line = AppStrings.translate(locale, "thread.sysQuoteWithdrawn", ["by": actor])
    default:
        line = AppStrings.translate(locale, "thread.sysQuoteReopened", ["by": actor])
    }
    // Older rows and a reopened quote carry no figure, so the line stands alone.
    guard let cents = event.payload["amount_cents"]?.intValue,
          let description = event.payload["description"]?.stringValue else { return line }
    let currency = BillingCurrency(rawValue: event.payload["currency"]?.stringValue ?? "") ?? .usd
    return AppStrings.translate(
        locale,
        "thread.sysQuoteDetail",
        [
            "line": line,
            "amount": quotePrice(
                cents, to: event.payload["highest_cents"]?.intValue, currency, locale: locale
            ),
            "description": description,
        ]
    )
}

/**
 The #317 refused-attachment line.

 There is no attachment row to render — that is the point — so this stands in its
 place. Without it the crew sees a text with no picture and concludes the customer
 forgot to attach one. Every arm ends in what to DO about it, which is the only
 part they can act on between jobs. Word-for-word identical to web
 (system-line.tsx) and Android (Timeline.kt).
 */
func mediaRefusedLine(_ event: ConversationEvent, locale: String? = nil) -> String {
    switch event.payload["reason"]?.stringValue {
    case "download_failed":
        return AppStrings.translate(locale, "thread.sysMediaDownloadFailed")
    case "too_large":
        return AppStrings.translate(locale, "thread.sysMediaTooLarge")
    case "empty":
        return AppStrings.translate(locale, "thread.sysMediaEmpty")
    case "type_mismatch":
        return AppStrings.translate(locale, "thread.sysMediaTypeMismatch")
    // #317: the file WAS the type it claimed and the type is allowed — what is
    // inside it is the problem. One line, one action: which of a macro project,
    // a packed program or an auto-running script it turned out to be changes
    // nothing the crew can do about it.
    case "unsafe_content":
        return AppStrings.translate(locale, "thread.sysMediaUnsafe")
    case "unreadable":
        return AppStrings.translate(locale, "thread.sysMediaUnreadable")
    case "too_many_items":
        // #270: this is a JSON NUMBER — read through intValue, never stringValue.
        let kept = event.payload["index"]?.intValue ?? 0
        return kept > 0
            ? AppStrings.translate(
                locale,
                "thread.sysMediaTooManyKept",
                ["kept": String(kept)]
            )
            : AppStrings.translate(locale, "thread.sysMediaTooMany")
    default:
        // unsupported_type, and anything a later server adds: the honest general
        // case, still ending in the thing that works.
        return AppStrings.translate(locale, "thread.sysMediaUnsupported")
    }
}

/// #228: `locale` defaults to English, so `eventLine` and the tests that pin its
/// sentences read exactly as they did while every view passes the reader's. The
/// Android twin takes it the same way.
func statusLabel(_ status: String, locale: String? = nil) -> String {
    switch status {
    case "new": AppStrings.translate(locale, "thread.statusNew")
    case "open": AppStrings.translate(locale, "thread.statusOpen")
    case "waiting": AppStrings.translate(locale, "thread.statusWaiting")
    case "closed": AppStrings.translate(locale, "thread.statusClosed")
    default: status.prefix(1).uppercased() + status.dropFirst()
    }
}

/// display_name lookup for event lines + assignee UI.
///
/// #228: `locale` defaulted and last, for the one word this writes.
func memberNames(_ members: [Member], locale: String? = nil) -> [String: String] {
    let fallback = AppStrings.translate(locale, "thread.teammate")
    var names: [String: String] = [:]
    for member in members {
        names[member.user_id] = member.display_name.isBlank
            ? fallback
            : member.display_name
    }
    return names
}

/// #273 — one call event, six honest readings.
///
/// A direct port of the web arm in `apps/web/src/components/thread/system-line.tsx`
/// so a thread reads identically wherever it is opened. Order is load-bearing: a
/// voicemail carries an `outcome` too, and a transfer carries a `direction`, so
/// testing the generic fields first would swallow the specific shapes.
func callCompletedLine(
    _ event: ConversationEvent,
    memberNames: [String: String],
    locale: String? = nil
) -> String {
    func say(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }
    /// "{line} · {duration}", as one catalogue entry rather than a middle dot
    /// glued on here — the separator is punctuation in English and it is
    /// punctuation in French, but which side the duration falls on is not this
    /// file's decision to make.
    func withDuration(_ line: String, _ seconds: Int) -> String {
        say(
            "thread.sysWithDuration",
            ["line": line, "duration": formatCallDuration(seconds, locale: locale)]
        )
    }
    let outcome = event.payload["outcome"]?.stringValue
    // #270: these are JSON NUMBERS — read through intValue, never stringValue.
    let seconds = event.payload["forward_seconds"]?.intValue ?? 0

    // D38: an outbound bridge call speaks from the crew's side.
    if event.payload["direction"]?.stringValue == "outbound" {
        if outcome == "missed" { return say("thread.sysCalledNoAnswer") }
        let youCalled = say("thread.sysYouCalled")
        return seconds > 0 ? withDuration(youCalled, seconds) : youCalled
    }

    // D43 phase 3: who handed the call to whom. A transfer that never ended was
    // previously described as a call that did.
    if event.payload["kind"]?.stringValue == "transferred" {
        let to = event.payload["to_user_id"]?.stringValue.flatMap { memberNames[$0] }
        let from = event.payload["from_user_id"]?.stringValue.flatMap { memberNames[$0] }
        if let to, let from {
            return say("thread.sysTransferredBy", ["from": from, "to": to])
        }
        return to.map { say("thread.sysTransferredTo", ["to": $0]) }
            ?? say("thread.sysTransferred")
    }

    // D43: the voicemail line carries the MESSAGE duration, not the call's.
    if event.payload["kind"]?.stringValue == "voicemail" {
        let vmSeconds = event.payload["voicemail_seconds"]?.intValue ?? 0
        let left = say("thread.sysLeftVoicemail")
        return vmSeconds > 0 ? withDuration(left, vmSeconds) : left
    }

    if outcome == "voicemail" { return say("thread.sysWentToVoicemail") }
    if outcome == "missed" { return say("thread.sysMissedCall") }
    // #517: WHO picked up. On a crew, "Call answered" leaves out the one thing
    // the rest of them wanted to know. Falls back to the bare line when the
    // answerer is unknown (a call answered before the server started reporting
    // it) or has left the roster — "Call answered by " with nothing after it
    // would be worse than the line it replaced.
    let answeredBy = event.payload["answered_by_user_id"]?.stringValue
        .flatMap { memberNames[$0] }
    let answered = answeredBy.map { say("thread.sysAnsweredBy", ["name": $0]) }
        ?? say("thread.sysAnswered")
    return seconds > 0 ? withDuration(answered, seconds) : answered
}
