import SwiftUI
import XCTest

@testable import Loonext

/// A quote from the customer's own page (D233).
@MainActor
final class QuoteCustomerTests: XCTestCase {
    func testItNamesTheCustomerAndNoConversation() async throws {
        let server = AnsweringServer(["POST /v1/quotes": #"{"id":"q1","conversation_id":"c9"}"#])
        let api = QuotesApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api)
        let until = Date().addingTimeInterval(14 * 86_400).ISO8601Format()
        let quote = try await api.create(
            companyId: "c1", contactId: "k1", amountCents: 125_000, options: nil,
            description: "Porch steps", expiresAt: until, autoRemind: true
        )
        XCTAssertEqual(quote.conversation_id, "c9")
        let sent = await server.sent
        XCTAssertEqual(sent.last?.body, JSONValue.object([
            "contact_id": .string("k1"),
            "amount_cents": .number(125_000),
            "options": .null,
            "description": .string("Porch steps"),
            "expires_at": .string(until),
            "auto_remind": .bool(true),
        ]))
    }

    private let twoPrices = JSONValue.array([
        .object(["name": .string("Repair the one you have"), "amount_cents": .number(48_000)]),
        .object(["name": .string("New 50 gallon heater"), "amount_cents": .number(395_000)]),
    ])

    func testSeveralPricesGoOutOnANewQuoteAndAChangedOne() async throws {
        let saved = #"{"id":"q1","conversation_id":"c1"}"#
        let server = AnsweringServer(["POST /v1/quotes": saved, "PATCH /v1/quotes/q1": saved])
        let api = QuotesApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api)
        let options = [
            QuoteOption(name: "Repair the one you have", amount_cents: 48_000),
            QuoteOption(name: "New 50 gallon heater", amount_cents: 395_000),
        ]
        _ = try await api.create(
            companyId: "c1", conversationId: "c1", amountCents: 48_000, options: options,
            description: "Water heater", expiresAt: "2099-01-10T12:00:00Z", autoRemind: false
        )
        _ = try await api.edit(
            companyId: "c1", quoteId: "q1", amountCents: 48_000, options: options,
            description: "Water heater", expiresAt: "2099-01-10T12:00:00Z", autoRemind: false
        )
        _ = try await api.edit(
            companyId: "c1", quoteId: "q1", amountCents: 48_000, options: nil,
            description: "Water heater", expiresAt: "2099-01-10T12:00:00Z", autoRemind: false
        )
        let sent = await server.sent.map { body($0) }
        XCTAssertEqual(sent.map { $0["options"] }, [twoPrices, twoPrices, .null])
        XCTAssertEqual(sent.map { $0["amount_cents"] }, Array(repeating: .number(48_000), count: 3))
    }

    private func body(_ sent: AnsweringServer.Sent) -> [String: JSONValue] {
        guard case .object(let body)? = sent.body else { return [:] }
        return body
    }

    func testAYesSaysWhichPriceItIsForOnlyWhenThereWereSeveral() async throws {
        let server = AnsweringServer(["POST /v1/quotes/q1/accept": #"{"accepted":true}"#])
        let api = QuotesApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api)
        try await api.decide(companyId: "c1", quoteId: "q1", action: "accept", option: 1)
        try await api.decide(companyId: "c1", quoteId: "q1", action: "accept")
        let sent = await server.sent
        XCTAssertEqual(sent.map(\.body), [.object(["option": .number(1)]), .object([:])])
    }

    func testTheSheetInBothThemes() async throws {
        let last = ["GET /v1/quotes/last-choice": #"{"auto_remind":true}"#]
        try await keepPictures(
            "quote customer", height: 620, answers: last, until: "GET /v1/quotes/last-choice"
        ) { server in
            QuoteCustomerSheet(
                quotes: QuotesApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api),
                companyId: "c1", contactId: "k1", customerName: "Dana Whitfield", currency: .cad, onSaved: { _ in }
            )
        }
    }

    private let one = [TypedPrice(amount: "1850")]
    private let three = [
        TypedPrice(name: "Repair the one you have", amount: "480"),
        TypedPrice(name: "New 50 gallon heater", amount: "2650"),
        TypedPrice(name: "New tankless heater, with the gas line moved", amount: "3950"),
    ]

    private func keepForm(
        _ name: String, _ prices: [TypedPrice], width: CGFloat = 390, height: CGFloat, locale: String = "en",
        textSize: DynamicTypeSize = .large
    ) async throws {
        let last = ["GET /v1/quotes/last-choice": #"{"auto_remind":true}"#]
        try await keepPictures(
            name, width: width, height: height, locale: locale, answers: last, until: "GET /v1/quotes/last-choice"
        ) { server in
            let form = QuoteForm()
            form.isNew = true
            form.prices = prices
            form.work = "Replace the water heater"
            let api = QuotesApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api)
            return QuoteFormView(
                model: ThreadQuotesModel(quotes: api, companyId: "c1", conversationId: "c9"),
                form: form, currency: .usd, onSent: {}
            )
            .padding(.top, 12)
            .frame(maxHeight: .infinity, alignment: .top)
            .background(BrandColor.paper)
            .dynamicTypeSize(textSize)
        }
    }

    func testTheFormInAConversation() async throws {
        try await keepForm("quote in a conversation", one, height: 360)
    }

    func testTheFormWithSeveralPrices() async throws {
        try await keepForm("quote with prices", three, height: 480)
        try await keepForm("quote with two prices", Array(three.prefix(2)), height: 480)
        try await keepForm("quote with prices small phone French", three, width: 320, height: 620, locale: "fr-CA")
        try await keepForm("quote with prices large text", three, height: 1300, textSize: .accessibility3)
    }

    func testWhichPriceTheySaidYesTo() async throws {
        let quote = try JSONDecoder().decode(Quote.self, from: Data("""
        {"id":"q1","amount_cents":48000,"currency":"usd","description":"Water heater","status":"viewed","options":[
         {"name":"Repair the one you have","amount_cents":48000},
         {"name":"New 50 gallon heater","amount_cents":265000},
         {"name":"New tankless heater, with the gas line moved","amount_cents":395000}]}
        """.utf8))
        for (name, size, height) in [
            ("quote which price", DynamicTypeSize.large, 420), ("quote which price large text", .accessibility3, 844),
        ] {
            try await keepPictures(name, height: CGFloat(height)) { _ in
                AcceptedPriceSheet(quote: quote, model: nil, onAccept: { _ in }, onDismiss: {})
                    .background(BrandColor.paper)
                    .dynamicTypeSize(size)
            }
        }
    }
}
