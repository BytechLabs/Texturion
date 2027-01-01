import Foundation

/// #287 — a quote is a thing, not a paragraph typed into a text.
///
/// The wire shapes and the four calls behind it, verified field-by-field
/// against `apps/api/src/routes/quotes.ts` and `apps/web/src/lib/api/quotes.ts`.
/// The KEY-MAPPING RULE holds here as everywhere: stored property names ARE the
/// wire names, snake_case, no `CodingKeys`.

// MARK: - The statuses

/// The states shown for a quote.
enum QuoteStatus {
    static let draft = "draft"
    static let sent = "sent"
    static let viewed = "viewed"
    static let accepted = "accepted"
    static let declined = "declined"
    static let withdrawn = "withdrawn"
    static let expired = "expired"

    /// Catalogue keys, one per status. Named the same on all three clients.
    static let keys: [String: String] = [
        draft: "quotes.statusDraft",
        sent: "quotes.statusSent",
        viewed: "quotes.statusViewed",
        accepted: "quotes.statusAccepted",
        declined: "quotes.statusDeclined",
        withdrawn: "quotes.statusWithdrawn",
        expired: "quotes.statusExpired",
    ]
}

/// The one rule a client cannot take from the server: which status to SHOW.
///
/// ## Why it is derived here as well as there
///
/// Nothing ever writes `expired`. A quote whose deadline passed an hour ago
/// still says `sent` in the database, and any client rendering the stored column
/// shows a live offer on a price the business has already withdrawn — to the
/// crew member who then goes and chases it.
///
/// The server sends `effective_status` too, so this is not about trust. It is
/// about FRESHNESS: a row read at 4:59 and rendered at 5:01 carries a stale
/// derived string and a perfectly good `expires_at`. Timestamps survive a cache
/// round-trip; a derived string is only as fresh as the read that brought it.
/// Same reasoning as `PaymentRequest.resolvedState`, and the same answer.
///
/// Hand-ported from `packages/shared/src/quotes.ts`.
enum Quotes {
    /// The expiry a crew member does not have to think about.
    static let expiryDays = 14

    /// Days after sending that a quote reminds the customer by itself (D290).
    static let reminderDays = (first: 3, last: 7)

    static func defaultExpiry(from now: Date = Date()) -> String {
        ISO8601DateFormatter().string(from: now.addingTimeInterval(TimeInterval(expiryDays * 24 * 60 * 60)))
    }

    /// A decision is final. Expiry cannot un-accept a quote somebody accepted,
    /// nor re-open one they declined — the deadline was for ANSWERING, and it
    /// has been answered.
    static func isDecided(_ status: String) -> Bool {
        status == QuoteStatus.accepted || status == QuoteStatus.declined
    }

    /// What to tell somebody, which is not always what the row says.
    ///
    /// `draft` never expires into anything: an unsent price is not an offer, so
    /// there is no deadline for a customer to miss. And an UNREADABLE date is
    /// not an expiry — reading it as one would silently withdraw a live offer on
    /// the strength of a bad string.
    static func effectiveStatus(
        status: String,
        expiresAt: String?,
        now: Date = Date()
    ) -> String {
        if isDecided(status) { return status }
        if status == QuoteStatus.draft { return QuoteStatus.draft }
        if status == QuoteStatus.withdrawn { return QuoteStatus.withdrawn }
        if status == QuoteStatus.expired { return QuoteStatus.expired }
        guard let expiry = isoDate(expiresAt) else { return status }
        return expiry <= now ? QuoteStatus.expired : status
    }

    /// Money asked for and not yet answered — the outstanding queue, and the
    /// highest-value list in the product: an unanswered quote is revenue nobody
    /// has chased.
    static func isOutstanding(
        status: String,
        expiresAt: String?,
        now: Date = Date()
    ) -> Bool {
        let shown = effectiveStatus(status: status, expiresAt: expiresAt, now: now)
        return shown == QuoteStatus.sent || shown == QuoteStatus.viewed
    }

    /// Nil rather than a throw: a bad string is a missing date, not a crash.
    ///
    /// Both formatters, because Postgres emits fractional seconds and not every
    /// timestamp on this wire carries them — accepting only one shape is how a
    /// date silently becomes "no deadline".
    static func isoDate(_ iso: String?) -> Date? {
        guard let iso, !iso.isEmpty else { return nil }
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let parsed = withFraction.date(from: iso) { return parsed }
        return ISO8601DateFormatter().date(from: iso)
    }
}

// MARK: - The wire

/// One of the prices a customer can pick from (D282).
struct QuoteOption: Codable, Sendable, Equatable {
    let name: String
    let amount_cents: Int
}

/// One quote, as it stands right now.
///
/// `effective_status` IS on the wire and is deliberately not what the UI reads —
/// see `Quotes`. `shownStatus` derives it from the timestamps instead.
struct Quote: Codable, Sendable, Identifiable {
    let id: String
    @Default<DefaultEmptyString> var conversation_id: String
    @Default<DefaultEmptyString> var contact_id: String
    /// The lowest price while they can still pick one of `options`, then the one they picked (D282).
    @Default<DefaultZero> var amount_cents: Int
    /// The money THIS quote is in. A quote is denominated when it is written,
    /// and a workspace that later changes billing currency must not restate old
    /// prices.
    @Default<DefaultEmptyString> var currency: String
    @Default<DefaultEmptyString> var description: String
    @Default<DefaultEmptyString> var status: String
    var expires_at: String?
    var sent_at: String?
    var viewed_at: String?
    var decided_at: String?
    var created_at: String?
    /// Two or three prices to pick between. Nil for a quote with one price.
    var options: [QuoteOption]? = nil
    /// Which of them they said yes to, counted from 0.
    var chosen_option: Int? = nil
    /// #722: What this member may do to the quote now (send). Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil
    var failed_text: FailedText? = nil
    /// D223: when the customer was last texted a reminder.
    var reminded_at: String? = nil
    /// D290: whether it reminds the customer by itself, and when it does next.
    @Default<DefaultFalse> var auto_remind: Bool
    var next_reminder_at: String? = nil
    /// Who it is for.
    var contact: QuoteContact? = nil
    /// The task an accepted quote became.
    var task: QuoteTask? = nil
    /// Its work is done, and nobody has asked for this much of its price (D338).
    var to_bill_cents: Int? = nil
    /// Somebody said that nothing is left to bill.
    @Default<DefaultFalse> var settled: Bool

    /// The same as a row of what customers owe, while something is left to bill.
    var workToBill: WorkToBill? {
        to_bill_cents.map { cents in
            WorkToBill(
                quote_id: id, conversation_id: conversation_id, amount_cents: cents, currency: currency,
                description: description, can_ask: true
            )
        }
    }

    func shownStatus(now: Date = Date()) -> String {
        Quotes.effectiveStatus(status: status, expiresAt: expires_at, now: now)
    }

    /// When it reminds them by itself next, while they haven't answered. Until then nobody has to.
    func nextReminder(now: Date = Date()) -> Date? {
        guard failed_text == nil, Quotes.isOutstanding(status: status, expiresAt: expires_at, now: now),
              let next = Quotes.isoDate(next_reminder_at), next > now else { return nil }
        return next
    }

    /// Falls back to USD for a value we do not bill in, the same fail-to-default
    /// the server's `billingCurrencyOf` makes.
    var billingCurrency: BillingCurrency {
        BillingCurrency(rawValue: currency.lowercased()) ?? .usd
    }

    /// The prices they can still pick from. Once one is picked, the quote is that one.
    var pricesOnOffer: [QuoteOption]? { chosen_option == nil ? options : nil }

    /// The amount, through the money formatter rather than typed (#522).
    func amountLabel(locale: String?) -> String {
        quotePrice(amount_cents, to: pricesOnOffer?.map(\.amount_cents).max(), billingCurrency, locale: locale)
    }
}

struct QuoteContact: Codable, Sendable {
    var name: String? = nil
    var phone_e164: String? = nil
}

/// `booked` once the work has a day, or is done.
struct QuoteTask: Codable, Sendable {
    let id: String
    @Default<DefaultFalse> var booked: Bool
    @Default<DefaultFalse> var done: Bool
}

struct QuotePage: Codable, Sendable {
    @Default<DefaultEmptyList<Quote>> var data: [Quote]
    var total: Int? = nil
}

/// What `POST /v1/quotes/{id}/send` returns.
///
/// NO TOKENS. The server composes the text and dispatches it, so the accept
/// token is the customer's to receive once in a text they already have. It used
/// to return them for whoever composed the message, and no client ever did — the
/// quote read "Waiting" and the customer received nothing.
struct SentQuote: Codable, Sendable {
    let id: String
    /// The outbound message that carried it.
    var message_id: String?
}

private struct LastQuoteChoice: Codable, Sendable {
    @Default<DefaultFalse> var auto_remind: Bool
}

struct QuotesApi: Sendable {
    let api: ApiClient

    private func offer(
        _ amountCents: Int, _ options: [QuoteOption]?, description: String, expiresAt: String, autoRemind: Bool
    ) -> [String: JSONValue] {
        let prices = options.map { options in
            JSONValue.array(options.map {
                .object(["name": .string($0.name), "amount_cents": .number(Double($0.amount_cents))])
            })
        }
        return [
            // Cents, as an integer, named so. A float amount in dollars is
            // how a money feature ships a rounding bug that only shows up
            // on some amounts.
            "amount_cents": .number(Double(amountCents)),
            // Said for one price too, so changing a quote takes the others away.
            "options": prices ?? .null,
            "description": .string(description),
            "expires_at": .string(expiresAt),
            "auto_remind": .bool(autoRemind),
        ]
    }

    func forConversation(
        companyId: String,
        conversationId: String
    ) async throws -> QuotePage {
        try await api.get(
            "/v1/quotes",
            query: ["conversation_id": conversationId],
            companyId: companyId
        )
    }

    /// Filtered SERVER-side, and that is load-bearing rather than tidy:
    /// "outstanding" folds in an expiry derived at read time, so a client
    /// filtering a full list would re-implement the rule — and the list is
    /// capped, so it would start silently dropping quotes on a busy workspace.
    func outstanding(companyId: String) async throws -> QuotePage {
        try await api.get(
            "/v1/quotes",
            query: ["status": "outstanding"],
            companyId: companyId
        )
    }

    func create(
        companyId: String,
        conversationId: String,
        amountCents: Int,
        options: [QuoteOption]?,
        description: String,
        expiresAt: String,
        autoRemind: Bool,
        /// The quote this one stands in for, withdrawn once this one is sent.
        replaces: String? = nil
    ) async throws -> Quote {
        var body = offer(
            amountCents, options, description: description, expiresAt: expiresAt, autoRemind: autoRemind
        )
        body["conversation_id"] = .string(conversationId)
        if let replaces { body["replaces_quote_id"] = .string(replaces) }
        return try await api.post("/v1/quotes", body: JSONValue.object(body), companyId: companyId)
    }

    /// D233: from the customer's own page. The server picks the conversation, or starts one.
    func create(
        companyId: String,
        contactId: String,
        amountCents: Int,
        options: [QuoteOption]?,
        description: String,
        expiresAt: String,
        autoRemind: Bool
    ) async throws -> Quote {
        var body = offer(
            amountCents, options, description: description, expiresAt: expiresAt, autoRemind: autoRemind
        )
        body["contact_id"] = .string(contactId)
        return try await api.post("/v1/quotes", body: JSONValue.object(body), companyId: companyId)
    }

    /// Whether a new quote starts out reminding the customer by itself: as the last one did.
    func lastReminded(companyId: String) async throws -> Bool {
        let last: LastQuoteChoice = try await api.get("/v1/quotes/last-choice", companyId: companyId)
        return last.auto_remind
    }

    /// Stop the reminders a quote sends by itself, or start them again.
    func setReminders(companyId: String, quoteId: String, on: Bool) async throws {
        let _: Quote = try await api.post(
            "/v1/quotes/\(quoteId)/reminders", body: JSONValue.object(["on": .bool(on)]), companyId: companyId
        )
    }

    /// Says nothing more has to be asked for, or takes that back (D338).
    func settle(companyId: String, quoteId: String, settled: Bool) async throws {
        let _: Quote = try await api.post(
            "/v1/quotes/\(quoteId)/settled", body: JSONValue.object(["settled": .bool(settled)]), companyId: companyId
        )
    }

    /// D223: text the customer again about a quote they have not answered.
    func remind(companyId: String, quoteId: String) async throws {
        let _: Quote = try await api.post("/v1/quotes/\(quoteId)/remind", companyId: companyId)
    }

    /// POST /v1/quotes/:id/send — mint the tokens and text the customer.
    func send(companyId: String, quoteId: String) async throws -> SentQuote {
        try await api.post("/v1/quotes/\(quoteId)/send", companyId: companyId)
    }

    func edit(
        companyId: String,
        quoteId: String,
        amountCents: Int,
        options: [QuoteOption]?,
        description: String,
        expiresAt: String,
        autoRemind: Bool
    ) async throws -> Quote {
        let body = offer(
            amountCents, options, description: description, expiresAt: expiresAt, autoRemind: autoRemind
        )
        return try await api.patch("/v1/quotes/\(quoteId)", body: JSONValue.object(body), companyId: companyId)
    }

    func deleteDraft(companyId: String, quoteId: String) async throws {
        try await api.delete("/v1/quotes/\(quoteId)", companyId: companyId)
    }

    /// `option` is the price they said yes to, on a quote with several.
    func decide(
        companyId: String, quoteId: String, action: String, reason: String? = nil, option: Int? = nil
    ) async throws {
        var body: JSONValue?
        if let reason { body = .object(["reason": .string(reason)]) }
        if let option { body = .object(["option": .number(Double(option))]) }
        let _: [String: Bool] = try await api.post(
            "/v1/quotes/\(quoteId)/\(action)", body: body, companyId: companyId
        )
    }
}
