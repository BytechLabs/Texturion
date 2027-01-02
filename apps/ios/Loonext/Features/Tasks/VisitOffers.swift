import Foundation

/// How many times a customer can choose from.
let offeredTimes = 2 ... 3

/// Times a customer was texted for a visit, while the task still waits for one (D277).
struct VisitOffer: Decodable, Identifiable, Sendable {
    struct Time: Decodable, Equatable, Sendable {
        let starts_at: String
        let ends_at: String
    }

    let id: String
    let task_id: String
    let conversation_id: String
    let times: [Time]
    /// The number they answered with, when that couldn't be booked by itself.
    let picked: Int?
    /// Somebody who would go has something else at the time they picked.
    @Default<DefaultFalse> var clash: Bool = false

    var pickedTime: Time? {
        guard let picked, times.indices.contains(picked - 1) else { return nil }
        return times[picked - 1]
    }

    /// "Waiting for them to pick", or the one they picked.
    func line(clock: TaskClock, locale: String?, phone: TimeZone = .current) -> String {
        Self.line(pickedAt: pickedTime?.starts_at, clock: clock, locale: locale, phone: phone)
    }

    /// With a name where nothing else on the row says whose it is.
    static func line(
        pickedAt: String?, name: String? = nil, clock: TaskClock, locale: String?, phone: TimeZone = .current
    ) -> String {
        guard let when = visitWhen(pickedAt, clock: clock) else {
            guard let name else { return AppStrings.translate(locale, "contactsTasks.offerWaiting") }
            return AppStrings.translate(locale, "contactsTasks.planPicking", ["name": name])
        }
        let said = formatWhen(when, clock: clock, underHeading: false, locale: locale, phone: phone)
        guard let name else { return AppStrings.translate(locale, "contactsTasks.offerPicked", ["when": said]).withWholeHours }
        // A time never breaks in the middle.
        let whole = said.withWholeHours.replacingOccurrences(of: " ", with: "\u{00A0}")
        return AppStrings.translate(locale, "contactsTasks.planPicked", ["name": name, "when": whole])
    }

    /// "Tue 8 AM, Wed 1 PM, Thu 8 AM PST". On another clock than the phone's, the zone is said once.
    func timesLine(clock: TaskClock, locale: String?, phone: TimeZone = .current) -> String {
        times.enumerated().compactMap { index, time in
            visitWhen(time.starts_at, clock: clock).map {
                formatWhen(
                    $0, clock: clock, underHeading: false, signed: index == times.count - 1, locale: locale, phone: phone
                )
            }
        }
        .joined(separator: ", ")
        .capitalizedFirst
        .withWholeHours
    }
}

extension [VisitOffer] {
    /// By the task they are for. An answer comes before newer times for the same task, so it is the one that stays.
    var byTask: [String: VisitOffer] {
        Dictionary(map { ($0.task_id, $0) }) { first, _ in first }
    }

    /// Those who answered with a time nobody has booked, by their conversation.
    var pickedByConversation: [String: VisitOffer] {
        Dictionary(filter { $0.pickedTime != nil }.map { ($0.conversation_id, $0) }) { _, last in last }
    }
}

extension String {
    /// "8 h 00" on one line. Only for what is shown: the text itself keeps its plain spaces.
    var withWholeHours: String {
        replacingOccurrences(of: #"(?<=\d) h(?!\w)"#, with: "\u{00A0}h", options: .regularExpression)
            .replacingOccurrences(of: #"(?<=\d\x{00A0}h) (?=\d\d)"#, with: "\u{00A0}", options: .regularExpression)
    }
}

/// A time to offer, on the business's clock: "2026-12-29", "08:00", "10:00".
struct OfferedTime: Codable, Hashable, Sendable {
    var date: String
    var start: String
    var end: String

    var isFilledIn: Bool { start != end }
}

/// What the customer would read, worked out by the server.
struct OfferPreview: Decodable, Equatable, Sendable {
    struct Time: Codable, Equatable, Sendable {
        let date: String
        let start: String
        let end: String
        /// Somebody who goes has something else then.
        let busy: Bool

        var offered: OfferedTime { OfferedTime(date: date, start: start, end: end) }
    }

    let assignee_ids: [String]
    /// Soonest first, as the text numbers them.
    let times: [Time]
    /// The very text they get.
    let text: String
}

struct OfferPreviewRequest: Encodable, Sendable {
    let task_id: String
    let assignee_ids: [String]
    let minutes: Int?
    /// Nil lets the server suggest three.
    let times: [OfferedTime]?
}

struct OfferRequest: Encodable, Sendable {
    /// Made by the app, so pressing twice sends one text.
    let id: String
    let task_id: String
    let assignee_ids: [String]
    let times: [OfferPreview.Time]
    let text: String
}

/// The time they picked is booked.
struct BookedOffer: Decodable, Sendable {
    let task_id: String
    /// The text that says so, for somebody to send.
    var offers: [TextOffer]?
}

struct VisitOffersApi: Sendable {
    let api: ApiClient
    let companyId: String

    private struct Offers: Decodable, Sendable {
        let offers: [VisitOffer]
    }

    /// Everybody's, without a task or a conversation.
    func offers(taskId: String? = nil, conversationId: String? = nil) async throws -> [VisitOffer] {
        let answer: Offers = try await api.get(
            "/v1/visit-offers", query: ["task_id": taskId, "conversation_id": conversationId], companyId: companyId
        )
        return answer.offers
    }

    func preview(_ ask: OfferPreviewRequest) async throws -> OfferPreview {
        try await api.post("/v1/visit-offers/preview", body: ask, companyId: companyId)
    }

    func send(_ offer: OfferRequest) async throws {
        let _: JSONValue = try await api.post("/v1/visit-offers", body: offer, companyId: companyId)
    }

    func book(_ offerId: String) async throws -> BookedOffer {
        try await api.post("/v1/visit-offers/\(offerId)/book", companyId: companyId)
    }

    func end(_ offerId: String) async throws {
        try await api.delete("/v1/visit-offers/\(offerId)", companyId: companyId)
    }
}
