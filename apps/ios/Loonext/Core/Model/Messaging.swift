import Foundation

enum ConversationStatus {
    static let new = "new"
    static let open = "open"
    static let waiting = "waiting"
    static let closed = "closed"
}

enum MessageDirection {
    static let inbound = "inbound"
    static let outbound = "outbound"
    static let note = "note"
}

enum MessageStatus {
    static let received = "received"
    static let queued = "queued"
    static let sent = "sent"
    static let delivered = "delivered"
    static let failed = "failed"
}

/// #696: a number this workspace sends straight to spam. A block is the
/// business's choice about its inbox, not an opt-out: the crew can still text it.
struct BlockedSender: Identifiable, Codable, Sendable {
    let id: String
    let phone_e164: String
    let reason: String?
    let blocked_by: String?
    let created_at: String?
    /// The customer saved under the number. Only the whole list carries it.
    var contact_name: String? = nil
}

struct ContactSummary: Codable, Sendable {
    let id: String
    let name: String?
    let phone_e164: String
}

struct Tag: Codable, Sendable {
    let id: String
    let name: String
    let color: String?
    let created_at: String?
    let updated_at: String?
    /// #298: what this tag MEANS, in the crew's own words. Nil when nobody has
    /// said — which is most of them, and must stay comfortable: a required
    /// description would be answered with "warranty" for a tag named Warranty
    /// by everybody in a hurry, and that looks like an answer without being one.
    ///
    /// Declared last with a default so the memberwise initialiser every preview
    /// and test already calls keeps compiling. `var` rather than `let` for the
    /// same reason: a `let` with an initial value takes no memberwise argument
    /// at all, which would make the field unsettable in a fixture.
    var description: String? = nil
}

/// #298: one tag and how much it is actually used. Ordered busiest-first by the
/// server, because the tail is where the duplicates and the dead ones both live
/// — and neither is visible from the tag names alone.
struct TagUsage: Codable, Sendable, Identifiable {
    let tag_id: String
    let name: String
    /// #298: what it means, so the merge decision can be made from this list.
    var description: String?
    @Default<DefaultZero> var uses: Int
    let last_used: String?

    var id: String { tag_id }
}

/// #298: what a merge did, so the confirmation can say it back.
struct TagMergeResult: Codable, Sendable {
    @Default<DefaultFalse> var merged: Bool
    @Default<DefaultZero> var moved: Int
    @Default<DefaultZero> var already_both: Int
    @Default<DefaultFalse> var stage_moved: Bool
}

struct Conversation: Codable, Sendable {
    let id: String
    let company_id: String
    let contact_id: String
    let phone_number_id: String
    let status: String
    let is_spam: Bool
    let assigned_user_id: String?
    let pinned_at: String?
    let pinned_by_user_id: String?
    let last_message_at: String
    let closed_at: String?
    /// #414: when this thread last carried an emergency reply (URGENT/
    /// EMERGENCY/911/SOS). The inbox badges it while the thread is open.
    /// `var … = nil` rather than `let`: a `let` optional becomes a REQUIRED
    /// memberwise-init parameter and breaks every existing construction site.
    var emergency_at: String? = nil
    /**
     #301: where this customer came from, and how we came to believe it.

     `var … = nil` for the same reason `emergency_at` above is: a `let`
     optional becomes a REQUIRED memberwise-init parameter and breaks every
     existing construction site.

     On the ROW as well as the detail, because the picker reads the origin back
     off the PATCH response — the server decides that a person's answer is
     'manual', and a client that assumed it would be inventing the one
     distinction the report depends on. CI caught the omission; Swift compiles
     nowhere else.
     */
    var lead_source_id: String? = nil
    var lead_source_origin: String? = nil
    let created_at: String
    let updated_at: String
    /// #722: A PATCH answers with the bare row, so this is nil there; the screens refetch the list. Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil
}

/// Newest-message snippet embedded on every GET /v1/conversations row.
struct ConversationSnippet: Codable, Sendable {
    let id: String
    let direction: String
    let body: String
    let created_at: String
    let has_attachments: Bool
    /// How many attachments ride the last message. Optional so a response from
    /// a server that predates migration 20260724080000 still decodes.
    var attachment_count: Int?
    /// The kind they all share, "file" for a mixed set, nil when there are
    /// none. The inbox labels from THIS instead of guessing a noun.
    var attachment_kind: String?
    /// It never reached them. Only /v1/for-you says so.
    var failed: Bool?
    /// The app sent it by itself, so nobody on the crew has answered.
    var automated: Bool?
    /// The colleague who texted, empty without a name. Nil when it was the reader, the customer or the app.
    var sent_by_name: String?
}

/// GET /v1/conversations row (api_list_conversations RPC).
struct ConversationListItem: Codable, Sendable {
    let id: String
    let company_id: String
    let contact_id: String
    let phone_number_id: String
    let status: String
    let is_spam: Bool
    let assigned_user_id: String?
    let pinned_at: String?
    let pinned_by_user_id: String?
    let last_message_at: String
    let closed_at: String?
    /// #414: set when a customer replied URGENT; badged while the thread is
    /// open. `var … = nil` rather than `let` so it does not become a required
    /// memberwise-init parameter at every existing construction site.
    var emergency_at: String? = nil
    let created_at: String
    let updated_at: String
    let contact: ContactSummary
    @Default<DefaultEmptyList<Tag>> var tags: [Tag]
    @Default<DefaultFalse> var unread: Bool
    let last_message: ConversationSnippet?
    /// When the first text goes, on a conversation that has none yet.
    var first_text_at: String? = nil
    /// #293: when THIS member's deferral brings the thread back, and why they
    /// deferred it. Nil for everyone else — the snooze is mine, the
    /// conversation is the crew's — and nil once the return time has passed,
    /// because the server computes "currently deferred" rather than sweeping
    /// rows on a timer. `var … = nil` so it does not become a required
    /// memberwise-init parameter at every existing construction site.
    var snoozed_until: String? = nil
    var snooze_note: String? = nil
    /// #694: THIS member's mute and follow on the thread. Muted silences push
    /// and email for it, never a ring, an @mention or an assignment. Optional
    /// `var … = nil` so they are not required memberwise-init parameters at
    /// every construction site; read them as `== true`.
    var muted: Bool? = nil
    var muted_until: String? = nil
    var followed: Bool? = nil
    /// #722: The status moves, spam and trash this member may make now. Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil
    /// The latest send failure, cleared when another outbound is accepted.
    var last_outbound_failed_at: String? = nil
    /// Nil from an older API.
    var opted_out: Bool? = nil
}

/// The answer to PUT on a thread's mute (#694).
struct MemberThreadState: Codable, Sendable {
    @Default<DefaultFalse> var muted: Bool
    var muted_until: String?
    @Default<DefaultFalse> var followed: Bool
}

struct AttachmentSummary: Codable, Sendable {
    let id: String
    let content_type: String
    let size_bytes: Int?
    /// Set on a note's files. A customer's photo or file arrives without one.
    var file_name: String? = nil
    /// Who added a note's file: they may delete it.
    var uploaded_by_user_id: String? = nil
    /// A smaller picture stands in for it: for a video, one still of it.
    var has_preview: Bool? = nil
    /// Set while a reported file is on hold (D349).
    var quarantined_at: String? = nil
}

/// The linked-task chip a promoted message / task-linked note carries.
struct MessageTaskLink: Codable, Sendable {
    let id: String
    let title: String
}

/// Somebody else a received text went to (D339).
struct AlsoTo: Codable, Sendable, Equatable {
    let phone_e164: String
    var contact_id: String?
    var name: String?
}

struct Message: Codable, Sendable {
    let id: String
    let conversation_id: String
    let direction: String
    var body: String
    /// nil iff direction='note'.
    ///
    /// `var` so a merge can keep a status a stale page would otherwise walk
    /// backwards (see mergeMessage). The error fields travel with it, since
    /// they describe the state being kept.
    var status: String?
    let segments: Int?
    let encoding: String?
    let sent_by_user_id: String?
    var error_code: String?
    /// #241: why the send failed, in OUR taxonomy rather than the carrier's.
    /// nil on rows written before the column existed — readers use
    /// `failureReasonOf`, which falls back to classifying the code.
    ///
    /// `= nil` rather than a bare optional: without a default it becomes a
    /// REQUIRED memberwise-init parameter and breaks every construction site.
    var error_reason: String? = nil
    var error_detail: String?
    let telnyx_message_id: String?
    let done_at: String?
    let done_by_user_id: String?
    let pinned_at: String?
    let pinned_by_user_id: String?
    let created_at: String
    @Default<DefaultEmptyList<AttachmentSummary>> var attachments: [AttachmentSummary]
    @Default<DefaultFalse> var has_task: Bool
    let promoted_task: MessageTaskLink?
    var promoted_tasks: [MessageTaskLink]? = nil
    let task_id: String?
    let task: MessageTaskLink?
    /// #725: a machine wrote this text, not the teammate in `sent_by_user_id`.
    ///
    /// Declared LAST, with defaults, so the memberwise init every test calls
    /// keeps compiling and an older payload without the key still decodes.
    @Default<DefaultFalse> var automated: Bool = false
    /// #725: which automation (one of `messageAutomations`); nil on a text sent
    /// before it was recorded.
    var automation: String? = nil
    /// #722: What this member may do to the message now (retry). Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil
    var reaction_to_message_id: String? = nil
    var reaction_emoji: String? = nil
    @Default<DefaultFalse> var reaction_removed: Bool = false
    /// When its author last changed a note.
    var edited_at: String? = nil
    /// A quote, a payment request or photos went with it as a private link.
    var public_link_ids: [String?]? = nil
    /// Who else the customer sent it to; nil when it came to us alone.
    var also_to: [AlsoTo]? = nil

    /// Its link can't be written again by hand, so the server sends this text again with a new one.
    var isResentByServer: Bool { public_link_ids?.isEmpty == false }

    /// The one retry affordance rule: API-level failure only (no carrier id),
    /// and never a carrier opt-out block. #722: and the server's list, when the
    /// row carries one, must offer it.
    var retryable: Bool {
        (allowed_actions?.contains("retry") ?? true) &&
            direction == MessageDirection.outbound &&
            status == MessageStatus.failed &&
            telnyx_message_id == nil &&
            // #241: OUR reason, not the vendor's code. This used to compare
            // against a Telnyx constant shipped inside the app.
            isRetryableFailure(failureReasonOf(error_reason, error_code))
    }

    /// The task this message links to — the tap target for the thread's task
    /// indicator (#217): a source message's promoted task, or a task-linked
    /// note's task. Nil when the message carries no task.
    var linkedTaskId: String? {
        promoted_task?.id ?? task?.id ?? task_id
    }
}

/// Contact embed on GET /v1/conversations/:id.
struct ConversationDetailContact: Codable, Sendable {
    let id: String
    let name: String?
    let phone_e164: String
    let address: String?
    let notes: String?
    let consent_source: String?
    let consent_at: String?
    let deleted_at: String?
    /// #228 — the language THIS customer's automated texts go out in.
    ///
    /// Nil means "whatever the business works in", never English. Read through
    /// `MessageLocale.resolve`, never directly.
    let locale: String?
}

enum DefaultViewerText: DefaultCodableProvider {
    static var defaultValue: String { "text" }
}

/// GET /v1/conversations/:id — embeds the first page of messages.
/// #244 — what acknowledging said.
///
/// `already_acknowledged` is not an error: the caller did nothing wrong, and
/// what they need is the NAME so the app can say "Sam has this".
struct AcknowledgeResult: Codable, Sendable {
    var outcome: String = ""
    var kind: String? = nil
    var acknowledged_by: String? = nil
    var acknowledged_at: String? = nil
}

/// #244 — an after-hours page on this thread that nobody has claimed.
///
/// `on_call_name` is resolved server-side: "Dana was told first" is what makes
/// the banner worth reading, and a bare uuid is not.
struct OpenAlert: Codable, Sendable {
    var id: String = ""
    var kind: String = ""
    var on_call_user_id: String? = nil
    var on_call_name: String? = nil
    var created_at: String = ""
}

struct ConversationDetail: Codable, Sendable {
    let id: String
    let company_id: String
    let contact_id: String
    let phone_number_id: String
    let status: String
    let is_spam: Bool
    let assigned_user_id: String?
    /// When this member last had it open. Nil when they never did.
    var last_read_at: String? = nil
    let pinned_at: String?
    let pinned_by_user_id: String?
    let last_message_at: String
    let closed_at: String?
    /// #414 / #565: when a customer's reply here last read as urgent.
    ///
    /// The server has always sent this and this model never asked for it, so the
    /// decoder dropped it and the thread you land on FROM an urgent notification
    /// was the one screen that could not say why you were there. Read through
    /// `isFlaggedUrgent`, never directly — a thread that was urgent and has been
    /// closed is history, not a live mark. `var … = nil` so it does not become a
    /// required memberwise-init parameter at every construction site.
    var emergency_at: String? = nil
    /// #396: when an inbound message here last READ as a plain-English
    /// opt-out. A warning for whoever replies next, never an opt-out — only
    /// the contact can opt out, and only they can lift it. `var … = nil` so it
    /// does not become a required memberwise-init parameter everywhere.
    var opt_out_hint_at: String? = nil
    /// The latest send failure, cleared when another outbound is accepted.
    var last_outbound_failed_at: String? = nil
    let created_at: String
    let updated_at: String
    let contact: ConversationDetailContact
    @Default<DefaultEmptyList<Tag>> var tags: [Tag]
    /// #293: when THIS member's deferral brings the thread back, and why they
    /// deferred it. Nil for everyone else — the snooze is mine, the
    /// conversation is the crew's — and nil once the return time has passed,
    /// because the server computes "currently deferred" rather than sweeping
    /// rows on a timer. `var … = nil` so it does not become a required
    /// memberwise-init parameter at every existing construction site.
    var snoozed_until: String? = nil
    var snooze_note: String? = nil
    /// #293: how it comes back — "snooze" quietly, "follow_up" as something to
    /// chase. Detail only: the list cannot tell "back Thursday" from "chase
    /// them Thursday", and in the thread that is the difference between a
    /// reminder and a nap.
    var snooze_kind: String? = nil
    /// #694: THIS member's mute and follow on the thread. Muted silences push
    /// and email for it, never a ring, an @mention or an assignment. Optional
    /// `var … = nil` so they are not required memberwise-init parameters at
    /// every construction site; read them as `== true`.
    var muted: Bool? = nil
    var muted_until: String? = nil
    var followed: Bool? = nil
    let messages: Page<Message>
    /// #244: nil on nearly every thread, and nil once somebody claims it — an
    /// acknowledged alert is history the timeline already records. `var … = nil`
    /// so it does not become a required memberwise-init parameter at every
    /// existing construction site.
    var open_alert: OpenAlert? = nil
    /// #106: 'note' = read + internal notes only (composer hides SMS mode).
    @Default<DefaultViewerText> var viewer_level: String
    /// #225 / D49: what time it is where the customer is. Resolved server-side
    /// by the same module the send gate uses, so the composer's hint and the
    /// gate's decision cannot disagree. `var … = nil` so it does not become a
    /// required memberwise-init parameter in every fixture.
    var destination_clock: DestinationClock? = nil
    var contact_phone_e164: String? = nil
    var opted_out: Bool? = nil
    var opt_out_source: String? = nil
    /// #250: when the inbound classifier last scored this thread above the
    /// threshold. Never set by a person, and never a reason to hide the
    /// thread — it suppressed the notification and nothing else.
    /// `var … = nil` so it does not become a required memberwise-init
    /// parameter in every fixture.
    var spam_suspected_at: String? = nil
    /// #250: the reasons behind it, so the badge can say WHY. Optional, not
    /// `@Default`: a property wrapper supplies a DECODING fallback but not a
    /// memberwise default, so it would become a required parameter at all six
    /// existing ConversationDetail construction sites.
    var spam_signals: [SpamSignal]? = nil
    /**
     #301: where this customer came from, and how we came to believe it.

     The ORIGIN travels with the id. A source shown without it is exactly the
     "inferred source presented as a fact" #301 forbids — "the truck rang" and
     "a tech says a neighbour sent them" are different kinds of claim.
     */
    var lead_source_id: String? = nil
    var lead_source_origin: String? = nil
    /// #722: The status moves, spam and trash this member may make now. Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil
}

/// #250 — one reason the classifier scored a thread.
///
/// Hand-copied across the wire boundary from
/// apps/api/src/messaging/spam-signals.ts: the scoring never runs on a
/// client, so only the shape travels.
struct SpamSignal: Codable, Sendable, Identifiable {
    @Default<DefaultEmptyString> var key: String
    @Default<DefaultZero> var weight: Int
    /// A full sentence, rendered verbatim.
    @Default<DefaultEmptyString> var why: String

    var id: String { key + why }
}

/// #225 / D49 — the destination's clock, and which rung of the ladder answered.
///
/// `source` matters as much as the hour: an area code is a GUESS that can be
/// wrong (a mobile keeps its code when its owner moves), so a screen shows the
/// provenance rather than presenting an inference as a fact.
struct DestinationClock: Codable, Sendable {
    let timezone: String
    /// 'contact' | 'area_code' | 'company'.
    let source: String?
    let local_hour: Int?
    /// Inside their quiet window, including state rules (Texas Sundays).
    let quiet: Bool?

    var rung: String { source ?? "company" }
    var hour: Int { local_hour ?? 0 }
    var isQuiet: Bool { quiet ?? false }
}

/// #233 — a text that has been written and has not gone yet.
///
/// Deliberately NOT a ``Message``. It has no delivery status, no segments
/// billed and no carrier id, and it may never become one — so it lives in its
/// own table server-side and in its own type here. Nothing that reads messages
/// can then accidentally show an unsent one as sent, which is this feature's
/// worst possible bug: the sender believes a customer was told something they
/// were not.
struct ScheduledMessage: Codable, Sendable, Identifiable {
    let id: String
    let conversation_id: String
    let body: String
    let send_at: String
    /// The DESTINATION's zone, resolved once at schedule time and stored.
    let clock_timezone: String
    /// 'contact' | 'area_code' | 'company' — which rung answered.
    var clock_source: String? = nil
    /// 'pending' | 'held' | 'sent' | 'canceled' | 'expired' | 'failed'.
    let status: String
    /// Why it is not going, in the API's own words. Nil while simply waiting.
    var held_reason: String? = nil
    /// #228 — the same reason as a catalogue key, so it reads in the member's
    /// language. Null on rows written before 2026-08-17; render both through
    /// `scheduledHoldText`.
    var held_reason_key: String? = nil
    var held_at: String? = nil
    /// D317: nobody has said that it may go. Nil from an older API.
    var needs_yes: Bool? = nil
    var expires_at: String? = nil
    var sent_message_id: String? = nil
    var created_by: String? = nil
    var created_at: String? = nil
    /// Who it is going to, embedded by the list route.
    ///
    /// The thread strip does not need this — the customer's name is already in
    /// the header above it — but the workspace view is a list of texts to
    /// DIFFERENT people, and a list of bodies with no names is the surprise
    /// #233 asks us to prevent rather than the answer to it.
    var conversations: ScheduledConversation? = nil
    /// #722: What this member may do to the text now (edit, cancel). Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil
    /// What goes with the words. Nil from an older API.
    var media: [ScheduledMedia]? = nil

    var rung: String { clock_source ?? "company" }
    var isHeld: Bool { status == "held" }
    /// Held, and not stuck: it waits for somebody to press Send.
    var isUnasked: Bool { isHeld && needs_yes == true }
    /// D317: nobody can send it, because they opted out.
    var isOptedOut: Bool { held_reason_key == "domain.scheduledHoldNeedsYesOptedOut" }
}

/// A text that would tell a customer about a change. It goes once somebody presses Send (D317).
struct TextOffer: Codable, Equatable, Sendable, Identifiable {
    let id: String
    var task_id: String? = nil
    let conversation_id: String
    let body: String
    /// Their name, or nil when nobody typed one.
    var recipient: String? = nil
    var phone_e164: String? = nil
    /// When it would go. Nil means at once; it never goes at night, where they are.
    var sends_at: String? = nil
    /// The time it says. Nil when it is about something else.
    var visit: OfferedVisit? = nil
    /// They replied STOP, so Loonext can neither text nor call them about it.
    var opted_out: Bool? = nil
}

/// On the clock the text says it in. With neither `at` nor `on`, the visit is off.
struct OfferedVisit: Codable, Equatable, Sendable {
    var at: String? = nil
    var on: String? = nil
    var timezone: String? = nil
}

/// An offered text that may go, with the words somebody changed.
struct OfferedText: Encodable, Equatable, Sendable {
    let id: String
    var body: String? = nil
}

struct SentText: Decodable, Equatable, Sendable {
    let id: String
    var sends_at: String? = nil
}

struct SentTexts: Decodable, Sendable {
    let sent: [SentText]
}

struct ScheduledMedia: Codable, Sendable {
    let content_type: String
}

struct ScheduledConversation: Codable, Sendable {
    var contacts: ScheduledContact? = nil
}

/// NOT Equatable, deliberately. `@Default` is a property WRAPPER, and a
/// wrapper type is not itself Equatable — so synthesised conformance fails with
/// "does not conform to protocol", which only CI's iOS job can see. Nothing
/// compares these by value; `ScheduledMessage` is Identifiable, which is what
/// the lists actually need.
struct ScheduledContact: Codable, Sendable {
    var name: String? = nil
    @Default<DefaultEmptyString> var phone_e164: String
}

/// #237 — one appointment-reminder rule: how long before a job it goes, and
/// what it says.
struct ReminderRule: Codable, Sendable, Identifiable, Hashable {
    var id: String? = nil
    var offset_minutes: Int
    var body: String
    var enabled: Bool = true

    /// SwiftUI needs a stable identity for a row that has not been saved yet,
    /// and a new rule has no server id. The offset is unique within a
    /// workspace by construction — two rules at the same one would be the same
    /// reminder arriving twice — so it identifies a row for as long as one
    /// exists on screen.
    var rowId: Int { offset_minutes }
}

/// GET /v1/appointment-reminders.
struct ReminderRulesResponse: Codable, Sendable {
    var rules: [ReminderRule] = []
    /// What the workspace WOULD get. Offered, never applied.
    var suggested: [ReminderRule] = []
    var cap: Int = 2
}

/// PUT /v1/appointment-reminders — the whole set at once.
struct ReminderRulesBody: Codable, Sendable {
    let rules: [ReminderRule]
}

struct ReminderRulesSaved: Codable, Sendable {
    var rules: [ReminderRule] = []
    var replanned_jobs: Int?
}

/// GET /v1/scheduled-messages.
struct ScheduledMessagePage: Codable, Sendable {
    let scheduled_messages: [ScheduledMessage]
}

/// POST /v1/scheduled-messages, and PATCH of one.
struct ScheduledMessageEnvelope: Codable, Sendable {
    let scheduled_message: ScheduledMessage
}

struct ScheduledCancellationReceipt: Decodable, Sendable {
    let canceled_at: String
}

struct ConversationEvent: Codable, Sendable {
    let id: String
    let conversation_id: String
    /// nil = system.
    let actor_user_id: String?
    let type: String
    let payload: JSONValue
    let created_at: String
    var voicemail_intake: VoicemailIntake? = nil
    var voicemail_task: VoicemailTaskDraft? = nil
}

struct ReadReceipt: Codable, Sendable {
    let conversation_id: String
    let user_id: String
    let last_read_at: String
}

/// POST /v1/conversations (compose) response.
struct ComposeResult: Codable, Sendable {
    let conversation: Conversation
    /// Nil when the text was scheduled rather than sent.
    let message: Message?
}

struct Template: Codable, Sendable {
    let id: String
    let name: String
    let body: String
    /// #274: the crew's own grouping. Free text and optional — a taxonomy we
    /// imposed would be ignored, and a category is worth typing at thirty
    /// templates and friction at five.
    var category: String?
    let created_by: String?
    /// #419: who last edited this shared copy.
    let updated_by: String?
    /// #419: that editor's display name, resolved SERVER-side (#191
    /// attribution) so the three clients cannot disagree. Null when the id
    /// resolves to nobody — a member who has left, or an edit predating the
    /// column — and the row then omits the attribution rather than guessing.
    let updated_by_name: String?
    let created_at: String
    let updated_at: String
}

/// GET /v1/attachments/:id/url — short-lived signed URL; never cache.
struct AttachmentUrl: Codable, Sendable {
    let url: String
    let expires_at: String
}

/// POST /v1/attachments/:id/report — #317. The response is the resulting state
/// rather than an ack, so a second report (a no-op, because two techs flagging
/// the same file is the normal case) still answers with the truth.
struct AttachmentReport: Codable, Sendable {
    let id: String
    let quarantined: Bool
}

/// A generic (note/task) attachment row (D19; upload door is notes-only).
struct Attachment: Codable, Sendable {
    let id: String
    let owner_type: String
    let owner_id: String
    let conversation_id: String?
    let file_name: String?
    let content_type: String?
    let size_bytes: Int?
    let created_at: String
    var uploaded_by_user_id: String? = nil
}

/// One item from GET /v1/conversations/:id/attachments or /v1/contacts/:id/attachments.
struct GalleryItem: Codable, Sendable {
    let id: String
    let source: String
    let kind: String
    let file_name: String?
    let content_type: String?
    let size_bytes: Int?
    let created_at: String
    let url: String
}

/// Outbound media item for compose/send (base64 inline, jpeg/png/gif ≤1MB).
struct OutboundMedia: Codable, Equatable, Sendable {
    let content_type: String
    let base64: String
}

/// #275 — what POST /v1/conversations/bulk returns.
///
/// `previous` stays a raw `[String: JSONValue]` on purpose: the server decides
/// which field an action records, the client hands it straight back to build the
/// undo, and narrowing it here would mean this file changes every time an action is
/// added. `applied.count` is the only number that describes reality — `matched` can
/// be larger (the cap), and rows that could not be reached are in `failed`.
///
/// Decoded by hand rather than with the `@Default` wrappers: every field is
/// optional-with-a-fallback, so a response shaped slightly differently by a newer
/// Worker degrades to "nothing happened" instead of throwing inside an inbox.
struct BulkAppliedRow: Decodable, Sendable, Equatable {
    let id: String
    let previous: [String: JSONValue]

    init(id: String, previous: [String: JSONValue] = [:]) {
        self.id = id
        self.previous = previous
    }

    private enum CodingKeys: String, CodingKey { case id, previous }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        previous =
            try container.decodeIfPresent([String: JSONValue].self, forKey: .previous) ?? [:]
    }
}

struct BulkFailedRow: Decodable, Sendable, Equatable {
    let id: String
    let reason: String

    init(id: String, reason: String) {
        self.id = id
        self.reason = reason
    }

    private enum CodingKeys: String, CodingKey { case id, reason }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        reason = try container.decodeIfPresent(String.self, forKey: .reason) ?? "not_found"
    }
}

/// #478 — what POST /v1/tasks/bulk returns.
///
/// A typealias rather than a second struct: the shape is identical by design,
/// so one renderer reads both and `bulkResultMessage` takes either. Declaring
/// it separately would be a second place for the contract to drift.
typealias BulkTasksResult = BulkConversationsResult

struct BulkConversationsResult: Decodable, Sendable {
    let action: String
    let matched: Int
    let applied: [BulkAppliedRow]
    let failed: [BulkFailedRow]
    let capped: Bool
    /// Texts for the customers whose visit was deleted. Only tasks have them.
    let offers: [TextOffer]

    init(
        action: String = "",
        matched: Int = 0,
        applied: [BulkAppliedRow] = [],
        failed: [BulkFailedRow] = [],
        capped: Bool = false,
        offers: [TextOffer] = []
    ) {
        self.action = action
        self.matched = matched
        self.applied = applied
        self.failed = failed
        self.capped = capped
        self.offers = offers
    }

    private enum CodingKeys: String, CodingKey {
        case action, matched, applied, failed, capped, offers
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        action = try container.decodeIfPresent(String.self, forKey: .action) ?? ""
        matched = try container.decodeIfPresent(Int.self, forKey: .matched) ?? 0
        applied =
            try container.decodeIfPresent([BulkAppliedRow].self, forKey: .applied) ?? []
        failed = try container.decodeIfPresent([BulkFailedRow].self, forKey: .failed) ?? []
        capped = try container.decodeIfPresent(Bool.self, forKey: .capped) ?? false
        offers = try container.decodeIfPresent([TextOffer].self, forKey: .offers) ?? []
    }
}
