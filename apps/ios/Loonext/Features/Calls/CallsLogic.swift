import Foundation

/// Pure call-display helpers — a Swift port of the Android
/// `features/calls/CallsLogic.kt` (itself a port of the web's
/// lib/format/call.ts + voicemail-player screeningLabel), kept free of UI
/// imports so they unit-test without a device.

/// #516 — the Note control's title while its conversation link is still being
/// found, mirroring Android's `noteControlLabel`.
///
/// A plain greyed "Note" read as broken to the founder (#202), and an absent
/// one read as a missing feature (#516). Saying "Linking…" says which of the
/// two this is, and stops saying it the moment the lookup gives up so the
/// control never promises a wait that is already over.
func noteControlLabel(linked: Bool, resolving: Bool) -> String {
    !linked && resolving ? "Linking…" : "Note"
}

/// Who called: contact > CNAM dip > formatted number, else nil.
func knownCaller(_ call: Call) -> String? {
    if let contact = call.contact_name, !contact.isBlank { return contact }
    if let cnam = call.caller_name, !cnam.isBlank { return cnam }
    if let number = call.caller_e164, !number.isBlank { return formatPhone(number) }
    return nil
}

/// `knownCaller`, or "Unknown caller" in the reader's language.
func callerDisplayName(_ call: Call, locale: String?) -> String {
    knownCaller(call) ?? AppStrings.translate(locale, "contactsTasks.callUnknownCaller")
}

/// Whether a call can ring this phone: a line to be called on, and a role that
/// takes calls.
func canBeRung(role: String?, me: Me, companyId: String) -> Bool {
    guard MemberRole.has(role, Capability.conversationsSend),
          let company = me.company, company.id == companyId else { return false }
    return company.numbers.contains { $0.number_e164?.isBlank == false }
}

/// Who a VoIP push says is calling. The push's own number is the workspace's
/// line, so our server puts the caller in the name: "Dana Smith +16045550109",
/// or the number alone. A name without a number is the phone network's name for
/// the line, never a caller.
func pushedCallerIdentity(
    number: String,
    name: String,
    workspaceNumbers: Set<String>?,
    locale: String
) -> (name: String, number: String) {
    if let mark = name.range(of: #"\+[1-9][0-9]{6,14}$"#, options: .regularExpression) {
        let caller = String(name[mark])
        if caller != Nanp.normalize(number) ?? number {
            let known = name[..<mark.lowerBound].trimmingCharacters(in: .whitespaces)
            return (known.isEmpty ? formatPhone(caller) : known, caller)
        }
    }
    let normalized = Nanp.normalize(number) ?? number
    guard let workspaceNumbers, !workspaceNumbers.isEmpty, !number.isBlank,
          !workspaceNumbers.contains(normalized) else {
        return (AppStrings.translate(locale, "shell.pushCallTitle"), "")
    }
    return (name.isBlank ? formatPhone(normalized) : name, normalized)
}

/// "4m 32s" / "58s" — talk time for answered calls (never ring time).
func formatCallDuration(_ seconds: Int, locale: String? = nil) -> String {
    let whole = max(0, seconds)
    // #570: hours were missing, so a three-hour call read as "183m 12s". Nothing
    // caps talk time — the call code's timeouts bound RINGING and a transfer, not a
    // connected call. Past an hour the seconds are dropped: "3h 3m 12s" is three
    // facts where the reader wanted one. Under an hour they stay, because 58s
    // against 4m 32s is exactly what somebody is scanning for.
    let hours = whole / 3600
    let minutes = (whole % 3600) / 60
    let rest = whole % 60
    func unit(_ key: String, _ count: Int) -> String {
        AppStrings.translate(locale, key, ["count": String(count)])
    }
    if hours > 0 {
        let main = unit("shell.callDurationHours", hours)
        return minutes > 0 ? main + " " + unit("shell.callDurationMinutes", minutes) : main
    }
    if minutes > 0 {
        let main = unit("shell.callDurationMinutes", minutes)
        return rest > 0 ? main + " " + unit("shell.callDurationSeconds", rest) : main
    }
    return unit("shell.callDurationSeconds", rest)
}

/// #721: why no phone rang, in the web's words (checked against
/// `vectors/call-routing.json`); nil when the call rang or predates the column.
func callRoutingReason(_ routing: String?, _ locale: String? = nil) -> String? {
    let key: String
    switch routing {
    case "blocked": key = "shell.callRoutingBlocked"
    case "line_busy": key = "shell.callRoutingLineBusy"
    case "screened": key = "shell.callRoutingScreened"
    case "after_hours": key = "shell.callRoutingAfterHours"
    case "paused": key = "shell.callRoutingPaused"
    case "over_cap": key = "shell.callRoutingOverCap"
    case "nobody_reachable": key = "shell.callRoutingNobodyReachable"
    default: return nil
    }
    return AppStrings.translate(locale, key)
}

/// #725: how a call finished, in the web's words (checked against
/// `vectors/call-end-reasons.json`). Nil for the plain endings and for an unknown reason.
func callEndReason(_ reason: String?, _ locale: String? = nil) -> String? {
    let key: String
    switch reason {
    case "caller_hung_up": key = "shell.callEndedCallerHungUp"
    case "no_answer_in_time": key = "shell.callEndedNoAnswerInTime"
    case "declined_by_everyone": key = "shell.callEndedDeclinedByEveryone"
    case "nobody_reachable": key = "shell.callEndedNobodyReachable"
    case "rejected_blocked": key = "shell.callEndedRejectedBlocked"
    case "rejected_over_limit": key = "shell.callEndedRejectedOverLimit"
    case "line_paused": key = "shell.callEndedLinePaused"
    case "stuck_call_cleaned_up": key = "shell.callEndedStuckCallCleanedUp"
    case "intent_expired": key = "shell.callEndedIntentExpired"
    case "voicemail_failed": key = "shell.callEndedVoicemailFailed"
    case "carrier_refused": key = "shell.callEndedCarrierRefused"
    case "placer_hung_up": key = "shell.callEndedPlacerHungUp"
    case "customer_hung_up": key = "shell.callEndedCustomerHungUp"
    default: return nil
    }
    return AppStrings.translate(locale, key)
}

/// Where the call went beats how it ended: "After hours" over "The caller hung up".
func callWhyLine(_ call: Call, _ locale: String? = nil) -> String? {
    callRoutingReason(call.routing, locale)
        // A voicemail already says that nobody answered.
        ?? (call.outcome == CallOutcome.voicemail ? nil : callEndReason(call.ended_reason, locale))
}

/// The row's plain-language outcome line (web parity). Outbound speaks from
/// the crew's side ("You called…", "Called, no answer" — nothing was missed by the
/// crew). A null outcome is a session still in flight. #191: an answered call
/// names the acting member (placer/answerer) when the server resolved one, so a
/// crew's log doesn't mis-attribute every member's call to the viewer.
/// `withReason` is false for a blocked caller, where why nobody answered is no news.
/// `times` is how many calls nobody picked up the line stands for. Why each ended is on its own page.
func callOutcomeLabel(
    _ call: Call, locale: String? = nil, withReason: Bool = true, times: Int = 1
) -> String {
    let outbound = call.direction == "outbound"
    let duration = call.forward_seconds > 0
        ? ", \(formatCallDuration(call.forward_seconds, locale: locale))"
        : ""
    let actor = call.answered_by_name
    let why = withReason ? callWhyLine(call, locale).map { ". \($0)" } ?? "" : ""
    func say(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }

    if times > 1 {
        return say(outbound ? "shell.outcomeNoAnswerTimes" : "shell.outcomeMissedTimes", ["count": String(times)])
    }
    switch call.outcome {
    case CallOutcome.missed:
        return outbound ? say("shell.outcomeNoAnswer") : say("shell.outcomeMissed") + why
    case CallOutcome.voicemail:
        return say("shell.callHistoryVoicemail") + why
    case CallOutcome.answered:
        if let actor {
            let key = outbound ? "shell.callHistoryPlacedBy" : "shell.callHistoryAnsweredBy"
            return say(key, ["name": actor]) + duration
        }
        return say(outbound ? "shell.callHistoryYouCalled" : "shell.outcomeAnswered") + duration
    default:
        return say(outbound ? "shell.callHistoryCalling" : "shell.outcomeInProgress")
    }
}

/// Message goes to the thread, or starts a text to the number.
func callCanMessage(_ call: Call) -> Bool {
    call.conversation_id != nil || (call.caller_e164.map { !$0.isBlank } ?? false)
}

/// Call back rings the conversation, the contact, or the number.
func callCanCallBack(_ call: Call) -> Bool {
    // #722: and the server's list, when the row carries one, must offer it.
    let canReach = call.conversation_id != nil || call.contact_id != nil || !(call.caller_e164?.isBlank ?? true)
    return canReach && call.allowed_actions.allows("call_back")
}

/// #734: whether a row draws Call back. A missed call or a voicemail wants one
/// until somebody has talked to them; any other call opens its page. Mirrors the
/// web's callWantsCallBack.
func callWantsCallBack(_ call: Call) -> Bool {
    call.direction != "outbound"
        && (call.outcome == CallOutcome.missed || call.outcome == CallOutcome.voicemail)
        && call.returned != true
        && callCanCallBack(call)
}

/// #725: the reasons the calls list can be narrowed to: every routing and every
/// end reason, from the shared lists. Anything else in a link is ignored.
let callRoutingFilters: Set<String> = [
    "blocked", "line_busy", "screened", "after_hours", "paused", "over_cap",
    "nobody_reachable", "rang",
]
let callEndReasonFilters: Set<String> = [
    "answered", "caller_hung_up", "no_answer_in_time", "declined_by_everyone",
    "nobody_reachable", "left_voicemail", "rejected_blocked", "rejected_over_limit",
    "line_paused", "stuck_call_cleaned_up", "intent_expired", "voicemail_failed",
    "carrier_refused", "placer_hung_up", "customer_hung_up", "no_answer",
]

func isCallReasonFilter(_ value: String?) -> Bool {
    guard let value else { return false }
    return callRoutingFilters.contains(value) || callEndReasonFilters.contains(value)
}

/// The chip's words: the routing wording first (as on a row), else the end
/// reason, else the id.
func callReasonLabel(_ reason: String, _ locale: String? = nil) -> String {
    callRoutingReason(reason, locale) ?? callEndReason(reason, locale) ?? reason
}

/// #725: how many calls a reason touched. The settings notes stay silent at zero.
func callEffectCount(_ effects: CallEffects?, _ reason: String) -> Int {
    effects?.counts[reason] ?? 0
}

/// The honest transcript state (web `transcriptState`): the words when there
/// are some, else which of the four not-transcribed sentences is true. `muted`
/// means the page is talking, not the caller. Nil when the call left no voicemail:
/// the page draws no card to say so.
struct CallTranscriptState: Equatable {
    let key: String?
    let text: String?
    let muted: Bool
}

func callTranscriptState(_ call: Call) -> CallTranscriptState? {
    if let words = call.voicemail_transcript, !words.isBlank {
        return CallTranscriptState(key: nil, text: words, muted: false)
    }
    if call.has_voicemail != true {
        guard call.outcome == CallOutcome.voicemail else { return nil }
        return CallTranscriptState(key: "shell.transcriptRecordingLost", text: nil, muted: true)
    }
    let key = call.voicemail_transcript_attempted_at != nil
        ? "shell.transcriptNoWords"
        : "shell.transcriptNotYet"
    return CallTranscriptState(key: key, text: nil, muted: true)
}

/// Which way the call went, and a voicemail's own sign.
func callDirectionSymbol(_ call: Call) -> String {
    if call.direction == "outbound" { return "phone.arrow.up.right" }
    if call.outcome == CallOutcome.missed { return "phone.down" }
    return call.outcome == CallOutcome.voicemail ? "recordingtape" : "phone.arrow.down.left"
}

/// The carrier marked a stranger's call as likely spam and they left no message, so nobody rings
/// back. Somebody in Contacts, or with a voicemail, still waits: the mark can be wrong.
private func isSpamWithoutWords(_ call: Call) -> Bool {
    call.outcome == CallOutcome.missed
        && (call.contact_name?.isBlank ?? true)
        && callLooksSpam(call.screening_result, callerName: call.caller_name)
}

/// D262: they rang, nobody picked up, and nobody has talked to them since. The row's one red thing.
func isActionableMiss(_ call: Call) -> Bool {
    call.outcome == CallOutcome.missed && call.direction != "outbound" && call.returned != true
        && call.opted_out != true && !isSpamWithoutWords(call)
}

/// The calls in a list, newest first, that somebody still has to return: one for each caller, their
/// newest. Three calls from one customer are one call to make. Mirrors the web's callsToReturn.
func callsToReturn(_ calls: [Call]) -> Set<String> {
    var callers = Set<String>()
    var ids = Set<String>()
    for call in calls {
        let waits = isActionableMiss(call)
            || (call.outcome == CallOutcome.voicemail && call.direction != "outbound" && call.returned != true)
        guard waits else { continue }
        if let caller = call.contact_id ?? call.caller_e164, !callers.insert(caller).inserted { continue }
        ids.insert(call.id)
    }
    return ids
}

/// D279: a message nobody on the crew has heard, from somebody nobody has talked to since.
func isNewVoicemail(_ call: Call) -> Bool {
    call.outcome == CallOutcome.voicemail && call.direction != "outbound"
        && call.voicemail_heard == false && call.returned != true
}

/// Whether texting missed callers back is worth offering: somebody rang and nobody answered, the
/// setting is off, this person can turn it on, and the text could go out. A message somebody wrote
/// means the setting was used and turned off, so it isn't offered again. Mirrors the web's
/// offersTextBack.
func offersTextBack(_ company: CompanyView, role: String?, calls: [Call]) -> Bool {
    !company.mctb_enabled
        && company.mctb_message == nil
        && MemberRole.has(role, Capability.settingsManage)
        && (company.country == "CA" || usSendApproved(company))
        && !onlyHostedNumbers(company)
        && calls.contains {
            $0.direction != "outbound" && $0.outcome == CallOutcome.missed && !isSpamWithoutWords($0)
        }
}

/// What a voicemail says, or nil when there are no words to show.
func voicemailWords(_ call: Call) -> String? {
    guard call.outcome == CallOutcome.voicemail, let words = call.voicemail_transcript, !words.isBlank
    else { return nil }
    return words
}

/// One row of a list of calls: the newest of them, and how many it stands for.
struct FoldedCall: Identifiable, Sendable {
    let call: Call
    var times = 1

    var id: String { call.id }
}

/// D279: somebody who rings three times in a row is one row. Only calls nobody picked up fold, and
/// only within a day, since those hold nothing but their time. Mirrors the web's foldCalls.
func foldCalls(_ calls: [Call], calendar: Calendar = .current) -> [FoldedCall] {
    var rows: [FoldedCall] = []
    for call in calls {
        if let above = rows.last?.call, isSameMiss(call, above, calendar) {
            rows[rows.count - 1].times += 1
        } else {
            rows.append(FoldedCall(call: call))
        }
    }
    return rows
}

private func isSameMiss(_ call: Call, _ above: Call, _ calendar: Calendar) -> Bool {
    guard call.outcome == CallOutcome.missed, above.outcome == CallOutcome.missed,
          call.direction == above.direction,
          let caller = call.contact_id ?? call.caller_e164,
          caller == above.contact_id ?? above.caller_e164,
          let day = parseWireTimestamp(call.started_at),
          let dayAbove = parseWireTimestamp(above.started_at)
    else { return false }
    return calendar.isDate(day, inSameDayAs: dayAbove)
}

private func isSpamLikelyWord(_ value: String) -> Bool {
    value.trimmingCharacters(in: .whitespacesAndNewlines)
        .lowercased()
        .replacingOccurrences(of: "[\\s-]+", with: "_", options: .regularExpression)
        == "spam_likely"
}

private func resultSaysSpamLikely(_ result: String) -> Bool {
    if isSpamLikelyWord(result) { return true }
    guard let data = result.data(using: .utf8),
          let parsed = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
    else { return false }
    if let text = parsed as? String { return isSpamLikelyWord(text) }
    guard let object = parsed as? [String: Any] else { return false }
    return object.contains { key, value in
        if key == "action" { return false }
        if let text = value as? String { return isSpamLikelyWord(text) }
        // JSONSerialization hands numbers back as NSNumber, which also casts to
        // Bool; only a real JSON true counts, as in the TypeScript.
        if let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() {
            return number.boolValue && isSpamLikelyWord(key)
        }
        return false
    }
}

/// #721: Swift port of `packages/shared/src/call-screening.ts`, checked against
/// `vectors/call-screening.json`. True only on Telnyx's explicit `spam_likely`;
/// the `"action":"flag_calls"` every call carries is our own mode, not a verdict.
func callLooksSpam(_ result: String?, callerName: String?) -> Bool {
    if let result, !result.isBlank, resultSaysSpamLikely(result) { return true }
    guard let callerName, !callerName.isBlank else { return false }
    return isSpamLikelyWord(callerName)
}

/// The carrier's spam verdict as a label (web parity); anything else shows nothing.
func screeningLabel(_ result: String?, callerName: String?, locale: String? = nil) -> String? {
    callLooksSpam(result, callerName: callerName) ? AppStrings.translate(locale, "shell.spamLikely") : nil
}

/// "0:42" / "12:04" / "1:02:33" — the live in-call timer.
func formatTimer(elapsedMs: Int) -> String {
    let total = max(0, elapsedMs / 1000)
    let hours = total / 3600
    let minutes = (total % 3600) / 60
    let seconds = total % 60
    if hours > 0 {
        return String(format: "%d:%02d:%02d", hours, minutes, seconds)
    }
    return String(format: "%d:%02d", minutes, seconds)
}

/// "0:42" for a voicemail length.
func formatVoicemailLength(_ seconds: Int) -> String {
    formatTimer(elapsedMs: seconds * 1000)
}

/// Normalize dialed digits to the E.164 the API dials: 10 NANP digits, 11
/// with a leading 1, or an already-+1 string. nil = not dialable yet (the
/// Call button stays disabled — an obviously-short number can't be dialed).
func dialableE164(_ raw: String) -> String? {
    Nanp.normalize(raw)
}

// MARK: - #459 dialer correlation

/// Which book a dialer match came from. On an equal score APP beats DEVICE.
enum DialerSource { case app, device }

/// One thing that could be who you meant. App contacts (ours) and device
/// contacts (the phone's address book) collapse to this shape so the matcher
/// never has to know which book it is reading.
struct DialerCandidate {
    var name: String?
    var number: String
    var source: DialerSource
    /// Our contact id when this came from our own book; nil for device rows.
    var contactId: String?

    init(name: String?, number: String, source: DialerSource, contactId: String? = nil) {
        self.name = name
        self.number = number
        self.source = source
        self.contactId = contactId
    }
}

/// A resolved match: what to show, what to dial, and where it came from.
struct DialerMatch: Identifiable, Equatable {
    var name: String
    var number: String
    var source: DialerSource
    var contactId: String?
    var score: Int

    var id: String { number }
}

/// Fewest digits before a NUMBER match runs. Below this, the whole book matches.
let minNumberDigits = 4

/// Fewest digits before a NAME match runs. Two letters is how people reach.
let minNameDigits = 2

/// How many matches the dialer shows. Four is a glance; ten is a directory.
let maxDialerMatches = 4

/// Digit for a keypad letter, or nil when the character is not a letter.
private func t9Digit(_ character: Character) -> Character? {
    switch character {
    case "a", "b", "c": return "2"
    case "d", "e", "f": return "3"
    case "g", "h", "i": return "4"
    case "j", "k", "l": return "5"
    case "m", "n", "o": return "6"
    case "p", "q", "r", "s": return "7"
    case "t", "u", "v": return "8"
    case "w", "x", "y", "z": return "9"
    default: return nil
    }
}

/// A name as its keypad digits, one entry per word: "Bob Vance" gives
/// ["262", "82623"].
///
/// Per word because the match rule is per word — typing the start of a surname
/// has to find it, and letters buried mid-word must not. Split by hand rather
/// than with a regex word boundary, which does not compile in a Swift regex
/// literal and is a backspace character in the Kotlin twin.
func t9Words(_ name: String) -> [String] {
    var words: [String] = []
    var current = ""
    for character in name.lowercased() {
        if let digit = t9Digit(character) {
            current.append(digit)
        } else if character.isNumber {
            current.append(character) // "A1 Plumbing" is already keypad-shaped
        } else {
            if !current.isEmpty { words.append(current) }
            current = ""
        }
    }
    if !current.isEmpty { words.append(current) }
    return words
}

/// National digits: the bare digits with a single leading NANP country code
/// dropped, so "+14165550123", "14165550123" and "4165550123" compare equal.
func nationalDigits(_ value: String) -> String {
    let digits = String(value.filter(\.isNumber))
    if digits.count == 11 && digits.hasPrefix("1") { return String(digits.dropFirst()) }
    return digits
}

/// Score a candidate against the typed digits. Zero means no match.
///
/// The scale is spread out rather than 1-2-3 so a number match and a name match
/// can be compared without either category swallowing the other: an exact
/// number always wins, a name that STARTS with what you typed beats a number
/// that merely contains it, and a surname beats nothing but noise.
func scoreDialerCandidate(typed: String, candidate: DialerCandidate) -> Int {
    let typedDigits = nationalDigits(typed)
    guard !typedDigits.isEmpty else { return 0 }

    var best = 0

    let candidateDigits = nationalDigits(candidate.number)
    if !candidateDigits.isEmpty && typedDigits.count >= minNumberDigits {
        if candidateDigits == typedDigits {
            best = 100
        } else if candidateDigits.hasSuffix(typedDigits) {
            best = 80
        } else if candidateDigits.contains(typedDigits) {
            best = 20
        }
    }

    let name = (candidate.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if !name.isEmpty && typedDigits.count >= minNameDigits {
        let words = t9Words(name)
        for (index, word) in words.enumerated() where word.hasPrefix(typedDigits) {
            // The first word is the one people reach for, so it ranks above a
            // match on a surname or the second half of a business name.
            let nameScore = index == 0 ? 60 : 40
            if nameScore > best { best = nameScore }
        }
    }

    return best
}

/// The matches for what has been typed, best first, capped at `limit`.
///
/// Ties break toward our own book and then toward the order the caller passed —
/// callers pass app candidates first, so the crew's shared contacts win over a
/// personal phone entry for the same person. Duplicates collapse by number
/// AFTER sorting: collapsing on the way in keeps whichever row arrived first,
/// which quietly hands the tie to a device contact whenever it is listed first.
///
/// The hand-port of `packages/shared/src/dialer.ts`; `DialerCorrelationTests`
/// asserts the same cases its vitest twin does.
func rankDialerCandidates(
    typed: String,
    candidates: [DialerCandidate],
    limit: Int = maxDialerMatches
) -> [DialerMatch] {
    var scored: [(order: Int, match: DialerMatch)] = []

    for (order, candidate) in candidates.enumerated() {
        let score = scoreDialerCandidate(typed: typed, candidate: candidate)
        guard score > 0 else { continue }
        // A candidate with no dialable digits is a dead row.
        guard !nationalDigits(candidate.number).isEmpty else { continue }
        let name = (candidate.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        scored.append((
            order,
            DialerMatch(
                name: name.isEmpty ? formatPhone(candidate.number) : name,
                number: candidate.number,
                source: candidate.source,
                contactId: candidate.contactId,
                score: score
            )
        ))
    }

    scored.sort { lhs, rhs in
        if lhs.match.score != rhs.match.score { return lhs.match.score > rhs.match.score }
        if lhs.match.source != rhs.match.source { return lhs.match.source == .app }
        return lhs.order < rhs.order
    }

    var seen = Set<String>()
    var unique: [DialerMatch] = []
    for entry in scored {
        let key = nationalDigits(entry.match.number)
        if seen.contains(key) { continue }
        seen.insert(key)
        unique.append(entry.match)
        if unique.count >= limit { break }
    }
    return unique
}

/// The saved-contact name matching typed dialer digits (#186 item 5), or nil.
/// Now the top of the same ranking the list below the readout uses, so the name
/// under the number and the first row can never disagree.
func dialerContactName(matching typed: String, in contacts: [Contact]) -> String? {
    rankDialerCandidates(
        typed: typed,
        candidates: contacts.map {
            DialerCandidate(
                name: $0.name, number: $0.phone_e164, source: .app, contactId: $0.id
            )
        },
        limit: 1
    ).first?.name
}

// MARK: - #210 ongoing call card

/// The #208 live-phase mirror values the card reads. Private: the card and
/// its tests speak in the raw wire strings, exactly as the Android twin does.
private enum CallState {
    static let ringing = "ringing"
    static let answered = "answered"
    static let voicemailGreeting = "voicemail_greeting"
    static let voicemailRecording = "voicemail_recording"
    static let endedPrefix = "ended"
}

/// A row still holding the line: outcome unstamped AND the #208 state mirror
/// does not already say ended_*. An outcome-null row whose state is terminal
/// is mirror lag (the outcome stamp is seconds behind) — pinning it as
/// "ongoing" would show a ghost call, so it counts as resolved.
func isOngoingCall(_ call: Call) -> Bool {
    call.outcome == nil && call.state?.hasPrefix(CallState.endedPrefix) != true
}

/// The rows the Ongoing card pins, kept in the log's newest-first order.
func ongoingCalls(_ calls: [Call]) -> [Call] {
    calls.filter(isOngoingCall)
}

/// The log below the card — everything that has actually resolved.
func resolvedCalls(_ calls: [Call]) -> [Call] {
    calls.filter { !isOngoingCall($0) }
}

/// What an ongoing row is doing right now.
enum OngoingPhase {
    case ringing
    case dialing
    case answered
    case voicemail
}

/// Phase resolution: the #208 state is the truth when present; a null state
/// (outbound rows, pre-backfill rows) falls back to the answer stamps, then
/// direction — an unstamped outbound row is the crew dialing out.
func ongoingPhase(_ call: Call) -> OngoingPhase {
    switch call.state {
    case CallState.answered:
        return .answered
    case CallState.voicemailGreeting, CallState.voicemailRecording:
        return .voicemail
    case CallState.ringing:
        return .ringing
    default:
        if call.answered_at != nil || call.answered_by_user_id != nil { return .answered }
        return call.direction == "outbound" ? .dialing : .ringing
    }
}

/// The card's status line. Ringing shows no member (nobody has the line yet);
/// an answered call names who does; an answered call whose member cannot be
/// resolved still says the line is taken instead of naming no one.
///
/// #228: `locale` is last and defaulted, so `OngoingCallTests` — which pins the
/// English against the Android twin — keeps calling this unchanged.
func ongoingStatusLabel(
    _ phase: OngoingPhase,
    memberName: String?,
    _ locale: String? = nil
) -> String {
    switch phase {
    case .ringing:
        return AppStrings.translate(locale, "shell.ringing")
    case .dialing:
        // The call screen's own vocabulary, which lives in `ContactsTasksStrings`
        // — the same key Android and `CallsView` use. The other three words on
        // this card have no twin there, so they are `shell.`'s.
        return AppStrings.translate(locale, "contactsTasks.phaseCalling")
    case .voicemail:
        return AppStrings.translate(locale, "shell.leavingVoicemail")
    case .answered:
        if let memberName, !memberName.isBlank {
            return AppStrings.translate(locale, "shell.withMember", ["who": memberName])
        }
        return AppStrings.translate(locale, "shell.onTheLine")
    }
}

/// Only an answered call has talk time to tick.
func ongoingShowsTimer(_ phase: OngoingPhase) -> Bool {
    phase == .answered
}

/// The live timer's anchor: answered_at (true talk time). A row the API has
/// not stamped yet falls back to started_at — a few seconds of ring time is
/// a smaller lie than a frozen timer.
func ongoingAnchorIso(_ call: Call) -> String {
    call.answered_at ?? call.started_at
}

/// answered_by user id → roster display name; nil when unresolvable.
func memberDisplayName(_ userId: String?, in members: [Member]) -> String? {
    guard let userId else { return nil }
    guard let match = members.first(where: { $0.user_id == userId }) else { return nil }
    return match.display_name.isBlank ? nil : match.display_name
}

/// The business-line chip label: only when the company owns MORE than one
/// number (one number = zero ambiguity, the chip is noise) and the row's
/// number resolves to a listable E.164.
func ongoingNumberLabel(_ phoneNumberId: String?, in numbers: [PhoneNumberSummary]) -> String? {
    guard numbers.count > 1, let phoneNumberId else { return nil }
    guard let match = numbers.first(where: { $0.id == phoneNumberId }),
          let e164 = match.number_e164, !e164.isBlank else { return nil }
    return formatPhone(e164)
}

/// "(415) 555-01…" progressive format while typing (NANP-shaped input).
func formatAsYouDial(_ raw: String) -> String {
    let digits = raw.filter(\.isNumber)
    let national: String
    if digits.count == 11 && digits.first == "1" {
        national = String(digits.dropFirst())
    } else if digits.count <= 10 {
        national = digits
    } else {
        return raw
    }
    if national.isEmpty { return "" }
    if national.count <= 3 { return "(\(national)" }
    let npa = national.prefix(3)
    if national.count <= 6 {
        return "(\(npa)) \(national.dropFirst(3))"
    }
    let nxx = national.dropFirst(3).prefix(3)
    return "(\(npa)) \(nxx)-\(national.dropFirst(6))"
}
