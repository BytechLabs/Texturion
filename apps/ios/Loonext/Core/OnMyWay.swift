import Foundation

/// #520 — "on my way, about 20 minutes", sent while walking to the van.
///
/// A hand-port of `packages/shared/src/on-my-way.ts`, mirrored again in
/// android/core/compose/OnMyWay.kt. `on-my-way-parity.test.ts` keeps the
/// sentence the same on all three, because three clients writing their own
/// "on my way" is three products.
///
/// THE TWO DECISIONS #520 ASKS FOR, MADE:
///
/// 1. The ETA comes from PRESETS, not typing and not location. Typing is slow
///    in the one moment this exists to be fast in, and deriving it from
///    distance would need a location permission for a background-ish purpose —
///    a privacy ask this product has not made — in exchange for a number the
///    tech already knows better than a straight line does. They are the one
///    holding the traffic.
///
/// 2. It writes NOTHING to the job. The text is evidence of what somebody SAID,
///    not of where the van is, and a status fed by a message goes stale the
///    moment the tech is diverted and says so in words instead of tapping
///    again. The message is in the thread and the thread is attached to the
///    job; that is the record.
enum OnMyWay {
    /// The choices, in minutes.
    ///
    /// Four, not eight. This is a control somebody uses one-handed with a
    /// toolbox in the other, and the difference between 20 and 25 minutes is
    /// not a promise anybody can keep — which is why the sentence says "about".
    static let presets = [10, 20, 30, 45]

    /// What the customer reads.
    ///
    /// "About" is doing real work: a tech who says 20 and arrives at 28 has not
    /// broken a promise. An exact arrival time is a claim about traffic nobody
    /// can make from a van.
    /// The body, per language — a hand-port of the `onMyWay` field in
    /// `packages/shared/src/locale.ts`.
    ///
    /// Here rather than in the string catalogue, and that distinction is the
    /// whole point: every other string on this screen is read by the CREW and
    /// resolves against the app locale. This one is read by the CUSTOMER and
    /// resolves against theirs.
    ///
    /// Fully ASCII, so the GSM-7 constraint the shared file documents is not
    /// even in question for this one.
    private static let bodies = [
        MessageLocale.en: "On my way - about {minutes} minutes.",
        MessageLocale.frCA: "En route - environ {minutes} minutes.",
    ]

    /// The body for a customer, given the two locales that decide it.
    static func bodyFor(contact: String?, company: String?) -> String {
        bodies[MessageLocale.resolve(contact: contact, company: company)]
            ?? bodies[MessageLocale.en]!
    }

    /// #228 — the template is a parameter, defaulted to the English.
    ///
    /// The default is right here and nowhere else in this conversion: a caller
    /// that has not been taught about the contact's language sends what it
    /// always sent, rather than failing. This is the control somebody taps
    /// one-handed walking to a van; a translation gap must not become an
    /// outage on it.
    static func text(_ minutes: Int, template: String? = nil) -> String {
        (template ?? bodies[MessageLocale.en]!)
            .replacingOccurrences(of: "{minutes}", with: String(minutes))
    }

    /// The label on the choice, which is shorter than the sentence it sends.
    static func presetLabel(_ minutes: Int) -> String { "\(minutes) min" }

    /// The last "On my way" from the crew, read from the texts, which are its only
    /// record (D245). Nil when nobody sent one, when that visit is long over, or once the
    /// customer was told that it gets later. A port of `packages/shared/src/on-the-way.ts`,
    /// answering the same cases.
    static func onTheWay(_ texts: [Message], now: Date) -> OnTheWay? {
        var last: (by: String, at: Date, minutes: Int?)?
        for text in texts where text.direction == MessageDirection.outbound && text.status != MessageStatus.failed {
            guard let by = text.sent_by_user_id, let at = parseWireTimestamp(text.created_at) else { continue }
            if let last, at <= last.at { continue }
            let minutes = minutesSaid(in: text.body)
            if minutes != nil || runsLate.contains(where: text.body.contains) { last = (by, at, minutes) }
        }
        guard let last, let minutes = last.minutes else { return nil }
        let there = last.at.addingTimeInterval(Double(minutes) * 60)
        let past = now.timeIntervalSince(there)
        guard past <= saidFor else { return nil }
        let step = 5.0 * 60
        let rounded = ((there.timeIntervalSince1970 + step / 2) / step).rounded(.down) * step
        return OnTheWay(by: last.by, thereAt: Date(timeIntervalSince1970: rounded), isDriving: isDriving(there, now: now))
    }

    /// Whether somebody who said they'd be there at `thereAt` is still on the road.
    static func isDriving(_ thereAt: Date, now: Date) -> Bool { now.timeIntervalSince(thereAt) <= lateArrival }

    private static func minutesSaid(in body: String) -> Int? {
        presets.first { minutes in
            bodies.values.contains { body.contains(text(minutes, template: $0)) }
        }
    }

    /// What the text about a visit that runs late always says (D313).
    private static let runsLate = ["is running late, sorry.", "a du retard, toutes nos excuses."]

    /// They said "about", so nobody is late yet, and the visit is still ahead.
    private static let lateArrival: TimeInterval = 15 * 60

    /// Until then it is about this visit; after it, about one that is over.
    private static let saidFor: TimeInterval = 4 * 60 * 60

    /// What the clients call it, in one place.
    enum Copy {
        /// Not "ETA" — that is a word for dispatchers, not for a crew.
        static let action = "domain.onMyWayAction"

        /// Over the choices. It says that pressing one texts the customer, because
        /// somebody expecting a picker would have sent it by accident.
        static let prompt = "domain.onMyWayPrompt"
    }
}

/// Who told the customer they are coming, when they said they'd be there, and whether they
/// are still on the road.
struct OnTheWay: Equatable {
    let by: String
    let thereAt: Date
    let isDriving: Bool
}
