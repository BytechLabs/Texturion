import SwiftUI

/// #287 — what this thread has been quoted, and the way to quote it.
///
/// ## Why a strip beside the composer rather than a bubble
///
/// The same reasoning #224's payment strip settled, and it applies harder here.
/// The message carrying the quote link is already in the transcript exactly as
/// the customer received it. What is NOT in the transcript is the STATE — sent,
/// opened, accepted, lapsed — and three of those four change with nobody in the
/// workspace doing anything. A bubble would have to mutate after the fact, which
/// is the one thing a transcript must never do.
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
/// Mirrors `apps/web/src/components/thread/quote-strip.tsx` and
/// `ThreadQuotes.kt`.

/// Rows worth keeping above the composer: live, or decided in the last week.
private let quoteRecentDecisionSeconds: TimeInterval = 7 * 24 * 60 * 60

/// The expiry a crew member does not have to think about.
private let quoteDefaultExpiryDays = 14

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
        let expires = ISO8601DateFormatter().string(
            from: Date().addingTimeInterval(
                TimeInterval(quoteDefaultExpiryDays * 24 * 60 * 60)
            )
        )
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

    /// The form a row opened takes the rows' place, so it stays above the keyboard.
    private var openedFromRow: Bool { editId != nil || revising != nil }

    var body: some View {
        VStack(spacing: 0) {
            if canSee, let model, !model.visible.isEmpty || (canAct && (draftOpen || openedFromRow)) {
                VStack(alignment: .leading, spacing: 8) {
                    if !openedFromRow {
                        ForEach(model.visible) { quote in row(quote, model) }
                    }
                    if canAct && (draftOpen || openedFromRow) { form(model) }
                    // The API's own words on a refusal, never a paraphrase, and
                    // never swallowed: a create or send that failed silently is
                    // a crew member who thinks a customer has a price.
                    InlineError(model.notice)
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 4)
            }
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

    private func row(_ quote: Quote, _ model: ThreadQuotesModel) -> some View {
        QuoteStripRow(
            quote: quote,
            canAct: canAct,
            canUndo: canUndoAcceptance(quote, now: Date()),
            sending: model.sendingId == quote.id,
            onSend: { Task { if await model.send(quote.id, locale: appLocale) { onSent() } } },
            onRemind: { Task { if await model.remind(quote.id, locale: appLocale) { onSent() } } },
            onRevise: { revise(quote) },
            onBook: onBook,
            onAskForPayment: askForPayment(quote),
            canCharge: canCharge,
            onWithdraw: { quoteToWithdraw = quote },
            onUndo: { quoteToUndo = quote },
            onDecline: { decline(quote) },
            onEdit: { edit(quote) },
            onDelete: { quoteToDelete = quote }
        )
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

    private func askForPayment(_ quote: Quote) -> (@MainActor () -> Void)? {
        guard let onAskForPayment else { return nil }
        return { onAskForPayment(quote) }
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
            }
            // The default, said out loud rather than hidden in a field nobody
            // filled in. A price with no expiry binds the business forever.
            Text(
                [
                    t("quotes.expiresInDays", ["days": String(quoteDefaultExpiryDays)]),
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
        Button(t("common.cancel")) {
            // A new quote keeps what was typed, in case the press was a slip.
            if openedFromRow { closeForm() } else { draftOpen = false }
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

private struct QuoteStripRow: View {
    let quote: Quote
    let canAct: Bool
    let canUndo: Bool
    let sending: Bool
    let onSend: @MainActor () -> Void
    let onRemind: @MainActor () -> Void
    let onRevise: @MainActor () -> Void
    let onBook: @MainActor (String) -> Void
    let onAskForPayment: (@MainActor () -> Void)?
    let canCharge: Bool
    let onWithdraw: @MainActor () -> Void
    let onUndo: @MainActor () -> Void
    let onDecline: @MainActor () -> Void
    let onEdit: @MainActor () -> Void
    let onDelete: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func allowed(_ action: String) -> Bool {
        canAct && quote.allowed_actions?.contains(action) == true
    }

    private var status: String { quote.shownStatus() }
    /// Still waiting on the customer.
    private var open: Bool { status == QuoteStatus.sent || status == QuoteStatus.viewed }
    private var hasMenu: Bool { allowed("withdraw") || allowed("decline") || canUndo }

    // The row carries its own currency, the way a payment request does: a
    // quote is denominated when it is written, and a workspace that later
    // changes billing currency must not restate old prices.
    private var money: String { quote.amountLabel(locale: appLocale) }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Image(systemName: "doc.text")
                    .foregroundStyle(BrandColor.muted500)
                Text(money)
                    .font(.golos(13, weight: .medium))
                Text(quote.description)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text(t(QuoteStatus.keys[status] ?? "quotes.statusDraft"))
                    .font(.golos(13))
                    .foregroundStyle(statusTint(status))
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { actions }
                VStack(alignment: .leading, spacing: 4) { actions }
            }
        }
    }

    @ViewBuilder
    private var actions: some View {
        nextSteps
        if allowed("edit") {
            Button(action: onEdit) { Image(systemName: "pencil") }
                .accessibilityLabel(t("quotes.editDraft"))
                .disabled(sending)
        }
        if allowed("delete") {
            Button(action: onDelete) { Image(systemName: "trash") }
                .accessibilityLabel(t("quotes.deleteDraft"))
                .disabled(sending)
        }
        if hasMenu {
            Menu {
                if allowed("withdraw") { Button(t("quotes.withdraw"), action: onWithdraw) }
                if allowed("decline") { Button(t("quotes.markDeclined"), action: onDecline) }
                if canUndo { Button(t("quotes.undoAcceptance"), action: onUndo) }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .frame(width: 38, height: 38)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(t("quotes.moreActions"))
            .disabled(sending)
        }
    }

    @ViewBuilder
    private var nextSteps: some View {
        if canAct, let task = quote.task, !task.booked {
            step(t("quotes.bookWork")) { onBook(task.id) }
        }
        if canAct, status == QuoteStatus.accepted, let onAskForPayment {
            step(t(canCharge ? "quotes.askForPayment" : "payments.recordAction"), onAskForPayment)
        }
        if status == QuoteStatus.draft, canAct, quote.allowed_actions.allows("send") {
            // The amount rides on the button: this is the act the customer
            // sees, and it binds a price.
            step(sending ? t("quotes.sending") : t("quotes.sendFor", ["amount": money]), onSend)
        }
        if allowed("remind") {
            step(t(sending ? "quotes.sending" : "quotes.remind"), onRemind)
        } else if open, quote.reminded_at != nil {
            Text(t("quotes.reminded"))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted500)
        }
        if allowed("revise") {
            step(t(open ? "quotes.change" : "quotes.quoteAgain"), onRevise)
        }
    }

    private func step(_ label: String, _ action: @escaping @MainActor () -> Void) -> some View {
        Button(label, action: action)
            .buttonStyle(.secondary)
            .controlSize(.small)
            .disabled(sending)
    }

    private func statusTint(_ status: String) -> Color {
        switch status {
        case QuoteStatus.accepted: return BrandColor.olive
        case QuoteStatus.expired, QuoteStatus.declined, QuoteStatus.withdrawn: return BrandColor.muted500
        default: return BrandColor.ink
        }
    }
}
