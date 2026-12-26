import SwiftUI

/// Who still owes money, oldest first: they paid, or they need a reminder (D257).
struct MoneyOwedPanel: View {
    let owed: MoneyOwed
    let changer: PaymentChanger?
    let onOpenConversation: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    private var rows: [PaymentRequest] { showsAll ? owed.data : owed.data.firstMenuRows }

    private var alert: String? {
        let late = owed.data.filter { isLate($0) }.count
        return late > 0 ? AppStrings.translate(appLocale, "inbox.forYouLate", ["count": String(late)]) : nil
    }

    var body: some View {
        PanelSection(
            AppStrings.translate(appLocale, "payments.owedTitle"),
            figure: owed.totals.map { $0.label(locale: appLocale) }.joined(separator: " + "),
            alert: alert
        ) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, request in
                if index > 0 { RowDivider() }
                row(request)
            }
            if owed.data.count > rows.count {
                ShowAllRow(count: owed.data.count) { showsAll = true }
            }
        }
    }

    private func row(_ request: PaymentRequest) -> some View {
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
        if changer?.remindingId == request.id {
            return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.sending"))
        }
        if request.failed_text != nil { return notDelivered(appLocale) }
        let isRequestLate = isLate(request)
        if request.reminded_at != nil, !request.can("remind") {
            return MenuRowNote(
                text: AppStrings.translate(appLocale, "quotes.reminded"), symbol: "paperplane",
                color: isRequestLate ? BrandColor.overdueAmber : BrandColor.muted600
            )
        }
        guard isRequestLate else { return nil }
        let days = daysOwed(request, now: Date())
        let said = days == 1
            ? AppStrings.translate(appLocale, "payments.forDay")
            : AppStrings.translate(appLocale, "payments.forDays", ["days": String(days)])
        return MenuRowNote(text: said, color: BrandColor.overdueAmber)
    }

    private func actions(_ request: PaymentRequest) -> [LineAction] {
        guard let changer else { return [] }
        var all: [LineAction] = []
        // They never got the request, so a reminder of it says nothing. Sending it again is in the conversation.
        if request.can("remind"), request.failed_text == nil {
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

/// The text that carried it never arrived, said the way the conversation says it.
private func notDelivered(_ locale: String) -> MenuRowNote {
    MenuRowNote(
        text: AppStrings.translate(locale, "inbox.rowNotDelivered"),
        symbol: "exclamationmark.circle", color: BrandColor.destructive
    )
}

/// Quotes nobody has answered yet, oldest first: one sent this morning needs nothing (#287).
struct OutstandingQuotesPanel: View {
    let quotes: [Quote]
    /// The quote whose reminder is on its way out.
    let reminding: String?
    let onRemind: @MainActor (Quote) -> Void
    let onOpenConversation: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    private var rows: [Quote] {
        let waiting = quotes.sorted { ($0.sent_at ?? "\u{FFFF}") < ($1.sent_at ?? "\u{FFFF}") }
        return showsAll ? waiting : waiting.firstMenuRows
    }

    var body: some View {
        PanelSection(AppStrings.translate(appLocale, "quotes.outstandingTitle"), figure: String(quotes.count)) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, quote in
                if index > 0 { RowDivider() }
                row(quote)
            }
            if quotes.count > rows.count {
                ShowAllRow(count: quotes.count) { showsAll = true }
            }
        }
    }

    private func row(_ quote: Quote) -> some View {
        let who = menuRowName(quote.contact?.name, quote.contact?.phone_e164)
        return MenuRow(
            title: who ?? quote.description,
            detail: who == nil ? nil : quote.description,
            amount: quote.amountLabel(locale: appLocale),
            note: note(quote),
            isBusy: reminding == quote.id,
            actions: canRemind(quote) ? [reminder(quote)] : [],
            onOpen: { onOpenConversation(quote.conversation_id) }
        )
    }

    private func canRemind(_ quote: Quote) -> Bool {
        quote.failed_text == nil && quote.allowed_actions?.contains("remind") == true
    }

    /// "Send a reminder" texts the customer (D223).
    private func reminder(_ quote: Quote) -> LineAction {
        LineAction(id: "remind", label: AppStrings.translate(appLocale, "quotes.remind")) { onRemind(quote) }
    }

    /// What decides whether to chase, never the deadline.
    private func note(_ quote: Quote) -> MenuRowNote {
        if reminding == quote.id { return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.sending")) }
        if quote.failed_text != nil { return notDelivered(appLocale) }
        if quote.reminded_at != nil, !canRemind(quote) {
            return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.reminded"), symbol: "paperplane")
        }
        if quote.shownStatus() == "viewed" {
            return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.opened"), symbol: "eye")
        }
        return MenuRowNote(text: AppStrings.translate(appLocale, "quotes.statusSent"))
    }
}
