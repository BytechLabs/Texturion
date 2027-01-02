import Foundation

/// Pure push-payload logic (no UIKit/Firebase imports — unit-tested in
/// LoonextTests, mirroring the Android push/PushPayload.kt + its JVM tests).
///
/// The server push contract (apps/api/src/notifications — inbound.ts,
/// missed-call.ts, incoming-call.ts, fanned out natively via fcm.ts) is
/// `{title, body, url}` plus `kind: 'call'` for the 30s push-to-wake ring
/// (#135). On iOS the payload arrives as an APNs ALERT via FCM's bridge:
/// `aps {alert: {title, body}}` plus the same custom data keys
/// (`url`, `kind`, and `title`/`body` duplicated as data). Malformed payloads
/// still parse to a calm generic notice — a push is never silently dropped
/// (web sw.js parity).

/// Deep-link constants — the only origin push deep links may target.
enum PushLink {
    static let appOrigin = AppConfig.appOrigin.absoluteString
    /// Default deep link when a push carries no usable url.
    static let fallbackDeepLink = appOrigin + "/inbox"
}

/// Structural `kind` discriminator values. `call` is live today
/// (incoming-call.ts); `missed_call` is the discriminator the native sender
/// sets so missed calls carry their own category.
enum PushKind {
    static let call = "call"
    static let callEnd = "call_end"
    static let missedCall = "missed_call"
    static let escalation = "escalation"
    static let voicemail = "voicemail"
    /// A task the reader is assigned, shortly before (or after) its due date.
    static let taskDue = "task_due"

    /// A teammate handed the reader a conversation, or a whole selection of
    /// them at once (#515). One value for both: the reader's next move is
    /// identical either way, and the link already says which it was.
    static let conversationAssigned = "conversation_assigned"

    /// A teammate put a job on the reader's name (#515).
    static let taskAssigned = "task_assigned"
    /// A change to a task the reader follows (#689 D): taken off it, its time
    /// moved, finished, reopened, commented on.
    static let taskUpdate = "task_update"

    /// #564: a customer replying URGENT. Sent on the NATIVE payload only
    /// (inbound.ts) — the service worker has no channels to pick from.
    static let emergency = "emergency"

    /// #607: a customer paid, was refunded, or their bank pulled the money
    /// back. ONE kind for all three — this discriminator decides WHERE a push
    /// lands and all three belong in the same place.
    static let payment = "payment"
}

/// Category identifiers — the iOS analogue of the Android notification
/// channel ids (same constants, so the parse tests mirror 1:1). Remote alert
/// pushes are rendered by the system; these categorize parsed content for
/// foreground-presentation decisions and any locally posted notifications.
enum PushCategory {
    static let messages = "messages"
    static let missedCalls = "missed_calls"
    static let incomingCalls = "incoming_calls"

    /// Task reminders. Android has had this channel since #237 for a stated
    /// reason — "a busy inbox is the first thing someone mutes, and a due-date
    /// reminder is time-critical in a way an inbox notification is not" — and
    /// this platform declared the `task_due` kind while routing it nowhere, so an
    /// iPhone presented a reminder exactly like a customer text. Found by
    /// scripts/check-push-kinds.mjs on its first run (#564).
    static let taskReminders = "task_reminders"

    /// Being HANDED work, as distinct from being reminded about work you
    /// already had (#515). Separate from `messages` for the same reason the
    /// Android channel is: the inbox is the first thing a busy crew silences,
    /// and somebody putting a job on your name is the alert that must survive
    /// that.
    static let assignments = "assignments"

    /// #564: a customer said their job is urgent. On this platform the loudness
    /// itself is server-side — the payload carries an `interruption-level` of
    /// time-sensitive so a Focus lets it through — and this category is what
    /// foreground presentation and any locally posted copy branch on. Android's
    /// twin is a real high-importance channel.
    static let emergency = "emergency"

    /// #607: money moving on a job — paid, refunded, or pulled back by a bank.
    /// Separate from `messages` for the same reason Android's channel is: the
    /// inbox is what a crew mutes on a busy afternoon, and a deposit landing is
    /// the one alert somebody is actively waiting on while they decide whether
    /// to start work.
    static let payments = "payments"
}

/// One parsed, display-ready push.
struct PushContent: Sendable, Equatable {
    /// Raw `kind` value, nil when absent — branch structurally, never on text.
    let kind: String?
    let title: String
    let body: String
    /// A normalized deep link on `PushLink.appOrigin`, if present.
    let url: String?
    /// Coalescing tag: repeats for one thread/call replace, not stack (#149).
    /// On iOS remote pushes coalescing is server-side (apns-collapse-id);
    /// the tag still keys client-side handling.
    let tag: String
    /// Category this push belongs to (`PushCategory`).
    let category: String

    var isCall: Bool { kind == PushKind.call }
    var isCallEnd: Bool { kind == PushKind.callEnd }

    /// `call` query param from the wake link (`/calls?call=<call_session_id>`).
    var callSessionId: String? { url.flatMap { linkedCallId(queryParam(url: $0, name: "call")) } }
    var transferId: String? { isCall ? url.flatMap { linkedId(url: $0, name: "transfer") } : nil }
}

/// Parse a push data map into displayable content. Every field is optional on
/// the wire; missing/garbage input degrades to a generic notice in the
/// Messages category without a navigation request.
///
/// #228: `locale` is last and defaulted, so `NotificationsPushPayloadTests` —
/// which pins the English fallbacks against the Android twin — keeps calling
/// this unchanged. The two banners the fallbacks replace are the server's own
/// words and are translated there.
func parsePush(_ data: [String: String], _ locale: String? = nil) -> PushContent {
    let kind = trimmedNonEmpty(data["kind"])
    let url = normalizeDeepLink(data["url"])
    let title = trimmedNonEmpty(data["title"])
    let body = data["body"]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let tag = trimmedNonEmpty(data["tag"])
        ?? coalescingTag(kind: kind, normalizedUrl: url ?? PushLink.fallbackDeepLink)

    if kind == PushKind.call {
        return PushContent(
            kind: kind,
            title: title ?? AppStrings.translate(locale, "shell.pushCallTitle"),
            body: body.isEmpty
                ? AppStrings.translate(locale, "shell.pushCallBody")
                : body,
            url: url,
            tag: tag,
            category: PushCategory.incomingCalls
        )
    }
    return PushContent(
        kind: kind,
        title: title ?? "Loonext",
        body: body.isEmpty
            ? AppStrings.translate(locale, "shell.pushGenericBody")
            : body,
        url: url,
        tag: tag,
        category: pushCategory(for: kind, alertId: trimmedNonEmpty(data["alert_id"]))
    )
}

/// Which category a parsed push belongs to. An unknown `kind` is a newer
/// server than this build, so it lands in Messages rather than being dropped.
private func pushCategory(for kind: String?, alertId: String?) -> String {
    switch kind {
    // #564: not Messages. On Android that distinction is a channel a crew can
    // leave on while muting the inbox; here it is what stops an urgent text
    // being presented exactly like "on my way?".
    case PushKind.emergency, PushKind.escalation:
        return PushCategory.emergency
    // #607: money is not a message, and on the Messages category a deposit was
    // presented exactly like "on my way?".
    case PushKind.payment:
        return PushCategory.payments
    case PushKind.missedCall:
        return alertId == nil ? PushCategory.missedCalls : PushCategory.emergency
    case PushKind.voicemail:
        return PushCategory.missedCalls
    case PushKind.taskDue:
        return PushCategory.taskReminders
    case PushKind.conversationAssigned, PushKind.taskAssigned, PushKind.taskUpdate:
        return PushCategory.assignments
    default:
        return PushCategory.messages
    }
}

/// Normalize a push deep link (web sw.js + Android parity):
/// - relative paths resolve against `PushLink.appOrigin`
/// - legacy `/conversations/{id}` becomes `/inbox/{id}`
/// - query strings are preserved (the `/calls?call=…` wake link needs its param)
/// - missing, foreign-origin or unparseable URLs cannot route
func normalizeDeepLink(_ raw: String?) -> String? {
    let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !trimmed.isEmpty, !trimmed.hasPrefix("//") else { return nil }
    let absolute = trimmed.hasPrefix("/") ? PushLink.appOrigin + trimmed : trimmed
    guard let components = URLComponents(string: absolute),
          components.scheme == AppConfig.appOrigin.scheme,
          components.host == AppConfig.appOrigin.host,
          components.port == AppConfig.appOrigin.port,
          !components.percentEncodedPath.isEmpty
    else { return nil }

    var path = components.percentEncodedPath
    // Legacy exactly-one-segment thread path → the current inbox shape.
    let legacyPrefix = "/conversations/"
    if path.hasPrefix(legacyPrefix) {
        let id = path.dropFirst(legacyPrefix.count)
        if !id.isEmpty, !id.contains("/") {
            path = "/inbox/\(id)"
        }
    }
    let query = components.percentEncodedQuery.map { "?\($0)" } ?? ""
    // The setting a link points at, as in `/settings/usage#spending-cap`.
    let setting = components.percentEncodedFragment.flatMap {
        $0.range(of: "^[a-z-]{1,64}\\z", options: .regularExpression) == nil ? nil : "#\($0)"
    } ?? ""
    return PushLink.appOrigin + path + query + setting
}

/// Derive the coalescing tag from a NORMALIZED url:
/// - calls tag per call SESSION (#149: two concurrent calls are two
///   notifications; repeats for one call replace each other)
/// - thread pushes tag per conversation (repeat texts in one thread coalesce)
/// - anything else tags per deep link
func coalescingTag(kind: String?, normalizedUrl: String) -> String {
    if kind == PushKind.call {
        if let session = linkedCallId(queryParam(url: normalizedUrl, name: "call")) {
            return "call:\(session)"
        }
        return "call:\(normalizedUrl)"
    }
    if let conversation = conversationId(fromNormalizedUrl: normalizedUrl) {
        return "conversation:\(conversation)"
    }
    return "notice:\(normalizedUrl)"
}

/// The `/inbox/{id}` segment of a normalized deep link, nil for non-thread
/// links. Used for tag coalescing and foreground-banner suppression when the
/// user is already viewing that thread.
func conversationId(fromNormalizedUrl url: String) -> String? {
    let prefix = PushLink.appOrigin + "/inbox/"
    guard url.hasPrefix(prefix) else { return nil }
    let id = url.dropFirst(prefix.count).prefix { $0 != "/" && $0 != "?" && $0 != "#" }
    return id.isEmpty ? nil : String(id)
}

func outboxNoticeTag(_ conversationId: String) -> String {
    "outbox:\(conversationId)"
}

func conversationNotificationTags(_ conversationId: String) -> Set<String> {
    [
        "conversation:\(conversationId)",
        "emergency:\(conversationId)",
        "lead-chase:1:\(conversationId)",
        "lead-chase:2:\(conversationId)",
        outboxNoticeTag(conversationId),
    ]
}

/// First value of a query parameter, percent-decoded; nil when absent or
/// empty. (No `+`-as-space decoding — session ids never carry it.)
func queryParam(url: String, name: String) -> String? {
    guard let items = URLComponents(string: url)?.queryItems,
          let item = items.first(where: { $0.name == name }),
          let value = item.value,
          !value.isEmpty
    else { return nil }
    return value
}

/// An id that arrived from outside the app, in a link or a notification. Every
/// record of ours is named by a UUID, so anything else names nothing. The
/// answer is the UUID written the way the server writes it.
func linkedId(_ raw: String?) -> String? {
    raw.flatMap(UUID.init(uuidString:))?.uuidString.lowercased()
}

func linkedId(url: String, name: String) -> String? {
    linkedId(queryParam(url: url, name: name))
}

/// A call is named by the phone carrier. Its ids are UUIDs today, but nothing
/// promises that, so any plain token of its kind (`v3:abc`) is one too.
func linkedCallId(_ raw: String?) -> String? {
    if let id = linkedId(raw) { return id }
    guard let raw, raw.range(of: "^[A-Za-z0-9:_-]{1,128}\\z", options: .regularExpression) != nil else { return nil }
    return raw
}

// MARK: - Routing

/// A navigation request parsed from a notification tap / universal link —
/// the same URL shapes the Android MainActivity routes:
/// `https://app.loonext.com/inbox/{conversationId}` and
/// `https://app.loonext.com/calls?call={call_session_id}`.
enum PushRoute: Equatable, Sendable {
    /// [taskId] rides along on a task reminder, whose link opens the job over
    /// the customer's thread.
    case thread(conversationId: String, taskId: String? = nil, messageId: String? = nil)
    /// A task with no thread behind it: its own page carries the same panel.
    case task(taskId: String)
    case tasks
    case myTasks
    case planner(day: String?)
    case calls(sessionId: String?, transferId: String? = nil)
    case callback(number: String, companyId: String, userId: String)
    case settings(section: SettingsSection?, anchor: String? = nil)
    case inbox
    case myInbox(line: String?)
    case forYou
}

func pushSettingsSection(_ slug: String?) -> SettingsSection? {
    switch slug?.trimmingCharacters(in: .whitespacesAndNewlines) {
    case "billing": .billing
    case "payments": .payments
    case "numbers": .numbers
    case "blocked-numbers": .blockedNumbers
    case "audit-log": .auditLog
    case "usage": .usage
    case "team": .team
    case "workspace": .workspace
    case "templates": .templates
    case "notifications": .notifications
    case "devices": .devices
    case "help": .help
    case "ai": .ai
    case "whats-new": .whatsNew
    case "profile", "account": .account
    case "business-hours": .hours
    // The away reply had a page of its own before it joined the automatic texts.
    case "automatic-texts", "away-reply": .automaticTexts
    case "missed-calls": .calling
    default: nil
    }
}

/// Only what is assigned to the reader, for a notice about several at once.
private func isMine(_ url: String) -> Bool { queryParam(url: url, name: "assignee") == "me" }

/// Parse a push or universal link into a route. A missing or invalid URL
/// leaves the current screen in place. A link whose id is not one of ours
/// opens the list that record would be in.
func parsePushRoute(url: String?) -> PushRoute? {
    guard let normalized = normalizeDeepLink(url),
          let components = URLComponents(string: normalized) else { return nil }
    let segments = components.percentEncodedPath.split(separator: "/").map(String.init)
    if segments.count >= 2, segments[0] == "inbox" || segments[0] == "conversations",
       let conversationId = linkedId(segments[1]) {
        // A task reminder links to the JOB over its customer's thread, so the
        // query decides what opens on top. Reading only the path left the
        // reader in the thread with the address and checklist still a search
        // away, which is what the link exists to save them.
        return .thread(
            conversationId: conversationId,
            taskId: linkedId(url: normalized, name: "task"),
            messageId: linkedId(url: normalized, name: "message")
        )
    }
    if segments.first == "inbox" || segments.first == "conversations" {
        return isMine(normalized) ? .myInbox(line: linkedId(url: normalized, name: "line")) : .inbox
    }
    if segments == ["tasks", "planner"] {
        // A day that doesn't exist would come back as another one.
        let day = queryParam(url: normalized, name: "day")
        return .planner(day: day.flatMap { PlannerClock.key(PlannerClock.day($0)) == $0 ? $0 : nil })
    }
    if segments.first == "tasks" {
        // Saved views have no screen of their own to land on.
        let fromPath = segments.count >= 2 ? segments[1] : nil
        guard let taskId = linkedId(url: normalized, name: "task") ?? linkedId(fromPath) else {
            return isMine(normalized) ? .myTasks : .tasks
        }
        return .task(taskId: taskId)
    }
    if segments.first == "calls" {
        // #336: a call now has an address, so `/calls/<session>` is a real link
        // somebody can be handed. The PATH wins over the `?call=` param: the
        // query form is the ring-wake link a push sends, and a path segment is
        // only ever present when a human followed a permalink to one call.
        //
        // Before this, `/calls/<session>` matched here and then read only the
        // query — so a permalink resolved to the empty calls list, which is
        // the dead-end tap this table exists to prevent.
        let fromPath = segments.count >= 2 ? linkedCallId(segments[1].removingPercentEncoding) : nil
        let sessionId = fromPath ?? linkedCallId(queryParam(url: normalized, name: "call"))
        let transferId = fromPath == nil && sessionId != nil ? linkedId(url: normalized, name: "transfer") : nil
        return .calls(sessionId: sessionId, transferId: transferId)
    }
    if segments.first == "settings" {
        return .settings(section: pushSettingsSection(segments.dropFirst().first), anchor: components.fragment)
    }
    if segments.first == "for-you" {
        return .forYou
    }
    return nil
}

// MARK: - APNs userInfo extraction

/// Flatten a notification's `userInfo` into the `[String: String]` data map
/// `parsePush` expects: string-valued custom keys pass through (`url`,
/// `kind`, and FCM's duplicated `title`/`body`); the `aps` dictionary and
/// other non-string values are dropped. `fallbackTitle`/`fallbackBody` (the
/// rendered `aps.alert` off UNNotificationContent) fill in only when the data
/// keys are absent — mirrors the Android notification-only fallback merge.
func pushData(
    fromUserInfo userInfo: [AnyHashable: Any],
    fallbackTitle: String = "",
    fallbackBody: String = ""
) -> [String: String] {
    var data: [String: String] = [:]
    for (key, value) in userInfo {
        if let key = key as? String, let value = value as? String {
            data[key] = value
        }
    }
    if data["title"] == nil, !fallbackTitle.isEmpty {
        data["title"] = fallbackTitle
    }
    if data["body"] == nil, !fallbackBody.isEmpty {
        data["body"] = fallbackBody
    }
    return data
}

private func trimmedNonEmpty(_ value: String?) -> String? {
    guard let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines),
          !trimmed.isEmpty
    else { return nil }
    return trimmed
}
