import SwiftUI

/// What a conversation's money needs while it is open: what was read, the forms, and
/// the questions a line asks before it does something.
@MainActor
@Observable
final class ThreadMoneyState {
    /// #106: a notes-only member sees none of it. A note goes to the crew; a price goes
    /// to the customer, and somebody who can't text them has no business sending one.
    var canSee = false

    var payments: ThreadPaymentsModel?
    var changer: PaymentChanger?
    /// The payment form is open, and the work it asks for, when that is known (D223, D345).
    var isAsking = false
    var agreed: PaymentPrefill?
    /// The customer whose texts and calls are being saved, for the bank that asks (D365).
    var exportingFor: String?
    /// The work whose money somebody asked for on another screen, once its form has opened here.
    private var askedFor: PaymentPrefill?

    var quotes: ThreadQuotesModel?
    let form = QuoteForm()
    var quoteToWithdraw: Quote?
    var quoteToUndo: Quote?
    var quoteToDecline: Quote?
    /// They said yes to one of its prices, and somebody has to say which (D282).
    var quoteToAccept: Quote?
    var quoteToDelete: Quote?

    func ask(for quote: Quote) {
        agreed = PaymentPrefill(
            quoteId: quote.id, amountCents: quote.to_bill_cents ?? quote.amount_cents, description: quote.description
        )
        isAsking = true
    }

    /// Most likely for the work finished last, when nobody asked for it (D345).
    func askForNewPayment() {
        agreed = payments?.workDone.map { PaymentPrefill(taskId: $0.task_id, isGuess: true, description: $0.title) }
        isAsking = true
    }

    /// Both have to be read before the form for a quote can open.
    var canAsk: Bool { payments?.account != nil && quotes?.isRead == true }

    /// Once, or coming back to the conversation would open it again. Somebody may have asked
    /// already, and then the conversation says so itself (D338).
    func askOnce(for work: PaymentPrefill) {
        guard askedFor != work else { return }
        askedFor = work
        guard let quoteId = work.quoteId else {
            agreed = work
            isAsking = true
            return
        }
        if let quote = quotes?.rows.first(where: { $0.id == quoteId }), quote.to_bill_cents != nil { ask(for: quote) }
    }

    func retry() {
        Task {
            if payments?.failed == true { await payments?.reloadRequests() }
            if quotes?.failed == true { await quotes?.load() }
        }
    }
}

/// The payments and the quotes of a conversation, most pressing first (D243, D245).
/// The line under the name and the list behind it both read this.
struct ThreadMoney {
    var payments: [PaymentRequest] = []
    var quotes: [Quote] = []
    var lines: [MoneyLine] = []
    /// What somebody can start, from the list's own "+".
    var actions: [LineAction] = []
    /// Leaves the quote being written, while one is.
    var closeForm: (@MainActor () -> Void)?
    /// Couldn't be read, and there is nothing older to show.
    var failed = false
}

extension ThreadMoney {
    /// Everything a line does, in one place for the payments and the quotes.
    @MainActor
    init(
        _ state: ThreadMoneyState,
        /// #315: a view-only observer reads the money and is offered nothing.
        canAct: Bool,
        /// Tasks whose customer was offered times (D277).
        offered: Set<String>,
        locale: String?,
        /// Opens the planner with this task's booking up.
        onBook: @escaping @MainActor (_ taskId: String) -> Void,
        /// Puts words in the message box. Nil where the customer can't be texted.
        onWrite: (@MainActor (String) -> Void)? = nil,
        onSent: @escaping @MainActor () -> Void
    ) {
        guard state.canSee else { return }
        payments = state.payments?.requests ?? []
        quotes = state.quotes?.visible ?? []
        failed = state.payments?.failed == true || state.quotes?.failed == true

        let isAccountRead = state.payments?.account != nil
        let canCharge = state.payments?.canCharge == true
        let owed = (state.payments?.visibleRequests ?? []).map { row in
            paymentLine(
                row, changer: canAct ? state.changer : nil, locale: locale, onWrite: onWrite,
                onExport: { state.exportingFor = row.contact_id }
            )
        }
        let quoted = quotes.map { quote in
            quoteLine(
                quote,
                canAct: canAct,
                isOffered: quote.task.map { offered.contains($0.id) } == true,
                canUndo: canUndoAcceptance(quote),
                isSending: state.quotes?.sendingId == quote.id,
                canCharge: canCharge,
                asksForPayment: isAccountRead,
                locale: locale
            ) { step in
                state.take(step, on: quote, locale: locale, onBook: onBook, onSent: onSent)
            }
        }
        lines = (owed + quoted).byRank
        if state.form.isOpen {
            closeForm = { if state.quotes?.busy != true { state.form.dismiss() } }
        }

        guard canAct else { return }
        if state.quotes != nil {
            actions.append(LineAction(id: "quote", label: AppStrings.translate(locale, "quotes.newQuote")) {
                state.form.close()
                state.form.isNew = true
            })
        }
        // The form draws once the workspace's own answer is in, so the way to it waits too.
        if isAccountRead {
            actions.append(LineAction(id: "ask", label: AppStrings.translate(locale, "payments.recordAction")) {
                state.askForNewPayment()
            })
        }
    }
}

private extension ThreadMoneyState {
    func take(
        _ step: QuoteStep,
        on quote: Quote,
        locale: String?,
        onBook: @MainActor (String) -> Void,
        onSent: @escaping @MainActor () -> Void
    ) {
        quotes?.notice = nil
        switch step {
        case .book(let taskId): onBook(taskId)
        case .send: Task { if await quotes?.send(quote.id, locale: locale) == true { onSent() } }
        case .sendAgain(let messageId):
            Task { if await quotes?.sendAgain(quote.id, messageId: messageId, locale: locale) == true { onSent() } }
        case .remind: Task { if await quotes?.remind(quote.id, locale: locale) == true { onSent() } }
        case .stopReminders: Task { await stopReminders(quote, locale: locale) }
        case .askForPayment:
            ask(for: quote)
        case .paid(let way):
            if let work = quote.workToBill { changer?.paidFor(work, by: way, locale: locale) }
        case .unsettle: changer?.unsettle(quote.id, locale: locale)
        case .settle:
            if let work = quote.workToBill { changer?.settle(work, locale: locale) }
        case .revise: form.revise(quote)
        case .edit: form.edit(quote)
        case .saidYes:
            if quote.options == nil {
                Task { await recordYes(quote, locale: locale) }
            } else {
                quoteToAccept = quote
            }
        case .withdraw: quoteToWithdraw = quote
        case .decline: quoteToDecline = quote
        case .undo: quoteToUndo = quote
        case .delete: quoteToDelete = quote
        }
    }

    func stopReminders(_ quote: Quote, locale: String?) async {
        guard await quotes?.setReminders(quote, on: false, locale: locale) == true else { return }
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: AppStrings.translate(locale, "quotes.remindersStopped"),
            locale: locale,
            undo: { Task { _ = await self.quotes?.setReminders(quote, on: true, locale: locale) } }
        )
    }

}

extension ThreadMoneyState {
    /// Heard on the phone. The line then offers to book the work, so a slip is only undone.
    @discardableResult
    func recordYes(_ quote: Quote, option: Int? = nil, locale: String?) async -> Bool {
        guard await quotes?.decide(quote, action: "accept", option: option, locale: locale) == true else {
            return false
        }
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: AppStrings.translate(locale, "quotes.markAccepted"),
            locale: locale,
            undo: { Task { await self.quotes?.decide(quote, action: "undo-acceptance", locale: locale) } }
        )
        return true
    }
}
