import SwiftUI

/// #287 — what this thread has been quoted, and the way to quote it.
///
/// ## The status it renders
///
/// `Quote.shownStatus`, never the stored column and never the wire's
/// `effective_status` — see `QuotesApi.swift` for why a cached row outlives its
/// own derivation.
///
/// ## The form
///
/// *Smart Defaults*: the expiry is pre-filled at 14 days. It is the one field
/// whose answer a crew member does not care about and cannot leave blank, so
/// asking them to type it is pure friction; the amount and the work are theirs
/// and are deliberately empty, because a default price is a wrong price.
///
/// *Ethical Friction, calibrated*: creating is not sending. A draft costs
/// nothing and is invisible to the customer, so it needs no ceremony. SEND is
/// the customer-visible act that binds a price, so the button carries the amount
/// rather than saying "Send" — you cannot press it without the figure in your
/// eye.
///
/// Mirrors `apps/web/src/components/thread/quote-lines.tsx` and
/// `ThreadQuotes.kt`.

/// Rows worth keeping above the composer: live, or decided in the last week.
private let quoteRecentDecisionSeconds: TimeInterval = 7 * 24 * 60 * 60

private func canUndoAcceptance(_ quote: Quote, now: Date) -> Bool {
    guard quote.allowed_actions?.contains("undo_acceptance") == true,
          let expiry = Quotes.isoDate(quote.expires_at) else { return false }
    return expiry > now
}

func quoteIsWorthShowing(_ quote: Quote, now: Date) -> Bool {
    if canUndoAcceptance(quote, now: now) { return true }
    // A yes stays until the work it promised has a day.
    if quote.task?.booked == false { return true }
    let status = quote.shownStatus(now: now)
    if status != QuoteStatus.withdrawn && !Quotes.isDecided(status) { return true }
    guard let decided = Quotes.isoDate(quote.decided_at) else { return false }
    return now.timeIntervalSince(decided) < quoteRecentDecisionSeconds
}

/// The sent quote the form is writing another version of, and whether the customer can still accept it.
private struct RevisedQuote {
    let id: String
    let open: Bool
}

@MainActor
@Observable
final class ThreadQuotesModel {
    private let quotes: QuotesApi
    private let companyId: String
    private let conversationId: String

    var rows: [Quote] = []
    var sendingId: String?
    var busy = false
    var notice: String?

    init(quotes: QuotesApi, companyId: String, conversationId: String) {
        self.quotes = quotes
        self.companyId = companyId
        self.conversationId = conversationId
    }

    var visible: [Quote] {
        let now = Date()
        return rows.filter { quoteIsWorthShowing($0, now: now) }
    }

    func load() async {
        // A failed read is silence, not an error banner. The strip is absent on
        // almost every thread anyway, and a red row above the composer for a
        // list that is usually empty is a worse trade than showing nothing.
        rows = (try? await quotes.forConversation(
            companyId: companyId,
            conversationId: conversationId
        ))?.data ?? []
    }

    /// The saved draft's id, or nil with the refusal in `notice`.
    func save(
        quoteId: String?, replaces: String?, amountCents: Int, description: String, locale: String?
    ) async -> String? {
        notice = nil
        busy = true
        defer { busy = false }
        let expires = Quotes.defaultExpiry()
        do {
            let saved: Quote
            if let quoteId {
                saved = try await quotes.edit(
                    companyId: companyId, quoteId: quoteId,
                    amountCents: amountCents, description: description, expiresAt: expires
                )
            } else {
                saved = try await quotes.create(
                    companyId: companyId, conversationId: conversationId,
                    amountCents: amountCents, description: description, expiresAt: expires,
                    replaces: replaces
                )
            }
            await load()
            return saved.id
        } catch {
            notice = error.userMessage(locale ?? MessageLocale.en)
            return nil
        }
    }

    func send(_ quoteId: String, locale: String?) async -> Bool {
        await textCustomer(quoteId, locale: locale) {
            _ = try await quotes.send(companyId: companyId, quoteId: quoteId)
        }
    }

    func remind(_ quoteId: String, locale: String?) async -> Bool {
        await textCustomer(quoteId, locale: locale) {
            try await quotes.remind(companyId: companyId, quoteId: quoteId)
        }
    }

    /// Both put a text in the thread, so both end the same way.
    private func textCustomer(
        _ quoteId: String, locale: String?, _ deliver: @MainActor () async throws -> Void
    ) async -> Bool {
        notice = nil
        sendingId = quoteId
        defer { sendingId = nil }
        do {
            try await deliver()
            await load()
            return true
        } catch {
            notice = error.userMessage(locale ?? MessageLocale.en)
            await load()
            return false
        }
    }

    @discardableResult
    func decide(_ quote: Quote, action: String, reason: String? = nil, locale: String?) async -> Bool {
        notice = nil
        sendingId = quote.id
        defer { sendingId = nil }
        do {
            try await quotes.decide(companyId: companyId, quoteId: quote.id, action: action, reason: reason)
            await load()
            return true
        } catch {
            notice = error.userMessage(locale ?? MessageLocale.en)
            return false
        }
    }

    func deleteDraft(_ quote: Quote, locale: String?) async -> Bool {
        notice = nil
        sendingId = quote.id
        defer { sendingId = nil }
        do {
            try await quotes.deleteDraft(companyId: companyId, quoteId: quote.id)
            await load()
            return true
        } catch {
            notice = error.userMessage(locale ?? MessageLocale.en)
            return false
        }
    }
}

struct ThreadQuotesPane: View {
    let api: ApiClient
    let companyId: String
    let conversationId: String
    let quoteChangedTick: Int
    let role: String?
    /// #106: 'text' or 'note' on this conversation's number.
    let viewerLevel: String
    @Binding var draftOpen: Bool
    /// What a new quote is written in.
    let currency: BillingCurrency
    /// Opens the planner with this task's booking up.
    let onBook: @MainActor (String) -> Void
    /// Nil before we know whether the workspace takes cards.
    let onAskForPayment: (@MainActor (Quote) -> Void)?
    /// Whether a card can pay it, or it can only be written down.
    var canCharge = true
    /// A sent quote goes out as an ordinary text the transcript does not know of.
    let onSent: () -> Void
    /// The payments' lines, drawn with these (D239).
    let payments: [MoneyLine]

    @Environment(\.appLocale) private var appLocale

    @State private var model: ThreadQuotesModel?
    @State private var amount = ""
    @State private var work = ""
    @State private var quoteToWithdraw: Quote?
    @State private var quoteToUndo: Quote?
    @State private var quoteToDecline: Quote?
    @State private var declineReason = ""
    @State private var quoteToDelete: Quote?
    @State private var editId: String?
    @State private var revising: RevisedQuote?

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// A notes-only viewer sees none of this. A note goes to the crew; a quote
    /// goes to the customer, and somebody who cannot text this customer has no
    /// business quoting them.
    private var canSee: Bool { viewerLevel == "text" }

    /// #315: a view-only observer READS the thread and changes nothing in it.
    /// They still see what was quoted — that is a fact about the conversation
    /// they are here to read — and are offered no way to add or send one.
    private var canAct: Bool { canSee && role != MemberRole.readOnly }

    /// The form takes the lines' place, so it stays above the keyboard.
    private var showsForm: Bool { canAct && (draftOpen || openedFromRow) }

    private var lines: [MoneyLine] {
        guard canSee, let model else { return payments }
        return payments + model.visible.map { line($0, model) }
    }

    private var openedFromRow: Bool { editId != nil || revising != nil }

    var body: some View {
        VStack(spacing: 0) {
            if showsForm, let model {
                form(model)
                    .padding(.leading, 16)
                    .padding(.trailing, 6)
                    .padding(.bottom, 4)
            } else if !lines.isEmpty {
                MoneyStrip(lines: lines)
            }
            // The API's own words on a refusal, never a paraphrase, and never
            // swallowed: a send that failed silently is a crew member who
            // thinks a customer has a price.
            InlineError(model?.notice)
                .padding(.horizontal, 16)
        }
        .confirmDialog(
            t("quotes.withdrawTitle"),
            item: $quoteToWithdraw,
            message: { _ in t("quotes.withdrawDetail") },
            confirmLabel: t("quotes.withdraw")
        ) { quote in
            Task { await model?.decide(quote, action: "withdraw", locale: appLocale) }
        }
        .confirmDialog(
            t("quotes.undoAcceptance"),
            item: $quoteToUndo,
            message: { _ in t("quotes.undoAcceptanceDetail") },
            confirmLabel: t("quotes.undoAcceptance")
        ) { quote in
            Task { await model?.decide(quote, action: "undo-acceptance", locale: appLocale) }
        }
        .sheet(item: $quoteToDecline) { quote in
            declineSheet(quote)
        }
        .confirmDialog(
            t("quotes.deleteDraft"),
            item: $quoteToDelete,
            message: { _ in t("quotes.deleteDraftDetail") },
            confirmLabel: t("quotes.deleteDraft")
        ) { quote in
            Task {
                let deleted = await model?.deleteDraft(quote, locale: appLocale)
                if deleted == true, editId == quote.id { closeForm() }
            }
        }
        .task(id: "\(companyId)|\(conversationId)") {
            let created = ThreadQuotesModel(
                quotes: QuotesApi(api: api),
                companyId: companyId,
                conversationId: conversationId
            )
            model = created
            await created.load()
        }
        .onChange(of: quoteChangedTick) { _, _ in
            Task { await model?.load() }
        }
    }

    private func line(_ quote: Quote, _ model: ThreadQuotesModel) -> MoneyLine {
        quoteLine(
            quote,
            canAct: canAct,
            canUndo: canUndoAcceptance(quote, now: Date()),
            isSending: model.sendingId == quote.id,
            canCharge: canCharge,
            asksForPayment: onAskForPayment != nil,
            locale: appLocale
        ) { act($0, on: quote, model) }
    }

    private func act(_ step: QuoteStep, on quote: Quote, _ model: ThreadQuotesModel) {
        switch step {
        case .book(let taskId): onBook(taskId)
        case .send: Task { if await model.send(quote.id, locale: appLocale) { onSent() } }
        case .remind: Task { if await model.remind(quote.id, locale: appLocale) { onSent() } }
        case .askForPayment: onAskForPayment?(quote)
        case .revise: revise(quote)
        case .edit: edit(quote)
        case .withdraw: quoteToWithdraw = quote
        case .decline: decline(quote)
        case .undo: quoteToUndo = quote
        case .delete: quoteToDelete = quote
        }
    }

    private func revise(_ quote: Quote) {
        revising = RevisedQuote(
            id: quote.id,
            open: Quotes.isOutstanding(status: quote.status, expiresAt: quote.expires_at)
        )
        fill(from: quote)
    }

    private func edit(_ quote: Quote) {
        editId = quote.id
        fill(from: quote)
    }

    private func decline(_ quote: Quote) {
        model?.notice = nil
        declineReason = ""
        quoteToDecline = quote
    }

    private func fill(from quote: Quote) {
        model?.notice = nil
        amount = typedAmount(quote.amount_cents)
        work = quote.description
    }

    private func declineSheet(_ quote: Quote) -> some View {
        let reason = declineReason.trimmingCharacters(in: .whitespacesAndNewlines)
        let deciding = model?.sendingId == quote.id
        return NavigationStack {
            Form {
                Text(t("quotes.declineCrewDetail"))
                TextField(t("quotes.declineReason"), text: $declineReason, axis: .vertical)
                    .disabled(deciding)
                InlineError(model?.notice)
            }
            .navigationTitle(t("quotes.markDeclined"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(t("common.cancel")) { quoteToDecline = nil }.disabled(deciding)
                }
                SheetMainAction {
                    Button(t("quotes.markDeclined")) {
                        Task {
                            let didDecline = await model?.decide(quote, action: "decline", reason: reason, locale: appLocale)
                            if didDecline == true { quoteToDecline = nil }
                        }
                    }
                    .disabled(deciding || reason.isEmpty || reason.count > 500)
                }
            }
        }
        .interactiveDismissDisabled(deciding)
    }

    @ViewBuilder
    private func form(_ model: ThreadQuotesModel) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                TextField(t("quotes.amountLabel"), text: $amount)
                    .keyboardType(.decimalPad)
                    .textFieldStyle(.roundedBorder)
                    .frame(maxWidth: 120)
                TextField(t("quotes.descriptionLabel"), text: $work)
                    .textFieldStyle(.roundedBorder)
                // A new quote keeps what was typed, in case the press was a slip.
                CloseFormButton { if openedFromRow { closeForm() } else { draftOpen = false } }
                    .disabled(model.busy)
            }
            // The default, said out loud rather than hidden in a field nobody
            // filled in. A price with no expiry binds the business forever.
            Text(
                [
                    t("quotes.expiresInDays", ["days": String(Quotes.expiryDays)]),
                    revising?.open == true ? t("quotes.replaces") : nil,
                ].compactMap { $0 }.joined(separator: " ")
            )
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted500)
            .fixedSize(horizontal: false, vertical: true)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { formButtons(model) }
                VStack(alignment: .leading, spacing: 6) { formButtons(model) }
            }
        }
    }

    @ViewBuilder
    private func formButtons(_ model: ThreadQuotesModel) -> some View {
        Button(sendLabel(model)) { Task { await submit(model, sendNow: true) } }
            .buttonStyle(.filled)
            .controlSize(.small)
            .disabled(model.busy)
        Button(model.busy ? t("quotes.saving") : t("quotes.saveDraft")) {
            Task { await submit(model, sendNow: false) }
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
        .disabled(model.busy)
    }

    private func sendLabel(_ model: ThreadQuotesModel) -> String {
        guard let cents = parsePaymentAmountToCents(amount, locale: appLocale), cents > 0 else {
            return t("quotes.sendQuote")
        }
        let openedId = editId ?? revising?.id
        let money = model.rows.first { $0.id == openedId }?.billingCurrency ?? currency
        return t("quotes.sendFor", ["amount": formatMoneyIn(cents, money, audience: money, locale: appLocale)])
    }

    /// The draft is saved first either way, so a text that fails loses nothing typed.
    private func submit(_ model: ThreadQuotesModel, sendNow: Bool) async {
        guard let cents = parsePaymentAmountToCents(amount, locale: appLocale), cents > 0 else {
            model.notice = t("quotes.needAmount")
            return
        }
        guard !work.trimmingCharacters(in: .whitespaces).isEmpty else {
            model.notice = t("quotes.needDescription")
            return
        }
        guard let savedId = await model.save(
            quoteId: editId,
            replaces: revising?.id,
            amountCents: cents,
            description: work.trimmingCharacters(in: .whitespaces),
            locale: appLocale
        ) else { return }
        closeForm()
        if sendNow, await model.send(savedId, locale: appLocale) { onSent() }
    }

    private func closeForm() {
        editId = nil
        revising = nil
        amount = ""
        work = ""
        draftOpen = false
    }
}

/// Everything a quote's line can ask for.
enum QuoteStep {
    case book(String), send, remind, askForPayment, revise, edit, withdraw, decline, undo, delete
}

/// One quote and what to do next with it, from the day it goes out to the day it is paid (D221).
@MainActor
func quoteLine(
    _ quote: Quote,
    canAct: Bool,
    canUndo: Bool,
    isSending: Bool,
    canCharge: Bool,
    asksForPayment: Bool,
    locale: String?,
    onStep: @escaping @MainActor (QuoteStep) -> Void
) -> MoneyLine {
    func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }
    func allowed(_ action: String) -> Bool {
        canAct && quote.allowed_actions?.contains(action) == true
    }
    func action(_ id: String, _ label: String, _ step: QuoteStep, isDestructive: Bool = false) -> LineAction {
        LineAction(id: id, label: label, isDestructive: isDestructive) { onStep(step) }
    }
    let status = quote.shownStatus()
    let isOpen = status == QuoteStatus.sent || status == QuoteStatus.viewed
    let isAccepted = status == QuoteStatus.accepted
    let isBooked = isAccepted && quote.task?.booked == true
    // A quote keeps the currency it was written in.
    let money = quote.amountLabel(locale: locale)

    var next: [LineAction] = []
    var toBook = false
    if canAct, let task = quote.task, !task.booked {
        toBook = true
        next.append(action("book", t("quotes.bookWork"), .book(task.id)))
    }
    if allowed("send") { next.append(action("send", t("quotes.sendFor", ["amount": money]), .send)) }
    if allowed("remind") { next.append(action("remind", t("quotes.remind"), .remind)) }
    if isAccepted, canAct, asksForPayment {
        next.append(action("ask", t(canCharge ? "quotes.askForPayment" : "payments.recordAction"), .askForPayment))
    }
    // Nobody presses "Change" next: only quoting again is a step of its own.
    if allowed("revise"), !isOpen { next.append(action("revise", t("quotes.quoteAgain"), .revise)) }

    var rest: [LineAction] = []
    if allowed("revise"), isOpen { rest.append(action("revise", t("quotes.change"), .revise)) }
    if allowed("edit") { rest.append(action("edit", t("quotes.editDraft"), .edit)) }
    if allowed("withdraw") { rest.append(action("withdraw", t("quotes.withdraw"), .withdraw)) }
    if allowed("decline") { rest.append(action("decline", t("quotes.markDeclined"), .decline)) }
    if canUndo { rest.append(action("undo", t("quotes.undoAcceptance"), .undo)) }
    if allowed("delete") { rest.append(action("delete", t("quotes.deleteDraft"), .delete, isDestructive: true)) }

    var state = QuoteStatus.keys[status] ?? "quotes.statusDraft"
    if isBooked { state = "quotes.booked" }
    let isReminded = isOpen && quote.reminded_at != nil && !allowed("remind")
    if isReminded { state = "quotes.reminded" }

    return MoneyLine(
        id: quote.id,
        rank: toBook ? 1 : quoteRank(status, isOpen: isOpen),
        symbol: isReminded ? "bell" : (isBooked ? "calendar.badge.checkmark" : quoteSymbol(status)),
        tone: isAccepted ? .good : .plain,
        title: t("quotes.lineFor", ["amount": money]),
        detail: "\(t(state)), \(quote.description)",
        main: next.first.map { first in
            NextStep(label: isSending ? t("quotes.sending") : first.label, actions: [first], isBusy: isSending)
        },
        more: Array(next.dropFirst()) + rest
    )
}

private func quoteRank(_ status: String, isOpen: Bool) -> Int {
    if status == QuoteStatus.draft { return 3 }
    return isOpen ? 4 : 5
}

private func quoteSymbol(_ status: String) -> String {
    switch status {
    case QuoteStatus.draft: return "doc.text"
    case QuoteStatus.sent: return "clock"
    case QuoteStatus.viewed: return "eye"
    case QuoteStatus.accepted: return "checkmark.circle"
    default: return "xmark.circle"
    }
}
