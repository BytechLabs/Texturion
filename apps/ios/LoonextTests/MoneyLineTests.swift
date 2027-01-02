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

    private let toBill = #","task":{"id":"t1","booked":true,"done":true},"to_bill_cents":45000"#

    private func finished(_ canAct: Bool = true, canCharge: Bool = true, _ extra: String = "") throws -> MoneyLine {
        quoteLine(
            try quote("accepted", [], toBill + extra), canAct: canAct, canUndo: false, isSending: false,
            canCharge: canCharge, asksForPayment: true, locale: "en", onStep: { _ in }
        )
    }

    func testFinishedWorkAsksForItsMoney() throws {
        let shown = try finished()
        XCTAssertEqual(shown.title, "Done, $450 to bill")
        XCTAssertEqual(shown.tone, .good)
        XCTAssertNil(shown.state)
        XCTAssertEqual(shown.main?.label, "Ask for payment")
        XCTAssertEqual(
            shown.more.map(\.label),
            ["Paid in cash", "Paid by cheque", "Paid by transfer", "Paid another way", "Nothing left to bill"]
        )
        XCTAssertEqual(try finished(canCharge: false).main?.label, "New payment")
        // What never arrived says so first.
        XCTAssertEqual(try finished(true, lost).title, "Quote for $480, not\u{00A0}delivered")

        let watched = try finished(false)
        XCTAssertEqual(watched.title, "Done, $450 to bill")
        XCTAssertNil(watched.main)
        XCTAssertTrue(watched.more.isEmpty)
    }

    func testFinishedWorkHasOneLine() throws {
        let done = #","task":{"id":"t1","booked":true,"done":true}"#
        // Its money was asked for, so the request is its line.
        XCTAssertFalse(quoteIsWorthShowing(try quote("accepted", [], done), now: Date()))
        XCTAssertTrue(quoteIsWorthShowing(try quote("accepted", [], toBill), now: Date()))
        let settled = line(try quote("accepted", ["undo_acceptance"], done + #","settled":true"#))
        XCTAssertEqual(settled.title, "$480, nothing left to bill")
        XCTAssertNil(settled.state)
        XCTAssertEqual(settled.tone, .plain)
        // "Undo their yes" beside the way back would be pressed for it.
        XCTAssertEqual(settled.more.map(\.label), ["Still to bill"])
        XCTAssertNil(settled.main)
        let ahead = #","task":{"id":"t1","booked":true}"#
        XCTAssertEqual(line(try quote("accepted", [], ahead)).state, "Booked")
    }

    private func openMoney(_ server: AnsweringServer) async -> ThreadMoneyState {
        let api = AppGraph(sessionStore: signedInStore(), transport: server).api
        let state = ThreadMoneyState()
        state.canSee = true
        let payments = ThreadPaymentsModel(
            payments: PaymentsApi(api: api), companyId: "co-to-bill", conversationId: "c1", role: "owner"
        )
        let quotes = ThreadQuotesModel(quotes: QuotesApi(api: api), companyId: "co-to-bill", conversationId: "c1")
        state.payments = payments
        state.quotes = quotes
        XCTAssertFalse(state.canAsk)
        XCTAssertFalse(payments.canStart, "nobody knows yet what was finished last")
        await payments.load()
        XCTAssertTrue(payments.canStart)
        await quotes.load()
        return state
    }

    private var billed: [String: String] {
        let row = #"{"id":"q1","amount_cents":48000,"currency":"usd","description":"Deck","status":"accepted"\#(toBill)}"#
        return [
            "GET /v1/quotes": #"{"data":[\#(row)]}"#,
            "GET /v1/payments/account": #"{"connected":true,"readiness":"ready","currency":"usd","charges_enabled":true}"#,
            "GET /v1/conversations/c1/payment-requests": #"{"payment_requests":[]}"#,
        ]
    }

    func testAskingFromAnotherScreenOpensTheFormOnce() async throws {
        let state = await openMoney(AnsweringServer(billed))
        XCTAssertTrue(state.canAsk)
        state.askOnce(for: PaymentPrefill(quoteId: "q1", description: "Deck"))
        XCTAssertTrue(state.isAsking)
        XCTAssertEqual(state.agreed, PaymentPrefill(quoteId: "q1", amountCents: 45_000, description: "Deck"))

        // Coming back to the conversation isn't asking again, and a payment of its own starts empty.
        state.isAsking = false
        state.askOnce(for: PaymentPrefill(quoteId: "q1", description: "Deck"))
        XCTAssertFalse(state.isAsking)
        state.askForNewPayment()
        XCTAssertNil(state.agreed)
        XCTAssertTrue(state.isAsking)
    }

    func testWorkNobodyQuotedIsNamedAndItsPriceIsLeftToThem() async throws {
        let work = PaymentPrefill(taskId: "t9", description: " Replace the blower motor ")
        let state = await openMoney(AnsweringServer(billed))
        state.askOnce(for: work)
        XCTAssertEqual(state.agreed, work)
        XCTAssertEqual(work.suggested, "Replace the blower motor")
        // Somebody chose the work, so other words are still for it.
        XCTAssertEqual(work.taskId(describedAs: "Blower motor and labour"), "t9")
    }

    func testANewPaymentStartsWithTheWorkFinishedLast() async throws {
        var answers = billed
        answers["GET /v1/conversations/c1/payment-requests"] =
            #"{"payment_requests":[],"work_done":{"task_id":"t9","title":"Replace the blower motor"}}"#
        let state = await openMoney(AnsweringServer(answers))
        state.askForNewPayment()
        XCTAssertEqual(state.agreed?.description, "Replace the blower motor")
        XCTAssertNil(state.agreed?.amountCents)
        XCTAssertEqual(state.agreed?.taskId(describedAs: "Replace the blower motor"), "t9")
        XCTAssertNil(state.agreed?.taskId(describedAs: "Deposit for the furnace"))
    }

    func testAPaymentSaysOnlyTheWorkItIsFor() async throws {
        let server = AnsweringServer(["POST /v1/conversations/c1/payments": "{}"])
        let api = PaymentsApi(api: AppGraph(sessionStore: signedInStore(), transport: server).api)
        try? await api.record(companyId: "co-1", conversationId: "c1", id: "p1", amountCents: 100, description: "Deposit", paidBy: nil)
        try? await api.record(
            companyId: "co-1", conversationId: "c1", id: "p2", amountCents: 100, description: "Motor", paidBy: nil, taskId: "t9"
        )
        let bodies = await server.sent.map(\.body)
        let common: [String: JSONValue] = ["amount_cents": .number(100), "paid_by": .null]
        XCTAssertEqual(bodies, [
            .object(common.merging(["id": .string("p1"), "description": .string("Deposit")]) { $1 }),
            .object(common.merging(["id": .string("p2"), "description": .string("Motor"), "task_id": .string("t9")]) { $1 }),
        ])
    }

    func testAskingForWhatSomebodyElseAskedForOpensNothing() async throws {
        var answers = billed
        answers["GET /v1/quotes"] = billed["GET /v1/quotes"]?.replacingOccurrences(of: "45000", with: "null")
        let state = await openMoney(AnsweringServer(answers))
        state.askOnce(for: PaymentPrefill(quoteId: "q1", description: "Deck"))
        XCTAssertFalse(state.isAsking)
    }

    func testWhatWasAskedForIsTakenOffAtOnce() async throws {
        let state = await openMoney(AnsweringServer(billed))
        let quotes = try XCTUnwrap(state.quotes)
        quotes.takeOff(20_000, from: "q1")
        XCTAssertEqual(quotes.rows.first?.to_bill_cents, 25_000)
        quotes.takeOff(25_000, from: "q1")
        XCTAssertNil(quotes.rows.first?.to_bill_cents)
    }

    private func work() throws -> WorkToBill {
        try JSONDecoder().decode(WorkToBill.self, from: Data("""
        {"quote_id":"q1","conversation_id":"c1","amount_cents":45000,"currency":"usd","description":"Deck",
         "done_at":"2026-12-28T15:00:00Z","can_ask":true,"contact":{"name":"Maria","phone_e164":"+14155550111"}}
        """.utf8))
    }

    /// One press on For you. Returns what reached the server.
    private func press(
        _ answers: [String: String], _ step: @escaping @MainActor (PaymentChanger) throws -> Void
    ) async throws -> [AnsweringServer.Sent] {
        let server = AnsweringServer(answers)
        let api = AppGraph(sessionStore: signedInStore(), transport: server).api
        let changed = expectation(description: "changed")
        let changer = PaymentChanger(payments: PaymentsApi(api: api), companyId: "co1", canText: true) { changed.fulfill() }
        try step(changer)
        await fulfillment(of: [changed], timeout: 5)
        return await server.sent
    }

    func testWorkTheyPaidForBeforeAnybodyAskedCountsTowardsItsQuote() async throws {
        let paid = #"""
        {"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd","description":"Deck","status":"paid"}
        """#
        let sent = try await press(["POST /v1/conversations/c1/payments": paid]) {
            $0.paidFor(try self.work(), by: "cash", locale: "en")
        }
        let body = try XCTUnwrap(sent.first?.body)
        XCTAssertEqual(body["quote_id"], .string("q1"))
        XCTAssertEqual(body["paid_by"], .string("cash"))
        XCTAssertEqual(body["amount_cents"], .number(45_000))
        XCTAssertEqual(AppRouter.shared.notice?.text, "$450 marked as paid.")
    }

    func testTheConversationWritesDownCashForTheSameWork() throws {
        let row = try quote("accepted", [], toBill)
        let work = try XCTUnwrap(row.workToBill)
        XCTAssertEqual([work.quote_id, work.description], [row.id, row.description])
        XCTAssertEqual(work.amount_cents, 45_000)
        XCTAssertNil(try quote("accepted", []).workToBill)
    }

    func testWorkWithNothingLeftToBillSaysSoToTheServer() async throws {
        let sent = try await press(["POST /v1/quotes/q1/settled": #"{"id":"q1","status":"accepted"}"#]) {
            $0.settle(try self.work(), locale: "en")
        }
        XCTAssertEqual(sent.map(\.body), [.object(["settled": .bool(true)])])
        XCTAssertEqual(AppRouter.shared.notice?.text, "Nothing left to bill")
        XCTAssertNotNil(AppRouter.shared.notice?.action)
        let back = try await press(["POST /v1/quotes/q1/settled": #"{"id":"q1","status":"accepted"}"#]) {
            $0.unsettle("q1", locale: "en")
        }
        XCTAssertEqual(back.map(\.body), [.object(["settled": .bool(false)])])
    }

    func testMoneyThatIsNoLongerOwedCanBePutBack() async throws {
        let row = try request("")
        let sent = try await press([
            "POST /v1/payment-requests/p1/cancel":
                #"{"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd","description":"Deck","status":"cancelled"}"#,
        ]) { $0.settle(row, .cancel, locale: "en") }
        XCTAssertEqual(sent.count, 1)
        XCTAssertEqual(AppRouter.shared.notice?.text, "$450 is no longer owed.")
        XCTAssertNotNil(AppRouter.shared.notice?.action)

        let dropped = try JSONDecoder().decode(PaymentRequest.self, from: Data("""
        {"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd",
         "description":"Second half","status":"cancelled","allowed_actions":["mark_unpaid"]}
        """.utf8))
        let api = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).api
        let changer = PaymentChanger(payments: PaymentsApi(api: api), companyId: "co1", canText: true) {}
        let shown = paymentLine(dropped, changer: changer, locale: "en")
        XCTAssertEqual(shown.title, "No longer owed, $450")
        XCTAssertEqual(shown.more.map(\.label), ["Still owed"])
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

    func testAFinishedTaskAsksOnlyWhereCardsAreTaken() async {
        for (readiness, key) in [("ready", "quotes.askForPayment"), ("not_connected", "payments.recordAction")] {
            let server = AnsweringServer([
                "GET /v1/tasks/t9": """
                {"id":"t9","number":57,"company_id":"co1","title":"Replace the blower motor","created_by_user_id":"u1","done":true,
                 "status":"done","created_at":"2026-12-27T15:00:00Z","updated_at":"2026-12-27T15:00:00Z","ask_in":"c1"}
                """,
                "GET /v1/payments/account": #"{"connected":true,"readiness":"\#(readiness)","currency":"cad"}"#,
            ])
            let model = TaskDetailModel(
                graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "co-task-\(readiness)", taskId: "t9"
            )
            await model.load()
            await model.loadPayoutAccount()
            XCTAssertEqual(model.canCharge, readiness == "ready")
            XCTAssertEqual(model.askKey, key)
        }
    }

    func testForYouAsksOnlyWhereCardsAreTaken() async {
        for (readiness, canCharge) in [("ready", true), ("not_connected", false)] {
            let server = AnsweringServer(["GET /v1/payments/account": #"{"connected":true,"readiness":"\#(readiness)","currency":"cad"}"#])
            let api = AppGraph(sessionStore: signedInStore(), transport: server).api
            let changer = PaymentChanger(payments: PaymentsApi(api: api), companyId: "co-\(readiness)", canText: true) {}
            XCTAssertFalse(changer.canCharge)
            await changer.loadAccount()
            XCTAssertEqual(changer.canCharge, canCharge, readiness)
        }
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

    /// Paid two months ago, since that is when most disputes start (D365).
    private func disputed(_ stands: String, actions: String = "", state: String = "disputed") throws -> PaymentRequest {
        let paid = ISO8601DateFormatter().string(from: Date(timeIntervalSinceNow: -60 * 86_400))
        return try JSONDecoder().decode(PaymentRequest.self, from: Data("""
        {"id":"p1","conversation_id":"c1","contact_id":"k1","amount_cents":45000,"currency":"usd","description":"Water heater",
         "status":"paid","state":"\(state)","created_at":"\(paid)","paid_at":"\(paid)",
         \(state == "disputed" ? "\"disputed_at\":\"\(paid)\"," : "")"dispute":{\(stands)},"allowed_actions":[\(actions)]}
        """.utf8))
    }

    func testADisputeSaysUntilWhenToAnswerAndHasWhatABankWantsToSee() async throws {
        let row = try disputed(#""answer_by":"2031-06-12T20:00:00Z""#, actions: #""answer_dispute","export_history""#)
        let api = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).api
        let changer = PaymentChanger(payments: PaymentsApi(api: api), companyId: "co1", canText: true) {}
        var isExporting = false
        let shown = paymentLine(row, changer: changer, locale: "en", onExport: { isExporting = true })
        XCTAssertEqual(shown.state, "Answer in Stripe by Jun\u{00A0}12")
        XCTAssertEqual(shown.main?.label, "Open Stripe")
        XCTAssertEqual(shown.more.map(\.label), ["Export texts and calls"])
        shown.more.first?.onSelect()
        XCTAssertTrue(isExporting)
        XCTAssertEqual(row.leadState, "disputed")
    }

    func testADisputeWithNothingLeftToDoDoesNotLead() throws {
        let yesterday = ISO8601DateFormatter().string(from: Date(timeIntervalSinceNow: -86_400))
        for (stands, state, title, says, isUndecided) in [
            ("", "disputed", "Disputed, $450", "Waiting for their bank to decide", true),
            (#""outcome":"lost","closed_at":"\#(yesterday)""#, "disputed", "$450 lost", "You lost the dispute", false),
            (#""outcome":"won","closed_at":"\#(yesterday)""#, "paid", "$450 paid", "You won the dispute", false),
        ] {
            let row = try disputed(stands, state: state)
            let shown = paymentLine(row, changer: nil, locale: "en")
            XCTAssertEqual(shown.title, title)
            XCTAssertEqual(shown.state, says)
            XCTAssertNil(shown.main)
            XCTAssertNotEqual(row.leadState, "disputed")
            XCTAssertEqual(row.isUndecided, isUndecided)
            // Decided yesterday, so it stays for the week although it was paid long ago.
            XCTAssertTrue(
                isUndecided || paymentRequestWorthShowing(state: row.resolvedState, createdAt: row.created_at, paidAt: row.lastChange)
            )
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
