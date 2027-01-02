import SwiftUI

/**
 #224 — what this thread is owed, what it was paid, and how to ask for more.

 ## Money by hand too (D259)

 Most small jobs are paid in cash, by cheque or by transfer, so the same form
 writes that down. A business that can't take cards gets only that half, and
 nothing that texts the customer.

 It keeps `ThreadMoneyState.payments` read, and opens the form over whatever is on
 screen. The lines are drawn behind the line under the name (D245).
 */
@MainActor
struct ThreadPaymentsHost: ViewModifier {
    let api: ApiClient
    let contacts: ContactMutations
    let companyId: String
    let conversationId: String
    /// This viewer's role in THIS workspace, for the capability gates below.
    let role: String?
    let money: ThreadMoneyState
    /// The customer's effective language, resolved from contact then workspace.
    let messageLocale: String
    /// The name the preview puts first in the SMS. Nil while the company view
    /// is still loading — the composer stands in a neutral word rather than
    /// showing a text that starts with a colon.
    let businessName: String?
    /// Where the workspace is, for its currency when it has no Stripe account.
    let country: String?
    /// #607: `ThreadController.paymentChangedTick`, which moves when the
    /// database says a payment on this thread was paid, refunded or disputed.
    let paymentChangedTick: Int
    /// The ask sends a text the transcript above does not know about yet.
    let onSent: @MainActor () -> Void

    func body(content: Content) -> some View {
        content
            .task(id: "\(companyId)|\(conversationId)|\(money.canSee)|\(role ?? "")") {
                guard money.canSee else {
                    money.payments = nil
                    return
                }
                let created = ThreadPaymentsModel(
                    payments: PaymentsApi(api: api),
                    companyId: companyId,
                    conversationId: conversationId,
                    role: role
                )
                money.payments = created
                money.changer = PaymentChanger(
                    payments: PaymentsApi(api: api), companyId: companyId,
                    canText: MemberRole.has(role, Capability.conversationsSend),
                    onChanged: {
                        await created.reloadRequests()
                        // Money for finished work changes what its quote still asks for (D338).
                        await money.quotes?.load()
                        onSent()
                    }
                )
                await created.load()
            }
            // #215: a frame missed while this thread was backgrounded self-heals on return.
            .resyncOnForeground {
                Task { await money.payments?.reloadRequests() }
            }
            // One refetch of the list, never a patch from the broadcast's payload: the API
            // stays the only authority on what a row says, and the rows change in place.
            .onChange(of: paymentChangedTick) { _, tick in
                // Zero is another thread's controller starting, not an event.
                guard tick > 0 else { return }
                Task { await money.payments?.reloadRequests() }
            }
            .sheet(isPresented: isExporting) {
                ExportHistorySheet(
                    mutations: contacts, companyId: companyId, contactId: money.exportingFor ?? "",
                    isOwner: role == MemberRole.owner, onDismiss: { money.exportingFor = nil }
                )
            }
            .sheet(isPresented: Bindable(money).isAsking, onDismiss: { money.agreed = nil }) {
                if let model = money.payments, let account = model.account {
                    form(model, account)
                }
            }
    }

    private var isExporting: Binding<Bool> {
        Binding(get: { money.exportingFor != nil }, set: { if !$0 { money.exportingFor = nil } })
    }

    private func form(_ model: ThreadPaymentsModel, _ account: PayoutAccount) -> some View {
        // Hoisted into locals with an explicit type rather than written inline. A
        // `@MainActor` function type is implicitly `@Sendable` and an `async` closure
        // literal needs its contextual type to pick that up.
        let agreed = money.agreed
        // Only on a real send. A refusal added no message.
        let asked: @MainActor (Int) -> Void = { cents in
            // At once, or its line would ask for the same money until it is read again.
            if let quoteId = agreed?.quoteId { money.quotes?.takeOff(cents, from: quoteId) }
            onSent()
        }
        let send: @MainActor (Int, String, String) async -> String? = { cents, description, key in
            let refusal = await model.create(
                amountCents: cents, description: description, idempotencyKey: key,
                quoteId: agreed?.quoteId, taskId: agreed?.taskId(describedAs: description)
            )
            if refusal == nil { asked(cents) }
            return refusal
        }
        let record: @MainActor (Int, String, String, String?) async -> String? = { cents, description, id, paidBy in
            let refusal = await model.record(
                amountCents: cents, description: description, id: id, paidBy: paidBy,
                quoteId: agreed?.quoteId, taskId: agreed?.taskId(describedAs: description)
            )
            if refusal == nil { asked(cents) }
            return refusal
        }
        return AskForPaymentSheet(
            canCharge: model.canCharge,
            businessName: businessName,
            currency: moneyCurrency(account: account, country: country),
            messageLocale: messageLocale,
            agreed: agreed,
            onSend: send,
            onRecord: record,
            onDismiss: { money.isAsking = false }
        )
    }
}

/// What the form starts with, and the work it is for. Still editable, because a deposit is
/// often part of a quote.
struct PaymentPrefill: Hashable, Sendable {
    /// They said yes to this price, and what is asked for counts towards it (D338).
    var quoteId: String?
    /// Finished work that nobody quoted (D345).
    var taskId: String?
    /// Nobody chose the work, it is what was finished last.
    var isGuess = false
    /// Nil when only the work is known.
    var amountCents: Int?
    let description: String

    /// The work in the words of the form, which takes no more than these.
    var suggested: String {
        String(description.trimmingCharacters(in: .whitespacesAndNewlines).prefix(paymentDescriptionMax))
    }

    /// Other words than the guess make it a payment for something else.
    func taskId(describedAs description: String) -> String? {
        isGuess && description != suggested ? nil : taskId
    }
}

/// Money as somebody would type it: "450", or "450.50".
func typedAmount(_ cents: Int) -> String {
    cents % 100 == 0
        ? String(cents / 100)
        : "\(cents / 100)." + (cents % 100 < 10 ? "0" : "") + String(cents % 100)
}

// MARK: - State

/// One thread's payment state.
///
/// An observable object rather than `@State` on the view, because the line under the
/// name, the list behind it and the ask all read it, and a send has to move them all.
@MainActor
@Observable
final class ThreadPaymentsModel {
    private let payments: PaymentsApi
    private let companyId: String
    private let conversationId: String
    private let role: String?

    private(set) var account: PayoutAccount?
    private(set) var requests: [PaymentRequest] = []
    /// What a new payment is most likely for (D345).
    private(set) var workDone: WorkDone?
    /// Couldn't be read, and there is nothing older to show.
    private(set) var failed = false
    private var isRead = false

    init(
        payments: PaymentsApi,
        companyId: String,
        conversationId: String,
        role: String?
    ) {
        self.payments = payments
        self.companyId = companyId
        self.conversationId = conversationId
        self.role = role
    }

    /// Live, or settled in the last week. Newest first, which is the order the
    /// list route already returns.
    var visibleRequests: [PaymentRequest] {
        requests.filter { request in
            // Money still owed stays, however long ago its link ran out.
            request.can("mark_paid") || request.isUndecided || paymentRequestWorthShowing(
                state: request.resolvedState,
                createdAt: request.created_at,
                paidAt: request.lastChange
            )
        }
    }

    /// Can this workspace actually take a card right now?
    ///
    /// `charges_enabled` via the readiness, which is the field the server's own
    /// `assertCanCharge` keys on. Nil account — never read, or the read failed —
    /// is FALSE: offering the control and having the send be refused is worse
    /// than not offering it.
    var canCharge: Bool { account?.resolvedReadiness == .ready }

    func load() async {
        async let account: Void = reloadAccount()
        async let requests: Void = reloadRequests()
        _ = await (account, requests)
    }

    /// Not before the work finished last is known, or the form for a new payment would open without it.
    var canStart: Bool { account != nil && (isRead || failed) }

    /// The connected account, from the shared cache.
    ///
    /// Skipped entirely for a reader without `billing.manage`. The route is
    /// gated on that capability, so asking on a plain member's behalf is a
    /// guaranteed 403 on every thread they open — a wasted round trip, and a
    /// diagnostics log full of a refusal nobody can act on.
    ///
    /// THE CONSEQUENCE IS A REAL GAP AND IT IS NOT OURS TO CLOSE HERE: the tech
    /// in the driveway holds `conversations.send`, which is all the SEND route
    /// asks for, and yet cannot learn that payments are ready — so they never
    /// see the ask. Web has the same hole by the same route. The fix is on the
    /// API's readiness gate; a client that drew the control on a hunch would
    /// walk a tech into a refusal.
    private func reloadAccount() async {
        guard canReadPayoutAccount(role: role) else { return }
        account = try? await PayoutAccountCache.shared.account(
            companyId: companyId,
            using: payments
        )
    }

    /// The thread's requests. A failed read keeps what was read before.
    func reloadRequests() async {
        do {
            let page = try await payments.requests(companyId: companyId, conversationId: conversationId)
            requests = page.payment_requests
            workDone = page.work_done
            isRead = true
            failed = false
        } catch {
            failed = !isRead
        }
    }

    /// Ask for the money. Returns the server's refusal, or nil on success.
    ///
    /// THE SERVER'S WORDS ARE RETURNED VERBATIM. A refusal here is usually a
    /// RULE — the customer opted out, the plan lapsed, Stripe is still verifying
    /// — and "couldn't send" would read as the button being broken rather than
    /// the rule working.
    func create(
        amountCents: Int,
        description: String,
        idempotencyKey: String,
        quoteId: String?,
        taskId: String? = nil
    ) async -> String? {
        do {
            let created = try await payments.createRequest(
                companyId: companyId,
                conversationId: conversationId,
                amountCents: amountCents,
                description: description,
                idempotencyKey: idempotencyKey,
                quoteId: quoteId,
                taskId: taskId
            )
            // Prepended rather than refetched: the row is already the server's
            // answer, and the strip must show it the instant the sheet closes.
            // A refetch still happens, because the SEND also added a message to
            // the thread and this is the cheapest moment to reconcile.
            requests.insert(created, at: 0)
            await reloadRequests()
            return nil
        } catch {
            return error.userMessage
        }
    }

    /// Written down, not texted. Returns the server's refusal, or nil on success.
    func record(
        amountCents: Int, description: String, id: String, paidBy: String?, quoteId: String?, taskId: String? = nil
    ) async -> String? {
        do {
            try await payments.record(
                companyId: companyId,
                conversationId: conversationId,
                id: id,
                amountCents: amountCents,
                description: description,
                paidBy: paidBy,
                quoteId: quoteId,
                taskId: taskId
            )
            await reloadRequests()
            return nil
        } catch {
            return error.userMessage
        }
    }
}

// MARK: - One line

/// The server's `PAYMENT_REMINDER_GAP_MS`.
private let lateAfter: TimeInterval = 20 * 3600

/// Owed for about a day, so they can be reminded, or already were. Money somebody
/// only wrote down can be asked for at once, and isn't late for that.
func isLate(_ row: PaymentRequest, now: Date = Date()) -> Bool {
    guard let since = parseWireTimestamp(row.created_at), now.timeIntervalSince(since) >= lateAfter else { return false }
    return row.can("mark_paid") && (row.can("remind") || row.reminded_at != nil)
}

/// Never "for 0 days".
func daysOwed(_ row: PaymentRequest, now: Date) -> Int {
    max(1, parseWireTimestamp(row.created_at).map { Int(now.timeIntervalSince($0) / 86_400) } ?? 1)
}

/// "$450 owed", with for how long once it is late.
func owedTitle(_ row: PaymentRequest, now: Date, locale: String?) -> String {
    // An amount stays in one piece where the line has to wrap.
    var said = ["amount": row.amountLabel(locale: locale).replacingOccurrences(of: " ", with: "\u{00A0}")]
    guard isLate(row, now: now) else { return AppStrings.translate(locale, "payments.owes", said) }
    let days = daysOwed(row, now: now)
    said["days"] = String(days)
    return AppStrings.translate(locale, days == 1 ? "thread.leadOwedDay" : "thread.leadOwedDays", said)
}

extension PaymentRequest {
    /// Most disputes start weeks after the payment, so this one stays until their bank has decided (D365).
    var isUndecided: Bool { resolvedState == .disputed && dispute?.outcome == nil }

    var lastChange: String? {
        [paid_at, refunded_at, dispute?.closed_at].compactMap { $0 }
            .max { (parseWireTimestamp($0) ?? .distantPast) < (parseWireTimestamp($1) ?? .distantPast) }
    }

    /// An answered dispute leaves nothing to do, so the conversation doesn't lead with it.
    var leadState: String {
        if let dispute, dispute.answer_by == nil, resolvedState == .disputed { return "answered" }
        return resolvedState.rawValue
    }
}

/// Until when to answer, or how it ended.
func disputeNote(_ dispute: PaymentDispute, locale: String?) -> String {
    if let outcome = dispute.outcome {
        return AppStrings.translate(locale, outcome == "won" ? "payments.disputeWon" : "payments.disputeLost")
    }
    guard let day = answerDay(dispute, locale: locale) else {
        return AppStrings.translate(locale, "payments.disputeDeciding")
    }
    return AppStrings.translate(locale, "payments.disputeAnswerBy", ["date": day])
}

/// "Jan 11". It is never more than a few weeks away, so the year goes without saying.
func answerDay(_ dispute: PaymentDispute, locale: String?) -> String? {
    parseWireTimestamp(dispute.answer_by).map {
        TimestampFormat.shortDate($0, locale: locale).replacingOccurrences(of: " ", with: "\u{00A0}")
    }
}

/// What this customer owes, or has just paid. Without a `changer`, somebody who
/// only watches sees the money and can't move it (#315). `onWrite` puts words in the
/// message box, and is nil where the customer can't be texted. `onExport` saves their
/// texts and calls, which is what a bank wants to see.
@MainActor
func paymentLine(
    _ request: PaymentRequest, changer: PaymentChanger?, locale: String?,
    onWrite: (@MainActor (String) -> Void)? = nil,
    onExport: (@MainActor () -> Void)? = nil
) -> MoneyLine {
    func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }
    let state = request.resolvedState
    let owed = request.can("mark_paid")
    let amount = request.amountLabel(locale: locale)
    let failed = request.failed_text
    let title: String
    if let failed {
        title = t(failed.requestTitle, ["amount": amount])
    } else if owed || state == .requested {
        title = owedTitle(request, now: .now, locale: locale)
    } else if state == .paid {
        title = t("thread.leadPaid", ["amount": amount])
    } else if state == .refunded, let back = request.amount_refunded_cents, back < request.amount_cents {
        let money = request.billingCurrency
        title = t("payments.refundedPart", ["refunded": formatMoneyIn(back, money, audience: money, locale: locale), "amount": amount])
    } else if state == .disputed, !request.isUndecided {
        title = t("payments.disputeLostAmount", ["amount": amount])
    } else {
        title = t("payments.lineIs", ["state": t(paymentRequestLabel(state)), "amount": amount])
    }
    var line = MoneyLine(
        id: request.id,
        rank: request.isUndecided || failed != nil ? 0 : (owed || state == .requested ? 3 : 7),
        symbol: wasReminded(request) ? "paperplane" : paymentSymbol(state),
        tone: isLate(request) ? .late : paymentTone(state),
        title: title,
        state: paymentNote(request, locale: locale),
        detail: request.description
    )
    // The triangle is for what somebody has to do something about.
    if request.leadState == "answered" {
        line.symbol = request.isUndecided ? "hourglass" : "xmark.circle"
        line.tone = .plain
    }
    if failed != nil {
        line.symbol = "exclamationmark.circle"
        line.tone = .failed
    }
    guard let changer else { return line }
    let ways = owed ? paidWays(locale) { changer.settle(request, .paid($0), locale: locale) } : []
    let isBusy = changer.busyId == request.id
    if let failed, failed.send_again {
        let label = t("thread.sendAgain")
        let again = LineAction(id: "again", label: label) {
            changer.settle(request, .sendAgain(messageId: failed.message_id), locale: locale)
        }
        line.main = NextStep(label: label, actions: [again], isBusy: isBusy)
        // Paid anyway, while the text that asked for it goes out again.
        line.more += ways
    } else if request.can("answer_dispute") {
        let label = t("payments.payoutActionOpenStripe")
        let open = LineAction(id: "stripe", label: label) { changer.openStripe(request, locale: locale) }
        line.main = NextStep(label: label, actions: [open], isBusy: isBusy)
    } else if owed {
        line.main = NextStep(label: t("payments.markPaid"), actions: ways, isBusy: isBusy)
    }
    if request.can("remind"), failed == nil {
        line.more.append(LineAction(id: "remind", label: t("quotes.remind")) {
            changer.settle(request, .remind, locale: locale)
        })
    }
    if let receipt = request.receipt_text, let onWrite {
        line.more.append(LineAction(id: "receipt", label: t("payments.textReceipt")) { onWrite(receipt) })
    }
    if request.can("export_history"), let onExport {
        line.more.append(LineAction(id: "export", label: t("recordMenu.exportHistory"), onSelect: onExport))
    }
    if request.can("mark_unpaid") {
        line.more.append(LineAction(id: "unpaid", label: t(state == .cancelled ? "payments.owedAgain" : "payments.notPaid")) {
            changer.settle(request, .unpaid, locale: locale)
        })
    }
    if request.allowed_actions?.contains("cancel") ?? paymentRequestCancellable(request.facts) {
        line.more.append(LineAction(id: "cancel", label: t("payments.cancelRequest")) {
            changer.settle(request, .cancel, locale: locale)
        })
    }
    return line
}

private func paymentSymbol(_ state: PaymentRequestState) -> String {
    switch state {
    // The next step is theirs. The banknote is for work nobody has asked the money for yet.
    case .requested, .expired: return "hourglass"
    case .paid: return "checkmark.seal"
    case .cancelled: return "nosign"
    case .refunded, .disputed: return "exclamationmark.triangle"
    }
}

private func paymentTone(_ state: PaymentRequestState) -> MoneyLine.Tone {
    switch state {
    case .refunded, .disputed: return .alert
    case .paid: return .good
    case .requested, .cancelled, .expired: return .plain
    }
}

/// Reminded, and too soon to do it again.
private func wasReminded(_ request: PaymentRequest) -> Bool {
    request.can("mark_paid") && request.failed_text == nil && request.reminded_at != nil && !request.can("remind")
}

/// What the title leaves out: how it was paid, that they were reminded.
private func paymentNote(_ request: PaymentRequest, locale: String?) -> String? {
    if let dispute = request.dispute { return disputeNote(dispute, locale: locale) }
    switch request.resolvedState {
    case .paid:
        guard let way = paidByKey(request.paid_by) else { return nil }
        return AppStrings.translate(locale, way)
    default:
        guard wasReminded(request) else { return nil }
        return AppStrings.translate(locale, "quotes.reminded")
    }
}

// MARK: - The ask

/**
 "That'll be $250 for the deposit", asked in the thread.

 A sheet rather than an inline panel, because the composer on a phone is already
 the busiest sixty points on the screen and this is a whole act rather than a
 sixth way to change a draft.

 - **Never an empty form.** The description arrives pre-filled with "Deposit",
   which is the ask this feature exists for and the one most likely to be right.
   *Applying: Smart Defaults.*

 - **The preview IS the ethical friction.** Sending a bill to a customer is
   customer-visible and cannot be unsent, so the exact text that will arrive is
   shown before the button that sends it — not a summary of it, the message
   itself, composed by the same function the server composes it with. A confirm
   dialog would add a step without adding information; this adds the
   information. *Applying: Ethical Friction, at the only edge that has any.*

 - **The amount is in the account's own currency**, because that is what the
   business will actually receive.
 */
@MainActor
struct AskForPaymentSheet: View {
    /// Whether a card can pay it, or it can only be written down.
    let canCharge: Bool
    let businessName: String?
    let currency: BillingCurrency
    let messageLocale: String
    let agreed: PaymentPrefill?
    /// Returns the server's refusal, or nil on success.
    let onSend: @MainActor (Int, String, String) async -> String?
    /// The same, for money written down: the last value is how they paid, or nil when they still owe it.
    let onRecord: @MainActor (Int, String, String, String?) async -> String?
    let onDismiss: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var amountText = ""
    @FocusState private var isOnAmount: Bool
    /// Smart Defaults: the ask this feature was built for, editable in one tap.
    ///
    /// #228: seeded in `.onAppear` rather than here, because `@State` cannot
    /// read the environment from an initialiser and the default is a SENTENCE
    /// now — "Acompte" for a French reader. A one-frame empty field costs
    /// nothing; a new required parameter on this sheet would have to be threaded
    /// through a construction site that only CI's `Gate / iOS` can compile.
    @State private var description = ""
    @State private var sending = false
    @State private var failure: String?
    /// One key per INTENT.
    ///
    /// Kept across a FAILED attempt, because that is what makes a retry after a
    /// lost response safe — the server keys the send on it and answers the
    /// second try with the first try's result rather than billing the customer
    /// twice. Minted afresh whenever the amount or the description changes,
    /// because that is a different intent: reusing the key there would return
    /// the earlier request and quietly ignore the figure just typed.
    @State private var idempotencyKey = UUID().uuidString

    // Every optional below is bound the long way — `guard let x = x` rather than
    // the shorthand — because these are COMPUTED properties rather than locals,
    // and nothing on the machine this was written on compiles Swift. The
    // shorthand is fine; being sure it is fine costs a CI round trip.
    private var cents: Int? { parsePaymentAmountToCents(amountText, locale: appLocale) }

    private var problem: PaymentAmountProblem? {
        guard let cents = cents else { return nil }
        return paymentAmountProblem(cents)
    }

    /// What stands there from the start: what is owed, or the usual words.
    private var offered: (amount: String, description: String) {
        let words = agreed?.suggested ?? ""
        let usual = AppStrings.translate(messageLocale, canCharge ? "payments.deposit" : "payments.workDone")
        return (agreed?.amountCents.map(typedAmount) ?? "", words.isEmpty ? usual : words)
    }

    private var isTyped: Bool { amountText != offered.amount || description != offered.description }

    private var trimmedDescription: String {
        description.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// A workspace whose company view has not landed yet still gets a readable
    /// preview, rather than a text that begins with a colon.
    private var senderName: String {
        guard let businessName = businessName, !businessName.isBlank else {
            return AppStrings.translate(messageLocale, "payments.yourBusiness")
        }
        return businessName
    }

    private var chargeable: Int? {
        guard let cents = cents, problem == nil, !trimmedDescription.isEmpty else {
            return nil
        }
        return cents
    }

    /// Somebody pressed "Ask for payment" beside the work. Without card payments that button
    /// says "New payment", and so does the one that starts with a guess.
    private var isForChosenWork: Bool {
        guard canCharge, let agreed else { return false }
        return !agreed.isGuess
    }

    /// The message itself, not a description of it.
    private var preview: String? {
        guard canCharge, let chargeable = chargeable else { return nil }
        return paymentRequestSms(
            businessName: senderName,
            amountCents: chargeable,
            currency: currency,
            description: trimmedDescription,
            url: paymentPreviewUrl,
            locale: messageLocale
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(t(isForChosenWork ? "quotes.askForPayment" : "payments.recordAction"))
                    .font(.golos(17, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                Spacer(minLength: 8)
                CloseFormButton(onPress: onDismiss)
                    .disabled(sending)
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text(AppStrings.translate(appLocale, "payments.amountLabel"))
                        .font(.golos(12, weight: .semibold))
                        .foregroundStyle(BrandColor.muted600)
                        .padding(.top, 14)
                    HStack(spacing: 8) {
                        // What they will actually receive, not a bare dollar
                        // sign: a Canadian account settles in CAD.
                        Text(currency == .cad ? "CA$" : "US$")
                            .font(.golos(14, weight: .semibold))
                            .foregroundStyle(BrandColor.muted600)
                        TextField("", text: $amountText)
                            .textFieldStyle(.roundedBorder)
                            // The phone keyboard a number belongs on, and the
                            // one this is typed on nine times out of ten.
                            .keyboardType(.decimalPad)
                            .focused($isOnAmount)
                    }
                    .padding(.top, 4)

                    Text(AppStrings.translate(appLocale, "payments.descriptionLabel"))
                        .font(.golos(12, weight: .semibold))
                        .foregroundStyle(BrandColor.muted600)
                        .padding(.top, 14)
                    TextField(
                        t(canCharge ? "payments.deposit" : "payments.workDone"),
                        text: $description
                    )
                        .textFieldStyle(.roundedBorder)
                        .padding(.top, 4)

                    if let problem = problem {
                        InlineError(
                            paymentAmountProblemCopy(problem, currency, appLocale)
                        )
                    }
                    if let preview = preview {
                        PreviewBubble(
                            label: AppStrings.translate(
                                appLocale, "payments.previewLabel"
                            ),
                            text: preview
                        )
                    }

                    InlineError(failure)

                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }

            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    mainButton
                    otherWay
                    Spacer(minLength: 0)
                }
                VStack(alignment: .leading, spacing: 8) {
                    mainButton
                    otherWay
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.top, 16)
        }
        .padding(20)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        // A send in flight must not be swiped away: the request would still go,
        // and the crew would be left unsure whether it had.
        .interactiveDismissDisabled(sending || isTyped)
        // #228: the Smart Default, in the reader's language. Guarded on empty so
        // a re-appearance never overwrites what somebody has typed.
        .onAppear {
            if amountText.isEmpty { amountText = offered.amount }
            if description.isEmpty { description = offered.description }
        }
        // A price they said yes to is filled in, and the keyboard would only cover what is left to press.
        .task { isOnAmount = agreed?.amountCents == nil }
        // A changed figure is a different ask. See `idempotencyKey`.
        .onChange(of: amountText) { _, _ in idempotencyKey = UUID().uuidString }
        .onChange(of: description) { _, next in
            // ONE handler for both jobs, deliberately: the clamp assigns back to
            // `description`, so a second `.onChange` on the same value would run
            // again on that assignment. Cheap here, and the shape that stops
            // being cheap the moment somebody adds work to either half.
            //
            // The column and the SMS both cap the description; refusing the
            // 201st keystroke is kinder than a server refusal after the whole
            // thing has been typed.
            if next.count > paymentDescriptionMax {
                description = String(next.prefix(paymentDescriptionMax))
            }
            idempotencyKey = UUID().uuidString
        }
    }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    @ViewBuilder
    private var mainButton: some View {
        if canCharge {
            Button(sendLabel) { send() }
                .buttonStyle(.filled)
                .disabled(chargeable == nil || sending)
        } else {
            MarkPaidMenu(label: t("payments.markPaid"), isMain: true) { writeDown($0) }
                .disabled(chargeable == nil || sending)
        }
    }

    @ViewBuilder
    private var otherWay: some View {
        if canCharge {
            MarkPaidMenu(label: t("payments.alreadyPaid")) { writeDown($0) }
                .disabled(chargeable == nil || sending)
        } else {
            Button(t("payments.stillOwed")) { writeDown(nil) }
                .buttonStyle(.secondary)
                .disabled(chargeable == nil || sending)
        }
    }

    /// The button says the amount, so the last thing read before the tap is the
    /// figure the customer will be charged.
    private var sendLabel: String {
        if sending { return AppStrings.translate(appLocale, "payments.sending") }
        guard let chargeable = chargeable else {
            return AppStrings.translate(appLocale, "payments.askAction")
        }
        return AppStrings.translate(
            appLocale,
            "payments.askFor",
            ["amount": formatMoneyIn(chargeable, currency, audience: currency, locale: appLocale)]
        )
    }

    private func send() {
        let key = idempotencyKey
        finish { await onSend($0, $1, key) }
    }

    private func writeDown(_ paidBy: String?) {
        let id = idempotencyKey.lowercased()
        finish { await onRecord($0, $1, id, paidBy) }
    }

    private func finish(_ attempt: @escaping @MainActor (Int, String) async -> String?) {
        guard let chargeable = chargeable, !sending else { return }
        sending = true
        failure = nil
        Task {
            let refusal = await attempt(chargeable, trimmedDescription)
            if refusal == nil {
                onDismiss()
            } else {
                failure = refusal
            }
            sending = false
        }
    }
}

/// Puts a form away.
struct CloseFormButton: View {
    let onPress: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button { onPress() } label: {
            Image(systemName: "xmark")
                .font(.scaled(IconSize.small, weight: .medium, inside: 44))
                .foregroundStyle(BrandColor.muted500)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(AppStrings.translate(appLocale, "common.cancel"))
    }
}
