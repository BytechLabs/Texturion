import SwiftUI

/// Who still owes money, oldest first: they paid, or they need a reminder (D259). Finished work
/// nobody asked the money for stands above it, because the customer doesn't know yet (D338).
/// A dispute to answer is first: its money is gone if nobody does in time (D365).
struct MoneyOwedPanel: View {
    let owed: MoneyOwed
    let changer: PaymentChanger?
    let onOpenConversation: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    private enum Row: Identifiable {
        case asked(PaymentRequest)
        case toBill(WorkToBill)
        case toAnswer(PaymentRequest)

        var id: String {
            switch self {
            case .asked(let request), .toAnswer(let request): return request.id
            case .toBill(let work): return work.id
            }
        }
    }

    private var all: [Row] {
        let lost = owed.data.filter { $0.failed_text != nil }
        let waiting = owed.data.filter { $0.failed_text == nil }
        return owed.to_answer.map(Row.toAnswer) + lost.map(Row.asked) + owed.to_bill.map(Row.toBill) + waiting.map(Row.asked)
    }

    /// One for each currency.
    private var sums: [MoneyTotal] {
        owed.to_bill.reduce(into: owed.totals) { sums, work in
            let at = sums.firstIndex { $0.currency == work.currency }
            let sum = MoneyTotal(
                currency: work.currency, amount_cents: work.amount_cents + (at.map { sums[$0].amount_cents } ?? 0)
            )
            if let at { sums[at] = sum } else { sums.append(sum) }
        }
    }

    private var alert: String? {
        let late = owed.data.filter { isLate($0) }.count
        let said = [
            ("inbox.forYouDisputed", owed.to_answer.count), ("inbox.forYouToBill", owed.to_bill.count), ("inbox.forYouLate", late),
        ]
            .filter { $0.1 > 0 }
            .map { AppStrings.translate(appLocale, $0.0, ["count": String($0.1)]) }
        return said.isEmpty ? nil : said.joined(separator: ", ")
    }

    var body: some View {
        let all = all
        let rows = showsAll ? all : all.firstMenuRows
        return PanelSection(
            AppStrings.translate(appLocale, "payments.owedTitle"),
            figure: sums.isEmpty ? nil : sums.map { $0.label(locale: appLocale) }.joined(separator: " + "),
            alert: alert,
            failure: lostWords(owed.data.filter { $0.failed_text != nil }.count, appLocale)
        ) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                if index > 0 { RowDivider() }
                switch row {
                case .asked(let request): line(request)
                case .toBill(let work): line(work)
                case .toAnswer(let request): line(disputed: request)
                }
            }
            if all.count > rows.count {
                ShowAllRow(count: all.count) { showsAll = true }
            }
        }
        .task(id: owed.to_bill.isEmpty) {
            if !owed.to_bill.isEmpty { await changer?.loadAccount() }
        }
    }

    private func line(disputed request: PaymentRequest) -> some View {
        MenuRow(
            title: menuRowName(request.contact?.name, request.contact?.phone_e164) ?? request.description,
            detail: AppStrings.translate(appLocale, "payments.stateDisputed"),
            amount: request.amountLabel(locale: appLocale),
            note: request.dispute.flatMap { answerDay($0, locale: appLocale) }.map { day in
                MenuRowNote(
                    text: AppStrings.translate(appLocale, "payments.answerBy", ["date": day]), color: BrandColor.overdueAmber
                )
            },
            isBusy: false,
            actions: [],
            onOpen: { onOpenConversation(request.conversation_id) }
        )
    }

    private func line(_ work: WorkToBill) -> some View {
        let who = menuRowName(work.contact?.name, work.contact?.phone_e164)
        return MenuRow(
            title: who ?? work.description,
            detail: who == nil ? nil : work.description,
            amount: work.amountLabel(locale: appLocale),
            // The sign its line has in the conversation.
            note: MenuRowNote(
                text: AppStrings.translate(appLocale, "quotes.unbilled"), symbol: "banknote", color: BrandColor.ink
            ),
            isBusy: changer?.busyId == work.id,
            actions: actions(work),
            onOpen: { onOpenConversation(work.conversation_id) }
        )
    }

    private func actions(_ work: WorkToBill) -> [LineAction] {
        guard let changer, work.can_ask else { return [] }
        let ask = LineAction(id: "ask", label: AppStrings.translate(appLocale, "quotes.askForPayment")) {
            AppRouter.shared.askForPayment(conversationId: work.conversation_id, for: work.prefill)
        }
        return (changer.canText && changer.canCharge ? [ask] : []) + changer.waysToBill(work, locale: appLocale)
    }

    private func line(_ request: PaymentRequest) -> some View {
        let who = menuRowName(request.contact?.name, request.contact?.phone_e164)
        return MenuRow(
            title: who ?? request.description,
            detail: who == nil ? nil : request.description,
            amount: request.amountLabel(locale: appLocale),
            note: note(request),
            isBusy: changer?.busyId == request.id,
            actions: actions(request),
            onOpen: { onOpenConversation(request.conversation_id) }
        )
    }

    private func note(_ request: PaymentRequest) -> MenuRowNote? {
        if changer?.textingId == request.id {
            return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.sending"))
        }
        if let failed = request.failed_text { return notDelivered(failed, appLocale) }
        let isRequestLate = isLate(request)
        if request.reminded_at != nil, !request.can("remind") {
            return MenuRowNote(
                text: AppStrings.translate(appLocale, isRequestLate ? "payments.lateReminded" : "quotes.reminded"), symbol: "paperplane",
                color: isRequestLate ? BrandColor.overdueAmber : BrandColor.muted600
            )
        }
        guard isRequestLate else {
            return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.waiting"), symbol: "hourglass")
        }
        let days = daysOwed(request, now: Date())
        let said = days == 1
            ? AppStrings.translate(appLocale, "payments.forDay")
            : AppStrings.translate(appLocale, "payments.forDays", ["days": String(days)])
        return MenuRowNote(text: said, color: BrandColor.overdueAmber)
    }

    private func actions(_ request: PaymentRequest) -> [LineAction] {
        guard let changer else { return [] }
        var all: [LineAction] = []
        if let failed = request.failed_text {
            // They never got the request, so a reminder of it says nothing. It is sent again instead.
            if failed.send_again, changer.canText {
                all.append(LineAction(id: "again", label: AppStrings.translate(appLocale, "thread.sendAgain")) {
                    changer.settle(request, .sendAgain(messageId: failed.message_id), locale: appLocale)
                })
            }
        } else if request.can("remind") {
            all.append(LineAction(id: "remind", label: AppStrings.translate(appLocale, "quotes.remind")) {
                changer.settle(request, .remind, locale: appLocale)
            })
        }
        if request.can("mark_paid") {
            all += paidWays(appLocale) { changer.settle(request, .paid($0), locale: appLocale) }
        }
        return all
    }
}

/// What never arrived stands above what only needs time. The rest keeps its order.
private func undeliveredFirst<Row>(_ rows: [Row], isLost: (Row) -> Bool) -> [Row] {
    rows.filter(isLost) + rows.filter { !isLost($0) }
}

/// What never arrived is said on the closed line too.
private func lostWords(_ count: Int, _ locale: String) -> String? {
    count > 0 ? AppStrings.translate(locale, "inbox.forYouLost", ["count": String(count)]) : nil
}

/// The text that carried it never arrived, said the way the conversation says it.
private func notDelivered(_ failed: FailedText, _ locale: String) -> MenuRowNote {
    MenuRowNote(
        text: AppStrings.translate(locale, failed.note),
        symbol: "exclamationmark.circle", color: BrandColor.destructive
    )
}

/// Quotes nobody has answered yet, oldest first: one sent this morning needs nothing (#287).
struct OutstandingQuotesPanel: View {
    let quotes: [Quote]
    let chaser: QuoteChaser?
    let onOpenConversation: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false
    /// Said yes, and has several prices to pick from.
    @State private var choosing: Quote?

    private var rows: [Quote] {
        let oldestFirst = quotes.sorted { ($0.sent_at ?? "\u{FFFF}") < ($1.sent_at ?? "\u{FFFF}") }
        let waiting = undeliveredFirst(oldestFirst) { $0.failed_text != nil }
        return showsAll ? waiting : waiting.firstMenuRows
    }

    var body: some View {
        PanelSection(
            AppStrings.translate(appLocale, "quotes.outstandingTitle"),
            figure: String(quotes.count),
            failure: lostWords(quotes.filter { $0.failed_text != nil }.count, appLocale)
        ) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, quote in
                if index > 0 { RowDivider() }
                row(quote)
            }
            if quotes.count > rows.count {
                ShowAllRow(count: quotes.count) { showsAll = true }
            }
        }
        .sheet(item: $choosing) { quote in
            AcceptedPriceSheet(quote: quote) { option in
                choosing = nil
                chaser?.take(.saidYes, on: quote, name: name(on: quote), option: option, locale: appLocale)
            } onDismiss: {
                choosing = nil
            }
        }
    }

    private func name(on quote: Quote) -> String? {
        menuRowName(quote.contact?.name, quote.contact?.phone_e164)
    }

    private func row(_ quote: Quote) -> some View {
        let who = name(on: quote)
        return MenuRow(
            title: who ?? quote.description,
            detail: who == nil ? nil : quote.description,
            amount: quote.amountLabel(locale: appLocale),
            note: note(quote),
            isBusy: chaser?.busyId == quote.id,
            actions: actions(quote, name: who),
            onOpen: { onOpenConversation(quote.conversation_id) }
        )
    }

    private func canRemind(_ quote: Quote) -> Bool {
        quote.failed_text == nil && quote.allowed_actions?.contains("remind") == true
    }

    private func actions(_ quote: Quote, name: String?) -> [LineAction] {
        guard let chaser else { return [] }
        return chaser.steps(for: quote).map { step in
            LineAction(id: step.id, label: label(step)) {
                if step == .saidYes, quote.options != nil {
                    choosing = quote
                } else {
                    chaser.take(step, on: quote, name: name, locale: appLocale)
                }
            }
        }
    }

    private func label(_ step: QuoteChaser.Step) -> String {
        switch step {
        case .sendAgain: return AppStrings.translate(appLocale, "thread.sendAgain")
        case .remind: return AppStrings.translate(appLocale, "quotes.remind")
        case .saidYes: return AppStrings.translate(appLocale, "quotes.markAccepted")
        }
    }

    /// What decides whether to chase, never the deadline.
    private func note(_ quote: Quote) -> MenuRowNote {
        if chaser?.textingId == quote.id { return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.sending")) }
        if let failed = quote.failed_text { return notDelivered(failed, appLocale) }
        if quote.reminded_at != nil, !canRemind(quote) {
            return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.reminded"), symbol: "paperplane")
        }
        if quote.shownStatus() == "viewed" {
            return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.opened"), symbol: "eye")
        }
        return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.statusSent"))
    }
}
