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
/// Mirrors `apps/web/src/components/thread/quote-lines.tsx` and `ThreadQuotes.kt`.

/// Rows worth keeping: live, or decided in the last week.
private let quoteRecentDecisionSeconds: TimeInterval = 7 * 24 * 60 * 60

func canUndoAcceptance(_ quote: Quote) -> Bool {
    quote.allowed_actions?.contains("undo_acceptance") == true
}

func quoteIsWorthShowing(_ quote: Quote, now: Date) -> Bool {
    // Finished, and its money was asked for: the request is the line of this work now.
    if quote.task?.done == true, quote.to_bill_cents == nil, !quote.settled { return false }
    if canUndoAcceptance(quote), let expiry = Quotes.isoDate(quote.expires_at), expiry > now { return true }
    // A yes stays until the work it promised has a day.
    if quote.task?.booked == false { return true }
    // Then until its money was asked for.
    if quote.to_bill_cents != nil { return true }
    let status = quote.shownStatus(now: now)
    if status != QuoteStatus.withdrawn && !Quotes.isDecided(status) { return true }
    guard let decided = Quotes.isoDate(quote.decided_at) else { return false }
    return now.timeIntervalSince(decided) < quoteRecentDecisionSeconds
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
    /// Whether the last quote reminded the customer by itself, for a new one to start from.
    private(set) var lastReminded = false
    /// Couldn't be read, and there is nothing older to show.
    private(set) var failed = false
    private(set) var isRead = false

    init(quotes: QuotesApi, companyId: String, conversationId: String) {
        self.quotes = quotes
        self.companyId = companyId
        self.conversationId = conversationId
    }

    var visible: [Quote] {
        let now = Date()
        return rows.filter { quoteIsWorthShowing($0, now: now) }
    }

    /// A failed read keeps what was read before.
    func load() async {
        do {
            rows = try await quotes.forConversation(companyId: companyId, conversationId: conversationId).data
            isRead = true
            failed = false
        } catch {
            failed = !isRead
        }
    }

    func loadLastChoice() async {
        lastReminded = (try? await quotes.lastReminded(companyId: companyId)) ?? lastReminded
    }

    /// The saved draft's id, or nil with the refusal in `notice`.
    func save(
        quoteId: String?, replaces: String?, amountCents: Int, options: [QuoteOption]?, description: String,
        autoRemind: Bool, locale: String?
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
                    amountCents: amountCents, options: options, description: description, expiresAt: expires,
                    autoRemind: autoRemind
                )
            } else {
                saved = try await quotes.create(
                    companyId: companyId, conversationId: conversationId,
                    amountCents: amountCents, options: options, description: description, expiresAt: expires,
                    autoRemind: autoRemind, replaces: replaces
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

    /// The text that carried it, which never arrived.
    func sendAgain(_ quoteId: String, messageId: String, locale: String?) async -> Bool {
        await textCustomer(quoteId, locale: locale) {
            _ = try await MessagingRepository(api: quotes.api).retry(companyId: companyId, messageId: messageId)
        }
    }

    /// Each puts a text in the thread, so they end the same way.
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
    func decide(
        _ quote: Quote, action: String, reason: String? = nil, option: Int? = nil, locale: String?
    ) async -> Bool {
        notice = nil
        sendingId = quote.id
        defer { sendingId = nil }
        do {
            try await quotes.decide(
                companyId: companyId, quoteId: quote.id, action: action, reason: reason, option: option
            )
            await load()
            return true
        } catch {
            notice = error.userMessage(locale ?? MessageLocale.en)
            return false
        }
    }

    func setReminders(_ quote: Quote, on: Bool, locale: String?) async -> Bool {
        notice = nil
        do {
            try await quotes.setReminders(companyId: companyId, quoteId: quote.id, on: on)
            await load()
            return true
        } catch {
            notice = error.userMessage(locale ?? MessageLocale.en)
            return false
        }
    }

    /// Asked for just now, so that much of it is no longer waiting for anybody.
    func takeOff(_ cents: Int, from quoteId: String) {
        guard let at = rows.firstIndex(where: { $0.id == quoteId }), let left = rows[at].to_bill_cents else { return }
        rows[at].to_bill_cents = left > cents ? left - cents : nil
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

/// The quote being written. It outlives the list it is drawn in, so a slip loses nothing typed.
@MainActor
@Observable
final class QuoteForm {
    /// A new one was asked for.
    var isNew = false
    var prices = [TypedPrice()]
    var work = ""
    /// Nil until somebody presses it.
    var remindChoice: Bool?
    /// The draft it changes.
    private(set) var editId: String?
    /// The sent quote it writes another version of, and whether the customer can still accept that one.
    private(set) var revising: (id: String, isOpen: Bool)?

    /// The quote it stands in for, so there is one amount and one way to send it.
    var quoteId: String? { editId ?? revising?.id }
    var isOpenedFromRow: Bool { quoteId != nil }
    var isOpen: Bool { isNew || isOpenedFromRow }
    /// Changes when the form opens, and when it turns to another quote.
    var openedFor: String? { quoteId ?? (isNew ? "new" : nil) }

    func edit(_ quote: Quote) {
        editId = quote.id
        fill(from: quote)
    }

    func revise(_ quote: Quote) {
        revising = (quote.id, Quotes.isOutstanding(status: quote.status, expiresAt: quote.expires_at))
        fill(from: quote)
    }

    /// A new quote keeps what was typed, in case the press was a slip.
    func dismiss() {
        if isOpenedFromRow { close() } else { isNew = false }
    }

    func close() {
        editId = nil
        revising = nil
        prices = [TypedPrice()]
        work = ""
        remindChoice = nil
        isNew = false
    }

    private func fill(from quote: Quote) {
        prices = typedPrices(of: quote)
        work = quote.description
        remindChoice = quote.auto_remind
    }
}

/// Keeps `ThreadMoneyState.quotes` read, and asks what a line has to ask first.
@MainActor
struct ThreadQuotesHost: ViewModifier {
    let api: ApiClient
    let companyId: String
    let conversationId: String
    let quoteChangedTick: Int
    /// Why a press on a line did nothing. The form and the sheets say it themselves.
    let onNotice: @MainActor (String) -> Void
    @Bindable var money: ThreadMoneyState

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    func body(content: Content) -> some View {
        content
            .confirmDialog(
                t("quotes.withdrawTitle"),
                item: $money.quoteToWithdraw,
                message: { _ in t("quotes.withdrawDetail") },
                confirmLabel: t("quotes.withdraw")
            ) { quote in
                Task { await money.quotes?.decide(quote, action: "withdraw", locale: appLocale) }
            }
            .confirmDialog(
                t("quotes.undoAcceptance"),
                item: $money.quoteToUndo,
                message: { _ in t("quotes.undoAcceptanceDetail") },
                confirmLabel: t("quotes.undoAcceptance")
            ) { quote in
                Task { await money.quotes?.decide(quote, action: "undo-acceptance", locale: appLocale) }
            }
            .sheet(item: $money.quoteToAccept) { quote in
                AcceptedPriceSheet(
                    quote: quote,
                    isSaving: money.quotes?.sendingId == quote.id,
                    error: money.quotes?.notice
                ) { option in
                    Task {
                        if await money.recordYes(quote, option: option, locale: appLocale) { money.quoteToAccept = nil }
                    }
                } onDismiss: {
                    money.quoteToAccept = nil
                }
            }
            .sheet(item: $money.quoteToDecline) { quote in
                DeclineQuoteSheet(quote: quote, model: money.quotes) { money.quoteToDecline = nil }
            }
            .confirmDialog(
                t("quotes.deleteDraft"),
                item: $money.quoteToDelete,
                message: { _ in t("quotes.deleteDraftDetail") },
                confirmLabel: t("quotes.deleteDraft")
            ) { quote in
                Task {
                    let deleted = await money.quotes?.deleteDraft(quote, locale: appLocale)
                    if deleted == true, money.form.editId == quote.id { money.form.close() }
                }
            }
            .task(id: "\(companyId)|\(conversationId)|\(money.canSee)") {
                guard money.canSee else {
                    money.quotes = nil
                    return
                }
                let created = ThreadQuotesModel(
                    quotes: QuotesApi(api: api),
                    companyId: companyId,
                    conversationId: conversationId
                )
                money.quotes = created
                await created.load()
            }
            .onChange(of: quoteChangedTick) { _, _ in
                Task { await money.quotes?.load() }
            }
            .onChange(of: money.quotes?.notice) { _, notice in
                let isAsking = money.quoteToDecline != nil || money.quoteToAccept != nil
                if let notice, !money.form.isOpen, !isAsking { onNotice(notice) }
            }
    }
}

/// "They said yes" to a quote with several prices: which one (D282).
struct AcceptedPriceSheet: View {
    let quote: Quote
    var isSaving = false
    var error: String?
    let onAccept: @MainActor (_ option: Int) -> Void
    let onDismiss: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var chosen: Int?

    private var choices: [ChoiceOption<Int>] {
        (quote.options ?? []).enumerated().map { index, option in
            ChoiceOption(
                index, title: option.name,
                trailing: quotePrice(option.amount_cents, quote.billingCurrency, locale: appLocale)
            )
        }
    }

    var body: some View {
        ConfirmSheet(
            title: AppStrings.translate(appLocale, "quotes.whichPrice"),
            message: [menuRowName(quote.contact?.name, quote.contact?.phone_e164), quote.description]
                .compactMap { $0 }.joined(separator: ", "),
            confirmLabel: AppStrings.translate(appLocale, "quotes.markAccepted"),
            pending: isSaving,
            error: error,
            confirmEnabled: chosen != nil,
            onConfirm: { if let chosen { onAccept(chosen) } },
            onDismiss: onDismiss
        ) {
            ChoiceCards(options: choices, selected: chosen, enabled: !isSaving) { chosen = $0 }
                .padding(.top, 8)
        }
    }
}

/// "They said no": why, so the next quote can be better.
private struct DeclineQuoteSheet: View {
    let quote: Quote
    let model: ThreadQuotesModel?
    let onDismiss: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var typed = ""

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        let reason = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        let deciding = model?.sendingId == quote.id
        NavigationStack {
            Form {
                Text(t("quotes.declineCrewDetail"))
                TextField(t("quotes.declineReason"), text: $typed, axis: .vertical)
                    .disabled(deciding)
                InlineError(model?.notice)
            }
            .navigationTitle(t("quotes.markDeclined"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(t("common.cancel"), action: onDismiss).disabled(deciding)
                }
                SheetMainAction {
                    Button(t("quotes.markDeclined")) {
                        Task {
                            let declined = await model?.decide(
                                quote, action: "decline", reason: reason, locale: appLocale
                            )
                            if declined == true { onDismiss() }
                        }
                    }
                    .disabled(deciding || reason.isEmpty || reason.count > 500)
                }
            }
        }
        .interactiveDismissDisabled(deciding || !typed.isBlank)
    }
}

struct QuoteFormView: View {
    let model: ThreadQuotesModel
    @Bindable var form: QuoteForm
    /// What a new quote is written in.
    let currency: BillingCurrency
    /// A sent quote goes out as an ordinary text the transcript does not know of.
    let onSent: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @FocusState private var isOnWork: Bool

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            InlineError(model.notice)
            TextField(t("quotes.descriptionLabel"), text: $form.work, axis: .vertical)
                .focused($isOnWork)
                .textFieldStyle(.roundedBorder)
                .padding(.trailing, 10)
            QuotePrices(prices: $form.prices)
                .textFieldStyle(.roundedBorder)
                .padding(.trailing, form.prices.count > 1 ? 0 : 10)
                .disabled(model.busy)
            // The default, said out loud rather than hidden in a field nobody
            // filled in. A price with no expiry binds the business forever.
            Text(
                [
                    expiryNote(form.prices, locale: appLocale),
                    form.revising?.isOpen == true ? t("quotes.replaces") : nil,
                ].compactMap { $0 }.joined(separator: " ")
            )
            .font(.golos(13))
            .foregroundStyle(BrandColor.muted500)
            .fixedSize(horizontal: false, vertical: true)
            RemindChoice(isOn: Binding(get: { autoRemind }, set: { form.remindChoice = $0 }))
                .font(.golos(14))
                .padding(.trailing, 10)
                .disabled(model.busy)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { buttons }
                VStack(alignment: .leading, spacing: 6) { buttons }
            }
        }
        .padding(.leading, 16)
        .padding(.trailing, 6)
        .padding(.bottom, 8)
        .task { await model.loadLastChoice() }
        .task(id: form.openedFor) { isOnWork = true }
    }

    private var autoRemind: Bool { form.remindChoice ?? model.lastReminded }

    @ViewBuilder
    private var buttons: some View {
        Button(sendLabel) { Task { await submit(sendNow: true) } }
            .buttonStyle(.filled)
            .controlSize(.small)
            .disabled(model.busy)
        Button(model.busy ? t("quotes.saving") : t("quotes.saveDraft")) {
            Task { await submit(sendNow: false) }
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
        .disabled(model.busy)
    }

    private var sendLabel: String {
        let money = model.rows.first { $0.id == form.quoteId }?.billingCurrency ?? currency
        guard let price = readPrices(form.prices, locale: appLocale).label(money, locale: appLocale) else {
            return t("quotes.sendQuote")
        }
        return t("quotes.sendFor", ["amount": price])
    }

    /// The draft is saved first either way, so a text that fails loses nothing typed.
    private func submit(sendNow: Bool) async {
        let read = readPrices(form.prices, locale: appLocale)
        guard let cents = read.amountCents, read.missing == nil else {
            model.notice = t(read.missing ?? "quotes.needAmount")
            return
        }
        let work = form.work.trimmingCharacters(in: .whitespaces)
        guard !work.isEmpty else {
            model.notice = t("quotes.needDescription")
            return
        }
        guard let savedId = await model.save(
            quoteId: form.editId,
            replaces: form.revising?.id,
            amountCents: cents,
            options: read.options,
            description: work,
            autoRemind: autoRemind,
            locale: appLocale
        ) else { return }
        form.close()
        if sendNow, await model.send(savedId, locale: appLocale) { onSent() }
    }
}

/// Everything a quote's line can ask for.
enum QuoteStep {
    case book(String), send, sendAgain(messageId: String), remind, stopReminders, askForPayment, paid(by: String), settle, unsettle, revise, edit, saidYes, withdraw, decline, undo, delete
}

/// "Done, $450 to bill": work they agreed a price for, which nobody asked for yet (D338).
func toBillTitle(_ quote: Quote, _ cents: Int, locale: String?) -> String {
    let money = quote.billingCurrency
    // An amount stays in one piece where the line has to wrap.
    let amount = formatMoneyIn(cents, money, audience: money, locale: locale).replacingOccurrences(of: " ", with: "\u{00A0}")
    return AppStrings.translate(locale, "thread.leadToBill", ["amount": amount])
}

/// One quote and what to do next with it, from the day it goes out to the day it is paid (D223).
@MainActor
func quoteLine(
    _ quote: Quote,
    canAct: Bool,
    /// The customer was offered times for it, so the task says where it stands.
    isOffered: Bool = false,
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
    let toBill = quote.to_bill_cents
    let isBooked = isAccepted && quote.task?.booked == true && quote.task?.done != true
    let isSettled = isAccepted && quote.settled && toBill == nil
    let failed = quote.failed_text
    // A quote keeps the currency it was written in.
    let money = quote.amountLabel(locale: locale)

    let nextReminder = quote.nextReminder()
    let remind = allowed("remind") && failed == nil ? action("remind", t("quotes.remind"), .remind) : nil

    var next: [LineAction] = []
    var toBook: String?
    if canAct, !isOffered, let task = quote.task, !task.booked {
        toBook = task.id
        next.append(action("book", t("quotes.bookWork"), .book(task.id)))
    }
    if canAct, let failed, failed.send_again {
        next.append(action("again", t("thread.sendAgain"), .sendAgain(messageId: failed.message_id)))
    }
    // A text that never arrived is sent again, or can't be. Nothing else about it can go out.
    if allowed("send"), failed == nil {
        // Several prices are too long to say again beside the title.
        next.append(action("send", quote.options == nil ? t("quotes.sendFor", ["amount": money]) : t("quotes.sendQuote"), .send))
    }
    if let remind, nextReminder == nil { next.append(remind) }
    if isAccepted, canAct, asksForPayment {
        next.append(action("ask", t(canCharge ? "quotes.askForPayment" : "payments.recordAction"), .askForPayment))
    }
    // Nobody presses "Change" next: only quoting again is a step of its own.
    if allowed("revise"), !isOpen { next.append(action("revise", t("quotes.quoteAgain"), .revise)) }

    var rest: [LineAction] = []
    if toBill != nil, canAct {
        rest += paidWays(locale) { onStep(.paid(by: $0)) }
        rest.append(action("settle", t("quotes.settle"), .settle))
    }
    // It reminds them by itself, so doing it now is no longer the next step.
    if let remind, nextReminder != nil { rest.append(remind) }
    if allowed("revise"), isOpen { rest.append(action("revise", t("quotes.change"), .revise)) }
    if allowed("edit") { rest.append(action("edit", t("quotes.change"), .edit)) }
    if allowed("accept") { rest.append(action("accept", t("quotes.markAccepted"), .saidYes)) }
    if allowed("decline") { rest.append(action("decline", t("quotes.markDeclined"), .decline)) }
    // Away from "Send a reminder", which a slip would text the customer with.
    if canAct, nextReminder != nil { rest.append(action("stop", t("quotes.stopReminders"), .stopReminders)) }
    if allowed("withdraw") { rest.append(action("withdraw", t("quotes.withdraw"), .withdraw)) }
    if canUndo { rest.append(action("undo", t("quotes.undoAcceptance"), .undo)) }
    if allowed("delete") { rest.append(action("delete", t("quotes.deleteDraft"), .delete, isDestructive: true)) }
    if isSettled {
        // Nothing is left to do about it, so the way back stands alone: "Undo their yes" beside it is another thing.
        next = []
        rest = canAct ? [action("unsettle", t("quotes.unsettle"), .unsettle)] : []
    }

    let isReminded = isOpen && failed == nil && quote.reminded_at != nil && !allowed("remind")
        && nextReminder == nil
    var state = isOpen && failed == nil ? QuoteStatus.keys[status] : nil
    if isBooked { state = "quotes.booked" }
    if isReminded { state = "quotes.reminded" }

    let reminderDay = nextReminder.map { TimestampFormat.shortWeekday($0, locale: locale) }

    let stands = [state.map { t($0) }, reminderDay.map { t("quotes.reminderOn", ["day": $0]) }].compactMap { $0 }

    var rank = quoteRank(status, isOpen: isOpen)
    if toBook != nil { rank = 1 } else if toBill != nil { rank = 2 }
    var symbol = isReminded ? "paperplane" : (isBooked ? "calendar.badge.checkmark" : quoteSymbol(status))
    if toBill != nil { symbol = "banknote" } else if isSettled { symbol = "minus.circle" }
    var tone: MoneyLine.Tone = isAccepted && !isSettled ? .good : .plain
    if failed != nil {
        rank = 0
        symbol = "exclamationmark.circle"
        tone = .failed
    }

    var titleKey = isSettled ? "quotes.settledAt" : quoteTitle(status)
    // A no is to all of them.
    if status == QuoteStatus.declined, quote.options != nil { titleKey = "quotes.leadSaidNoToPrices" }
    if let failed { titleKey = failed.quoteTitle }
    var title = t(titleKey, ["amount": money])
    if let toBill, failed == nil { title = toBillTitle(quote, toBill, locale: locale) }

    return MoneyLine(
        id: quote.id,
        rank: rank,
        symbol: symbol,
        tone: tone,
        title: title,
        state: stands.isEmpty ? nil : stands.joined(separator: ", "),
        detail: quote.description,
        prices: (quote.pricesOnOffer ?? []).map { option in
            "\(option.name), \(quotePrice(option.amount_cents, quote.billingCurrency, locale: locale))"
        },
        main: next.first.map { first in
            NextStep(label: isSending ? t("quotes.sending") : first.label, actions: [first], isBusy: isSending)
        },
        more: Array(next.dropFirst()) + rest,
        toBook: toBook
    )
}

private func quoteRank(_ status: String, isOpen: Bool) -> Int {
    if status == QuoteStatus.draft { return 4 }
    return isOpen ? 5 : 6
}

/// How it ended is said here. While they still have to answer, the line under it says where it stands.
private func quoteTitle(_ status: String) -> String {
    switch status {
    case QuoteStatus.draft: return "thread.leadNotSent"
    case QuoteStatus.accepted: return "thread.leadSaidYes"
    case QuoteStatus.declined: return "thread.leadSaidNo"
    case QuoteStatus.withdrawn: return "thread.leadWithdrawn"
    case QuoteStatus.expired: return "thread.leadExpired"
    default: return "quotes.lineFor"
    }
}

private func quoteSymbol(_ status: String) -> String {
    switch status {
    case QuoteStatus.draft: return "doc.text"
    case QuoteStatus.sent: return "clock"
    case QuoteStatus.viewed: return "eye"
    case QuoteStatus.accepted: return "checkmark.circle"
    case QuoteStatus.withdrawn: return "nosign"
    case QuoteStatus.expired: return "clock.badge.xmark"
    default: return "xmark.circle"
    }
}
