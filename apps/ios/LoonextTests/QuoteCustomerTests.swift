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
            companyId: "c1", contactId: "k1", amountCents: 125_000,
            description: "Porch steps", expiresAt: until, autoRemind: true
        )
        XCTAssertEqual(quote.conversation_id, "c9")
        let sent = await server.sent
        XCTAssertEqual(sent.last?.body, JSONValue.object([
            "contact_id": .string("k1"),
            "amount_cents": .number(125_000),
            "description": .string("Porch steps"),
            "expires_at": .string(until),
            "auto_remind": .bool(true),
        ]))
    }

    func testTheSheetInBothThemes() async throws {
        try await keepPictures("quote customer", height: 560) { server in
            QuoteCustomerSheet(
                quotes: QuotesApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api),
                companyId: "c1", contactId: "k1", customerName: "Dana Whitfield", currency: .cad, onSaved: { _ in }
            )
        }
    }
}
