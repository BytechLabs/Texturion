import XCTest
@testable import Loonext

/// One quote or one payment in one line. Mirrors `QuoteRowTest.kt`.
@MainActor
final class MoneyLineTests: XCTestCase {
    private let lost = #","failed_text":{"message_id":"m1","send_again":true}"#
    private let lostReminder = #","failed_text":{"message_id":"m1","send_again":true,"reminder":true}"#

    private func quote(_ status: String, _ actions: [String], _ extra: String = "") throws -> Quote {
        let allowed = actions.map { "\"\($0)\"" }.joined(separator: ",")
        return try JSONDecoder().decode(Quote.self, from: Data("""
        {"id":"q1","amount_cents":48000,"currency":"usd","description":"Deck","status":"\(status)",
         "allowed_actions":[\(allowed)]\(extra)}
        """.utf8))
    }

    private func line(
        _ quote: Quote, canAct: Bool = true, isOffered: Bool = false, onStep: @escaping @MainActor (QuoteStep) -> Void = { _ in }
    ) -> MoneyLine {
        quoteLine(
            quote, canAct: canAct, isOffered: isOffered, canUndo: false, isSending: false, canCharge: false,
            asksForPayment: false, locale: "en", onStep: onStep
        )
    }

    func testAQuoteWhoseTextNeverArrivedSaysSoAndOffersNothingElseThatSends() throws {
        var again: [String] = []
        let shown = line(try quote("draft", ["send", "revise"], lost)) { step in
            if case .sendAgain(let messageId) = step { again.append(messageId) }
        }
        XCTAssertEqual(shown.title, "Quote for $480, not\u{00A0}delivered")
        XCTAssertEqual(shown.detail, "Deck")
        XCTAssertEqual(shown.tone, .failed)
        XCTAssertEqual(shown.main?.label, "Send again")
        XCTAssertFalse(shown.more.contains { $0.id == "send" || $0.id == "remind" })
        shown.main?.actions.first?.onSelect()
        XCTAssertEqual(again, ["m1"])
    }

    func testAReminderThatNeverArrivedSaysSo() throws {
        let shown = line(try quote("viewed", ["remind", "accept"], lostReminder))
        XCTAssertEqual(shown.title, "Quote for $480, reminder not\u{00A0}delivered")
        XCTAssertEqual(shown.tone, .failed)
        XCTAssertEqual(shown.main?.label, "Send again")
        XCTAssertEqual(shown.more.map(\.id), ["accept"])
    }

    func testWhileAFormIsOpenALineKeepsItsButtonInItsMenu() throws {
        let shown = line(try quote("draft", ["edit"], lost)).withoutButton
        XCTAssertNil(shown.main)
        XCTAssertEqual(shown.more.map(\.id), ["again", "edit"])
    }

    func testADraftNobodySentIsNotAFailedOne() throws {
        let shown = line(try quote("draft", ["send"]))
        XCTAssertEqual(shown.title, "Quote for $480, not\u{00A0}sent")
        XCTAssertEqual(shown.main?.label, "Send for $480")
    }

    func testAYesHeardOnThePhoneIsInTheMenuOfAnOpenQuote() throws {
        var steps: [String] = []
        let shown = line(try quote("sent", ["remind", "revise", "accept", "decline", "withdraw"])) { step in
            if case .saidYes = step { steps.append("yes") }
        }
        XCTAssertEqual(shown.more.map(\.label), ["Change", "They said yes", "They said no", "Withdraw"])
        shown.more.first { $0.id == "accept" }?.onSelect()
        XCTAssertEqual(steps, ["yes"])
    }

    func testAQuoteThatRemindsThemByItselfSaysWhenAndCanBeStopped() throws {
        let day = Date().addingTimeInterval(2 * 86_400)
        let waiting = #","next_reminder_at":"\#(day.ISO8601Format())""#
        let shown = line(try quote("sent", ["remind", "revise"], waiting))
        XCTAssertNil(shown.main)
        XCTAssertEqual(shown.state, "Not opened yet, reminder \(TimestampFormat.shortWeekday(day, locale: "en"))")
        XCTAssertEqual(shown.detail, "Deck")
        XCTAssertEqual(shown.more.map(\.label), ["Send a reminder", "Change", "Stop reminders"])
        XCTAssertTrue(line(try quote("sent", ["remind"], waiting), canAct: false).more.isEmpty)
    }

    func testAnAnswerSaysWhoWroteItDown() {
        func said(_ type: String, by actor: String?) -> String {
            let event = ConversationEvent(
                id: "e1", conversation_id: "c1", actor_user_id: actor, type: type, payload: .object([:]),
                created_at: "2026-07-01T09:00:00Z"
            )
            return quoteEventLine(event, actor: "Dana")
        }
        XCTAssertEqual(said("quote_accepted", by: nil), "They said yes to the quote")
        XCTAssertEqual(said("quote_accepted", by: "u1"), "Dana noted that they said yes")
        XCTAssertEqual(said("quote_declined", by: "u1"), "Dana noted that they said no")
    }

    func testHowAQuoteEndedIsInItsTitle() throws {
        let said = [
            ("declined", "Said no to $480"),
            ("withdrawn", "Quote for $480, withdrawn"),
            ("expired", "Quote for $480, expired"),
        ]
        for (status, title) in said {
            let shown = line(try quote(status, ["revise"]))
            XCTAssertEqual(shown.title, title)
            XCTAssertEqual(shown.detail, "Deck")
            XCTAssertEqual(shown.main?.label, "Quote again")
        }
    }

    func testTheyCanStillSayYesOnceThePriceRanOut() throws {
        let late = line(try quote("expired", ["revise", "accept"]))
        XCTAssertEqual(late.main?.label, "Quote again")
        XCTAssertEqual(late.more.map(\.label), ["They said yes"])
        // The server says whether it can be taken back, not the date.
        let ranOut = #","expires_at":"2026-01-01T00:00:00Z""#
        XCTAssertTrue(canUndoAcceptance(try quote("accepted", ["undo_acceptance"], ranOut)))
    }

    func testAQuoteWithSeveralPricesSaysHowFarItGoesAndANoIsToAllOfThem() throws {
        let prices = #","options":[{"name":"Repair","amount_cents":48000},{"name":"New","amount_cents":395000}]"#
        XCTAssertEqual(line(try quote("sent", [], prices)).title, "Quote for $480 to $3,950")
        XCTAssertEqual(line(try quote("draft", ["send"], prices)).main?.label, "Send quote")
        XCTAssertEqual(line(try quote("declined", ["revise"], prices)).title, "Said no to every price")
        XCTAssertEqual(line(try quote("accepted", [], prices + #","chosen_option":0"#)).title, "Said yes to $480")
    }

    func testEachPriceIsOnTheLineToReadOutWhileTheyCanStillPick() throws {
        let prices = #","options":[{"name":"Repair","amount_cents":48000},{"name":"New","amount_cents":395000}]"#
        let shown = line(try quote("sent", [], prices), canAct: false)
        XCTAssertEqual(shown.prices, ["Repair, $480", "New, $3,950"])
        XCTAssertTrue(shown.more.isEmpty)
        XCTAssertEqual(shown.withoutButton.prices, shown.prices)
        XCTAssertTrue(line(try quote("accepted", [], prices + #","chosen_option":1"#)).prices.isEmpty)
        XCTAssertTrue(line(try quote("sent", [])).prices.isEmpty)
    }

    func testTheWayOutOfAFormIsWithTheMoneyWhileOneIsOpen() throws {
        let state = ThreadMoneyState()
        state.canSee = true
        func money() -> ThreadMoney {
            ThreadMoney(state, canAct: true, offered: [], locale: "en", onBook: { _ in }, onSent: {})
        }
        XCTAssertNil(money().closeForm)
        state.form.isNew = true
        state.form.work = "Deck"
        XCTAssertEqual(state.form.openedFor, "new")
        money().closeForm?()
        XCTAssertFalse(state.form.isOpen)
        XCTAssertNil(state.form.openedFor)
        XCTAssertEqual(state.form.work, "Deck", "a new quote keeps what was typed")

        state.form.edit(try quote("draft", ["edit"]))
        XCTAssertEqual(state.form.openedFor, "q1")
        money().closeForm?()
        XCTAssertNil(money().closeForm)
        XCTAssertEqual(state.form.work, "")
    }

    func testNothingIsOfferedToSomebodyWhoOnlyWatches() throws {
        let shown = line(try quote("draft", ["send"], lost), canAct: false)
        XCTAssertNil(shown.main)
        XCTAssertTrue(shown.more.isEmpty)
    }

    private func request(_ extra: String) throws -> PaymentRequest {
        try JSONDecoder().decode(PaymentRequest.self, from: Data("""
        {"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd",
         "description":"Second half","status":"requested","allowed_actions":["mark_paid","remind","cancel"]\(extra)}
        """.utf8))
    }

    func testMoneyWhoseReminderNeverArrivedIsStillOwed() throws {
        let shown = paymentLine(try request(lostReminder), changer: nil, locale: "en")
        XCTAssertEqual(shown.title, "$450 owed, reminder not\u{00A0}delivered")
        XCTAssertEqual(shown.tone, .failed)
    }

    func testARequestWhoseTextNeverArrivedKeepsTheWaysItCanBePaid() throws {
        let row = try request(lost)
        let api = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).api
        let changer = PaymentChanger(payments: PaymentsApi(api: api), companyId: "co1", canText: true) {}
        let shown = paymentLine(row, changer: changer, locale: "en")
        XCTAssertEqual(shown.title, "Request for $450, not\u{00A0}delivered")
        XCTAssertEqual(shown.tone, .failed)
        XCTAssertEqual(shown.main?.label, "Send again")
        XCTAssertEqual(shown.more.map(\.id), paidByHand + ["cancel"])
    }

    func testAReceiptForWhatTheyPaidGoesInTheMessageBox() throws {
        let row = try JSONDecoder().decode(PaymentRequest.self, from: Data("""
        {"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd","description":"Water heater",
         "status":"paid","paid_at":"2026-12-27T15:00:00Z","paid_by":"cash","allowed_actions":["mark_unpaid"],"receipt_text":"Receipt from Harbour"}
        """.utf8))
        let api = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).api
        let changer = PaymentChanger(payments: PaymentsApi(api: api), companyId: "co1", canText: true) {}
        var written: String?
        let shown = paymentLine(row, changer: changer, locale: "en") { written = $0 }
        XCTAssertEqual(shown.more.map(\.id), ["receipt", "unpaid"])
        shown.more.first?.onSelect()
        XCTAssertEqual(written, "Receipt from Harbour")
        // Nothing to press where the customer can't be texted.
        XCTAssertEqual(paymentLine(row, changer: changer, locale: "en").more.map(\.id), ["unpaid"])
    }

    func testAPartRefundSaysHowMuchOfItWentBack() throws {
        for (back, title) in [(10_000, "$100 of $450 refunded"), (45_000, "Refunded, $450")] {
            let row = try JSONDecoder().decode(PaymentRequest.self, from: Data("""
            {"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd","description":"Water heater",
             "status":"paid","paid_at":"2026-12-26T15:00:00Z","refunded_at":"2026-12-27T15:00:00Z","amount_refunded_cents":\(back),
             "allowed_actions":[]}
            """.utf8))
            let api = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).api
            let changer = PaymentChanger(payments: PaymentsApi(api: api), companyId: "co1", canText: true) {}
            XCTAssertEqual(paymentLine(row, changer: changer, locale: "en").title, title)
        }
    }

    func testAYesIsNotBookedFromTheQuoteWhileTheCustomerPicksATime() throws {
        let yes = try quote("accepted", [], #","task":{"id":"t1","booked":false}"#)
        XCTAssertEqual(line(yes).toBook, "t1")
        let offered = line(yes, isOffered: true)
        XCTAssertNil(offered.toBook)
        XCTAssertNil(offered.main)
    }

    /// The row on For you. Mirrors `outstanding-quotes-remind.test.tsx`.
    func testForYouOffersWhatIsLeftToDoAboutAQuote() throws {
        let api = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).api
        let quotes = QuotesApi(api: api)
        let crew = QuoteChaser(quotes: quotes, companyId: "co1", canText: true) {}
        let open = ["remind", "revise", "accept", "decline"]
        XCTAssertEqual(crew.steps(for: try quote("sent", open)), [.remind, .saidYes])
        XCTAssertEqual(crew.steps(for: try quote("sent", open, lost)), [.sendAgain(messageId: "m1"), .saidYes])
        // Reminded already, so what's left is their answer.
        XCTAssertEqual(crew.steps(for: try quote("viewed", ["revise", "accept"])), [.saidYes])
        let watcher = QuoteChaser(quotes: quotes, companyId: "co1", canText: false) {}
        XCTAssertEqual(watcher.steps(for: try quote("sent", [], lost)), [])
    }

    func testAYesFromForYouSaysWhichPriceItIsFor() async throws {
        let server = AnsweringServer(["POST /v1/quotes/q1/accept": #"{"accepted":true}"#])
        let quotes = QuotesApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api)
        let answered = expectation(description: "answered")
        let chaser = QuoteChaser(quotes: quotes, companyId: "co1", canText: true) { answered.fulfill() }
        chaser.take(.saidYes, on: try quote("sent", ["accept"]), name: "Maria", option: 1, locale: "en")
        await fulfillment(of: [answered], timeout: 5)
        let sent = await server.sent
        XCTAssertEqual(sent.map(\.body), [.object(["option": .number(1)])])
        XCTAssertEqual(AppRouter.shared.notice?.text, "Maria said yes")
    }
}
