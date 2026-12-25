import Foundation

// MARK: - For You (D23)

enum DefaultUrgency: DefaultCodableProvider {
    /// 0 a late task, 1 unread, 2 read and unanswered (lower = more urgent).
    static var defaultValue: Int { 2 }
}

struct ForYouWaiting: Codable, Sendable {
    let conversation_id: String
    let status: String
    let contact: ContactSummary?
    let assigned_user_id: String?
    let last_message_at: String
    @Default<DefaultFalse> var unread: Bool
    @Default<DefaultFalse> var has_overdue_task: Bool
    @Default<DefaultUrgency> var urgency: Int
    var last_message: ConversationSnippet? = nil
}

/// A visit somebody else is going to.
struct TeammateVisit: Codable, Sendable {
    let name: String?
    let starts_at: String
}

/// What a For you row says about a task.
protocol QueuedTask: Sendable {
    var title: String { get }
    var due_at: String? { get }
    /// The day alone, when no time was given.
    var due_on: String? { get }
    var scheduled_at: String? { get }
    var teammate_visit: TeammateVisit? { get }
    var overdue: Bool { get }
    var calendar_hold: Bool? { get }
    var customer: String? { get }
    var address: String? { get }
}

struct ForYouTask: Codable, QueuedTask {
    let task_id: String
    let title: String
    /// Nil for a standalone task with no conversation (#689).
    let conversation_id: String?
    /// Nil for a task promoted from a call (D64), or a standalone one.
    let message_id: String?
    let assigned_user_id: String?
    let due_at: String?
    var due_on: String? = nil
    /// When this member is next booked on it in Planner.
    var scheduled_at: String? = nil
    /// The next visit somebody else is going to, when this member has none.
    var teammate_visit: TeammateVisit? = nil
    @Default<DefaultFalse> var overdue: Bool
    var calendar_hold: Bool?
    var customer: String? = nil
    var address: String? = nil
}

struct ForYouTriageConversation: Codable, Sendable {
    let conversation_id: String
    let status: String
    let contact: ContactSummary?
    let last_message_at: String
    @Default<DefaultFalse> var unread: Bool
    var last_message: ConversationSnippet? = nil
}

struct ForYouTriageTask: Codable, QueuedTask {
    let task_id: String
    let title: String
    let conversation_id: String?
    /// Nil for a task promoted from a call (D64), or a standalone one.
    let message_id: String?
    let due_at: String?
    var due_on: String? = nil
    /// The next visit booked for it, before anybody is going.
    var scheduled_at: String? = nil
    @Default<DefaultFalse> var overdue: Bool
    var customer: String? = nil
    var address: String? = nil

    var teammate_visit: TeammateVisit? { nil }
    var calendar_hold: Bool? { nil }
}

/// #293 — one follow-up reminder that has come DUE.
///
/// Its own section rather than folded into "waiting on you": that one means
/// "you have not answered them". This means "they have not answered YOU, and
/// you asked to be told" — a different job, and the highest-value one in the
/// business to be reminded about.
struct ForYouFollowUp: Codable, Sendable {
    let conversation_id: String
    let status: String
    let contact: ContactSummary?
    let last_message_at: String
    @Default<DefaultFalse> var unread: Bool
    /// When you asked to be reminded. Always past by the time it is here.
    let due_at: String
    /// The reason you gave, if you gave one.
    let note: String?
    var last_message: ConversationSnippet? = nil
}

/// Owner/admin-only strip; the whole field is nil for a member.
struct ForYouTriage: Codable, Sendable {
    @Default<DefaultEmptyList<ForYouTriageConversation>> var conversations: [ForYouTriageConversation]
    @Default<DefaultEmptyList<ForYouTriageTask>> var tasks: [ForYouTriageTask]
}

/// #342 — one spam-marked thread whose activity does not look like spam.
///
/// A spam-marked thread appends silently, never notifies, and is frozen at the
/// moment it was marked, so it sinks in every list including the spam filter.
/// Right for a robotexter, catastrophic for a mis-tap: the customer keeps
/// texting and the business believes they stopped.
struct SpamReviewItem: Codable, Sendable {
    let conversation_id: String
    let contact: ContactSummary?
    let marked_at: String
    let marked_by_user_id: String?
    /// Inbound since the mark, or since it was last confirmed.
    @Default<DefaultZero> var inbound_since: Int
    /// The REAL latest inbound time — not the frozen list sort key.
    let last_inbound_at: String
    /// We texted this number before marking it. The strongest signal by far.
    @Default<DefaultFalse> var we_texted_them: Bool
    /// Messages spread across days rather than one burst.
    @Default<DefaultFalse> var sustained: Bool
    @Default<DefaultFalse> var high_volume: Bool
}

struct SpamReviewPage: Codable, Sendable {
    @Default<DefaultEmptyList<SpamReviewItem>> var data: [SpamReviewItem]
}

/// #342: why this thread was raised, in the order the signals are trusted. A
/// count alone reads as a counter; naming the signal reads as the mistake it
/// probably is.
func spamReviewReason(_ item: SpamReviewItem, locale: String? = nil) -> String {
    if item.we_texted_them {
        return AppStrings.translate(locale, "domain.spamWhyTexted")
    }
    if item.sustained {
        return AppStrings.translate(locale, "domain.spamWhySustained")
    }
    return AppStrings.translate(
        locale, "domain.spamWhyCount", ["count": String(item.inbound_since)]
    )
}

/// #306 — what each section ACTUALLY holds, independent of the 20 rows returned.
///
/// Counting the rows was counting the PAGE: a member with 60 conversations
/// waiting on them was told "20 things need you" and the queue looked finished.
/// `distinct_work` is the only one to render as that headline: a conversation
/// can be both waiting and due a reminder, and a client cannot tell because it
/// only ever holds 20 of the N ids.
struct ForYouTotals: Codable, Sendable {
    @Default<DefaultZero> var waiting_on_you: Int
    @Default<DefaultZero> var my_tasks: Int
    @Default<DefaultZero> var triage_conversations: Int
    @Default<DefaultZero> var triage_tasks: Int
    /// #293: follow-up reminders that have come due.
    @Default<DefaultZero> var follow_ups: Int
    @Default<DefaultZero> var distinct_work: Int
}

/// GET /v1/reports/response-time (#239) — how fast this workspace answers a NEW
/// customer, and how that changed since they started.
///
/// Every number here is computed server-side; the client does no arithmetic on
/// them. A median computed twice is a median that can disagree with itself, and
/// the whole value of this metric is that the crew trusts it. The definition
/// lives in docs/RESPONSE-TIME.md.
///
/// Every property is `var` with a default so a hand-written fixture and an older
/// server response both decode — a `let` optional gets NO implicit memberwise
/// default in Swift, which has broken every fixture in this target before.
struct ResponseTimeSide: Codable, Sendable {
    var leads: Int = 0
    var answered: Int = 0
    var median_seconds: Double? = nil
}

struct ResponseTimeMember: Codable, Sendable, Identifiable {
    var user_id: String = ""
    var answered: Int = 0
    var median_seconds: Double? = nil
    var name: String? = nil

    var id: String { user_id }
}

/// #482: one line's response time.
///
/// ALREADY labelled and already filtered by the server — an empty list means
/// the leads arrived on one number, where this row would repeat the headline.
/// There is no condition here to get wrong, which is the point: the same rule
/// written in three clients is three chances to disagree about it.
struct ResponseTimeNumber: Codable, Sendable, Identifiable {
    var phone_number_id: String = ""
    /// The number a person would recognise, e.g. "+14165551234".
    var number_e164: String = ""
    var leads: Int = 0
    var answered: Int = 0
    var median_seconds: Double? = nil

    var id: String { phone_number_id }
}

struct ResponseTimeBaseline: Codable, Sendable {
    var leads: Int = 0
    var answered: Int = 0
    var median_seconds: Double? = nil
}

struct ResponseBaselineProgress: Codable, Sendable {
    var answered: Int
    var required: Int
}

struct MissedCallerTotals: Codable, Sendable {
    var total: Int
    var reached: Int
    var unreached: Int
}

struct ResponseTimeWindowInfo: Codable, Sendable {
    var days: Int = 30
}

/// #244 — a shift with an owner.
///
/// `phone_number_id` nil means the whole workspace, which is what a one-number
/// crew always means.
struct OnCallShift: Codable, Sendable, Identifiable {
    var id: String = ""
    var user_id: String = ""
    var phone_number_id: String? = nil
    var starts_at: String = ""
    var ends_at: String = ""
    var created_by: String? = nil
}

struct OnCallShiftsResponse: Codable, Sendable {
    var data: [OnCallShift] = []
}

struct OnCallShiftBody: Codable, Sendable {
    var user_id: String
    var starts_at: String
    var ends_at: String
    var phone_number_id: String? = nil
}

struct OnCallShiftCreated: Codable, Sendable {
    var data: OnCallShift = OnCallShift()
}

/// GET /v1/reports/satisfaction (#313) — how customers rate the finished work.
///
/// Every refusal in here is the SERVER's: `average` arrives nil when the sample
/// is too thin to mean anything, and `by_member` arrives nil when the owner has
/// not turned per-person scores on. This client never fills either gap — three
/// clients cannot disagree about a rule they were never given (#482).
struct SatisfactionMember: Codable, Sendable, Identifiable {
    var user_id: String = ""
    /// nil when the profile row is missing — our gap, not "Unknown".
    var name: String? = nil
    var answered: Int = 0
    /// nil when this member alone is under the floor.
    var average: Double? = nil

    var id: String { user_id }
}

struct SatisfactionBaseline: Codable, Sendable {
    var since: String = ""
    var until: String = ""
    var answered: Int = 0
    var average: Double = 0
}

struct PoorRatedJob: Codable, Identifiable, Sendable {
    let task_id: String
    let score: Int
    let title: String?

    var id: String { task_id }
}

struct SatisfactionReport: Codable, Sendable {
    var window: ResponseTimeWindowInfo = ResponseTimeWindowInfo()
    var asked: Int = 0
    var answered: Int = 0
    var average: Double? = nil
    var sample_too_small: Bool = false
    var minimum_sample: Int = 0
    var distribution: [String: Int] = [:]
    /// Jobs that needed a call back. Each already woke somebody that day.
    var poor: Int = 0
    var poor_jobs: [PoorRatedJob]? = nil
    var by_member: [SatisfactionMember]? = nil
    var per_member_enabled: Bool = false
    var baseline: SatisfactionBaseline? = nil
    var improved_by: Double? = nil
    var truncated: Bool = false
    var row_limit: Int = 0
}

struct ResponseTimeReport: Codable, Sendable {
    var window: ResponseTimeWindowInfo = ResponseTimeWindowInfo()
    var leads: Int = 0
    var answered: Int = 0
    /// The leak, named. Never shown apart from the median it would otherwise flatter.
    var unanswered: Int = 0
    var median_seconds: Double? = nil
    var p90_seconds: Double? = nil
    var business_hours: ResponseTimeSide = ResponseTimeSide()
    var after_hours: ResponseTimeSide = ResponseTimeSide()
    /// nil means the owner has not opted in — NOT that the crew answered nothing.
    var by_member: [ResponseTimeMember]? = nil
    /// #482: slowest line first. Empty for a one-number workspace.
    var by_number: [ResponseTimeNumber]? = nil
    var per_member_enabled: Bool = false
    var baseline: ResponseTimeBaseline? = nil
    var baseline_unavailable: String? = nil
    var baseline_progress: ResponseBaselineProgress? = nil
    var missed_callers: MissedCallerTotals? = nil
    var improved_by_seconds: Double? = nil
    var split_truncated: Bool = false
    var split_row_limit: Int = 0
}

struct ForYouTextAlert: Codable, Sendable, Identifiable {
    let conversation_id: String
    let kind: String
    let contact: ContactSummary

    var id: String { "\(conversation_id):\(kind)" }
}

struct ForYou: Codable, Sendable {
    /// #293. Empty from an older Worker, which is "no reminders" — the state
    /// every client written before this shipped was already rendering.
    ///
    /// `= []`, and that is not decoration. A wrapped property with NO default
    /// becomes a REQUIRED parameter of the synthesized memberwise initializer,
    /// so adding this one broke every preview that builds a `ForYou` — the same
    /// trap the `totals` comment below records, arriving from the other side.
    /// The default makes the parameter optional, so the NEXT field added here
    /// costs nobody a compile error.
    @Default<DefaultEmptyList<ForYouFollowUp>> var follow_ups: [ForYouFollowUp] = []
    @Default<DefaultEmptyList<ForYouTextAlert>> var text_alerts: [ForYouTextAlert] = []
    @Default<DefaultEmptyList<ForYouWaiting>> var waiting_on_you: [ForYouWaiting]
    @Default<DefaultEmptyList<ForYouTask>> var my_tasks: [ForYouTask]
    let triage: ForYouTriage?
    /// #306. Nil from an older Worker; see `ForYouTotals`.
    ///
    /// Declared `var … = nil`, NOT `let`: a `let` optional has no implicit
    /// default, so it becomes a REQUIRED parameter of the synthesized
    /// memberwise initializer and every preview that builds a `ForYou` stops
    /// compiling. That exact trap broke the iOS build earlier today.
    var totals: ForYouTotals? = nil
}

/// #306: the headline number — honest when the server sends totals, and the
/// old row-derived count when it does not.
///
/// The fallback deduplicates the way the web helper does: a conversation can be
/// both waiting and due a reminder, and that is one thing to do, not two.
func forYouHeadlineWork(_ forYou: ForYou) -> Int {
    if let totals = forYou.totals { return totals.distinct_work }
    var conversations = Set<String>()
    for row in forYou.waiting_on_you { conversations.insert(row.conversation_id) }
    for row in forYou.text_alerts { conversations.insert(row.conversation_id) }
    // #293: a due reminder is work. Leaving it out made the header say "all
    // caught up" while a section below listed a quote to chase — the count
    // lying in exactly the direction #293 is about. The Set keeps it honest
    // when the same thread is also waiting.
    for row in forYou.follow_ups { conversations.insert(row.conversation_id) }
    for row in forYou.triage?.conversations ?? [] {
        conversations.insert(row.conversation_id)
    }
    var tasks = Set<String>()
    for row in forYou.my_tasks { tasks.insert(row.task_id) }
    for row in forYou.triage?.tasks ?? [] { tasks.insert(row.task_id) }
    return conversations.count + tasks.count
}

// MARK: - Notifications (D24 derived feed)

enum NotificationType {
    static let inboundMessage = "inbound_message"
    static let assigned = "assigned"
    static let taskAssigned = "task_assigned"
    static let missedCall = "missed_call"
    static let mention = "mention"
    static let webhookDisabled = "webhook_disabled"
}

struct NotificationItem: Codable, Sendable {
    let id: String
    let type: String
    let conversation_id: String?
    let message_id: String?
    let task_id: String?
    let contact: ContactSummary?
    let created_at: String
    @Default<DefaultFalse> var unread: Bool
}

/// #343 - whether the workspace's daily notification allowance is spent.
///
/// At the ceiling notifications stop reaching EVERY member while only the owner
/// is emailed, so a tech's phone just goes quiet and the reasonable inference is
/// that the business had a slow afternoon. `resets_at` is the company's next
/// LOCAL midnight.
struct AlertPause: Codable, Sendable {
    @Default<DefaultFalse> var email_paused: Bool
    @Default<DefaultFalse> var push_paused: Bool
    var resets_at: String?

    var anyPaused: Bool { email_paused || push_paused }
}

struct UnreadCount: Codable, Sendable {
    let count: Int
    var unread_conversations: Int? = nil
    /// #343. Nil from an older Worker - treat as nothing paused.
    ///
    /// Declared `var ... = nil`: a `let` optional becomes a REQUIRED parameter
    /// of the synthesized memberwise init and breaks every construction site.
    var alert_pause: AlertPause? = nil
}

struct MarkReadResult: Codable, Sendable {
    let last_seen_at: String
}

/// GET /v1/notification-prefs (+ vapid_public_key for web; unused natively).
struct NotificationPrefs: Codable, Sendable {
    // `var`, so a caller changing one switch can copy-and-mutate rather than
    // rebuilding the struct from two fields — which would silently drop the
    // quiet-hours window below every time somebody touched Email or Push.
    var email_enabled: Bool
    var push_enabled: Bool
    /// #244: this member's own do-not-disturb window, "22:00"/"07:00". Both or
    /// neither — half a window is not a window. `var … = nil` so it does not
    /// become a required memberwise-init parameter at every existing
    /// construction site.
    var quiet_from: String? = nil
    var quiet_to: String? = nil
    /// Their own zone; nil falls back to the workspace's.
    var quiet_timezone: String? = nil
    /// #297: category -> "immediate" | "batched" | "summary". An ABSENT key
    /// means immediate, which is what every member receives today — so an
    /// empty dictionary and "never touched this" are the same state.
    /// Optional rather than a @Default wrapper: Swift's synthesized Decodable
    /// ignores property defaults for missing keys, and an optional handles the
    /// absent case with no new machinery. nil and empty both mean "nothing
    /// quietened", so the extra state costs nothing.
    var delivery: [String: String]? = nil
    /// How long a group waits. Nil when nothing is grouped.
    var batch_window_minutes: Int? = nil
    /// When the daily summary goes, in their own clock. Nil = no summary.
    var summary_at: String? = nil
}

// MARK: - Referrals (#288/#399)

/// #399 — this workspace's referral link, and what it has done.
///
/// `link` is nil when the server has no site origin configured; the code alone is
/// still usable, and a broken URL that looks authoritative is not.
struct ReferralsView: Codable, Sendable {
    var code: String = ""
    var link: String? = nil
    var referrals: [ReferralRow] = []
    var rewarded_this_year: Int = 0
    var reward_cap_per_year: Int = 0
}

struct ReferralRow: Codable, Sendable, Identifiable {
    var id: String = ""
    var created_at: String = ""
    /// invited | signed_up | active | rewarded | voided, from the shared rule.
    var stage: String = "invited"
}

/// #288 — whether this crew has earned the ask.
///
/// The DECISION is the server's, made once by `referralAskDecision` in
/// packages/shared, so the three clients cannot disagree about when an owner gets
/// asked for a favour. This carries the answer and the number the headline quotes.
///
/// `ask` defaults to false, which is the safe direction for a payload this build
/// cannot parse: the cost of not asking is a month, and the cost of asking at the
/// wrong moment is the credibility #288 exists to protect.
struct ReferralMoment: Codable, Sendable {
    var ask: Bool = false
    /// Why not. For us, never shown to the owner.
    var refusal: String? = nil
    var customers: Int = 0
}
