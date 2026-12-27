import Foundation

/// How many times a customer can choose from.
let offeredTimes = 2 ... 3

/// Times a customer was texted for a visit, while the task still waits for one (D277).
struct VisitOffer: Decodable, Equatable, Identifiable, Sendable {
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

    var pickedTime: Time? {
        guard let picked, times.indices.contains(picked - 1) else { return nil }
        return times[picked - 1]
    }

    /// "Waiting for them to pick", or the one they picked.
    func line(clock: TaskClock, locale: String?, phone: TimeZone = .current) -> String {
        guard let when = visitWhen(pickedTime?.starts_at, clock: clock) else {
            return AppStrings.translate(locale, "contactsTasks.offerWaiting")
        }
        let said = formatWhen(when, clock: clock, underHeading: false, locale: locale, phone: phone)
        return AppStrings.translate(locale, "contactsTasks.offerPicked", ["when": said])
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
    }
}

extension [VisitOffer] {
    /// By the task they are for. An answer comes before newer times for the same task, so it is the one that stays.
    var byTask: [String: VisitOffer] {
        Dictionary(map { ($0.task_id, $0) }) { first, _ in first }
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
    /// When they get the text that says so. Nil when the visit is too soon for one.
    let text: VisitText?

    func news(locale: String?) -> String {
        guard let text else { return AppStrings.translate(locale, "contactsTasks.offerNotTold") }
        return [AppStrings.translate(locale, "contactsTasks.offerBooked"), text.news(locale: locale)]
            .compactMap { $0 }.joined(separator: " ")
    }
}

struct VisitOffersApi: Sendable {
    let api: ApiClient
    let companyId: String

    private struct Offers: Decodable, Sendable {
        let offers: [VisitOffer]
    }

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
