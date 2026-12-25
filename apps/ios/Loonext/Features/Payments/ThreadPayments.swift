import SwiftUI

/**
 #224 — what this thread is owed, what it was paid, and how to ask for more.

 ## Money by hand too (D228)

 Most small jobs are paid in cash, by cheque or by transfer, so the same form
 writes that down. A business that can't take cards gets only that half, and
 nothing that texts the customer.

 It hands its lines to `content`, which draws them with the quotes (D239).
 Mirrors apps/web/src/components/thread/payment-lines.tsx and ask-for-payment.tsx.
 */
@MainActor
struct ThreadPaymentsPane<Content: View>: View {
    let api: ApiClient
    let companyId: String
    let conversationId: String
    /// This viewer's role in THIS workspace, for the capability gates below.
    let role: String?
    /// #106: 'text' or 'note' on this conversation's number.
    let viewerLevel: String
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
    ///
    /// A number rather than the event, and taken from the controller rather than
    /// read off the socket here, because the thread has exactly ONE realtime
    /// subscription — `ThreadView` opens it and routes it into the controller.
    /// A second subscription in this pane would be a second style of listening
    /// on one screen, and the two would drift the first time an event was
    /// renamed.
    let paymentChangedTick: Int
    /// Called after a request has actually gone out.
    ///
    /// The ask SENDS A TEXT, so the transcript above has a message it does not
    /// know about yet. A `message.created` broadcast will say so too, and on a
    /// healthy socket it arrives first — but a crew watching a thread they just
    /// billed from must not be left wondering whether it went, on the strength
    /// of a frame that may not come. Web invalidates its message query for the
    /// same reason.
    let onSent: @MainActor () -> Void
    /// D221: an accepted quote being asked for. Set, it opens the ask filled in.
    @Binding var prefill: PaymentPrefill?
    /// The form, opened from the menu beside the message box or by `prefill`.
    @Binding var asking: Bool
    /// Whether the workspace can take cards, or nil before that is known.
    let onCanCharge: @MainActor (Bool?) -> Void
    @ViewBuilder let content: ([MoneyLine]) -> Content

    @Environment(\.appLocale) private var appLocale

    @State private var model: ThreadPaymentsModel?
    @State private var changer: PaymentChanger?

    /// A notes-only viewer sees none of this — the same `!noteOnly` gate the web
    /// composer puts on both halves.
    ///
    /// Not merely a courtesy: the API refuses both for them anyway. But the
    /// reason to hide it is the product one. A note goes to the crew; a bill
    /// goes to the customer, and somebody who cannot text this customer has no
    /// business being shown what that customer owes.
    private var canSeeStrip: Bool { viewerLevel == "text" }

    /// #315: a view-only observer may READ this thread and change nothing in it.
    /// Both asking and calling an ask off are send-class actions, so they get
    /// the rows and neither control.
    private var canAct: Bool { canSeeStrip && role != MemberRole.readOnly }

    var body: some View {
        // The load task needs a container before there is anything to draw.
        VStack(spacing: 0) { content(lines) }
        .task(id: "\(companyId)|\(conversationId)|\(viewerLevel)|\(role ?? "")") {
            guard canSeeStrip else {
                model = nil
                return
            }
            let created = ThreadPaymentsModel(
                payments: PaymentsApi(api: api),
                companyId: companyId,
                conversationId: conversationId,
                role: role
            )
            model = created
            changer = PaymentChanger(payments: PaymentsApi(api: api), companyId: companyId) {
                await created.reloadRequests()
                onSent()
            }
            await created.load()
        }
        // #215: a frame missed while this thread was backgrounded self-heals on
        // return. This used to read "there is no realtime event for a payment,
        // so coming back to the app is the moment the strip is most likely to be
        // stale" — #607 gave it one, and the second half of that sentence is
        // still true anyway: a payment is settled by a webhook we did not
        // initiate, and a suspended app holds no socket to hear the broadcast on.
        .resyncOnForeground {
            Task { await model?.reloadRequests() }
        }
        // #607: and now it does not wait for the foreground either — the
        // database announces a payment the moment the card clears, and this is
        // where the strip hears it.
        //
        // ONE REFETCH OF THE LIST, not a patch of one row. The broadcast names
        // the request, but there is no route that reads a single one, and the
        // list is the shape this pane already renders — so the cheapest correct
        // move is the read it does on load. It also keeps the API the only
        // authority on what a row says: a payload-driven patch would have this
        // client writing "Paid" onto a row from a hint.
        //
        // `reloadRequests` ASSIGNS the fetched page, so the rows stay on screen
        // and change in place. Re-keying the `.task` above would have been the
        // shorter diff and the wrong one: it rebuilds the model, which empties
        // `requests`, so the strip would blank for the length of a round trip —
        // on the single event this whole change exists to make instant.
        .onChange(of: paymentChangedTick) { _, tick in
            // A tick of zero is a RESET, not an event: opening a different
            // thread builds a fresh controller whose counter starts at zero, and
            // that drop is a change like any other. The `.task` above has just
            // read this thread's list, so acting on it would be a second read of
            // what is already on screen.
            guard tick > 0 else { return }
            Task { await model?.reloadRequests() }
        }
        .onChange(of: cardState, initial: true) { _, known in onCanCharge(known) }
        .onChange(of: prefill) { _, agreed in
            if agreed != nil { asking = true }
        }
        .sheet(isPresented: $asking, onDismiss: { prefill = nil }) {
            if let model, let account = model.account {
                // Hoisted into a local with an explicit type rather than written
                // inline. A `@MainActor` function type is implicitly `@Sendable`
                // and an `async` closure literal needs its contextual type to
                // pick that up — the same trap ThreadView documents at length,
                // and one that only CI's iOS job can see.
                let send: @MainActor (Int, String, String) async -> String? = {
                    cents, description, key in
                    let refusal = await model.create(
                        amountCents: cents,
                        description: description,
                        idempotencyKey: key
                    )
                    // Only on a real send. A refusal added no message, and
                    // refetching the thread on every rejected amount would make
                    // a validation error look like something happening.
                    if refusal == nil { onSent() }
                    return refusal
                }
                let record: @MainActor (Int, String, String, String?) async -> String? = {
                    cents, description, id, paidBy in
                    let refusal = await model.record(
                        amountCents: cents,
                        description: description,
                        id: id,
                        paidBy: paidBy
                    )
                    if refusal == nil { onSent() }
                    return refusal
                }
                AskForPaymentSheet(
                    canCharge: model.canCharge,
                    businessName: businessName,
                    currency: account.connected ? account.payoutCurrency : homeCurrency,
                    messageLocale: messageLocale,
                    prefill: prefill,
                    onSend: send,
                    onRecord: record,
                    onDismiss: { asking = false }
                )
            }
        }
    }

    private var lines: [MoneyLine] {
        guard canSeeStrip, let model else { return [] }
        return model.visibleRequests.map {
            paymentLine($0, changer: canAct ? changer : nil, locale: appLocale)
        }
    }

    /// Drawn once we know which of its two halves this business gets.
    private func showsAsk(_ model: ThreadPaymentsModel) -> Bool {
        canAct && model.account != nil
    }

    private var cardState: Bool? {
        guard let model, showsAsk(model) else { return nil }
        return model.canCharge
    }

    private var homeCurrency: BillingCurrency {
        country?.uppercased() == "CA" ? .cad : .usd
    }
}

/// What an accepted quote puts in the form: the price and the work the customer
/// agreed to. Still editable, because a deposit is often part of a quote.
struct PaymentPrefill: Equatable, Sendable {
    let amountCents: Int
    let description: String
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
/// An observable object rather than `@State` on the view, because two surfaces
/// read it — the strip and the ask — and a send has to move both: the new
/// request appears on the strip, and the amount that was refused has to come
/// back with the server's own words rather than a generic failure.
@MainActor
@Observable
final class ThreadPaymentsModel {
    private let payments: PaymentsApi
    private let companyId: String
    private let conversationId: String
    private let role: String?

    private(set) var account: PayoutAccount?
    private(set) var requests: [PaymentRequest] = []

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
            request.can("mark_paid") || paymentRequestWorthShowing(
                state: request.resolvedState,
                createdAt: request.created_at,
                paidAt: request.paid_at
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
        await reloadAccount()
        await reloadRequests()
    }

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

    /// The thread's requests.
    ///
    /// A failed read leaves the strip as it was and says nothing. This is a
    /// secondary surface on a screen whose job is the conversation, and an error
    /// banner about a payment list would push the messages down for a fetch
    /// nobody asked for. The next foreground return retries.
    func reloadRequests() async {
        guard let page = try? await payments.requests(
            companyId: companyId,
            conversationId: conversationId
        ) else { return }
        requests = page.payment_requests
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
        idempotencyKey: String
    ) async -> String? {
        do {
            let created = try await payments.createRequest(
                companyId: companyId,
                conversationId: conversationId,
                amountCents: amountCents,
                description: description,
                idempotencyKey: idempotencyKey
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
    func record(amountCents: Int, description: String, id: String, paidBy: String?) async -> String? {
        do {
            try await payments.record(
                companyId: companyId,
                conversationId: conversationId,
                id: id,
                amountCents: amountCents,
                description: description,
                paidBy: paidBy
            )
            await reloadRequests()
            return nil
        } catch {
            return error.userMessage
        }
    }
}

// MARK: - One line

/// What this customer owes, or has just paid. Without a `changer`, somebody who
/// only watches sees the money and can't move it (#315).
@MainActor
func paymentLine(_ request: PaymentRequest, changer: PaymentChanger?, locale: String?) -> MoneyLine {
    func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }
    let state = request.resolvedState
    let owed = request.can("mark_paid")
    let amount = request.amountLabel(locale: locale)
    var line = MoneyLine(
        id: request.id,
        rank: state == .disputed ? 0 : (owed || state == .requested ? 2 : 6),
        symbol: wasReminded(request) ? "bell" : paymentSymbol(state),
        tone: paymentTone(state),
        title: owed || state == .requested
            ? t("payments.owes", ["amount": amount])
            : t("payments.lineIs", ["state": t(paymentRequestLabel(state)), "amount": amount]),
        detail: paymentNote(request, locale: locale) + request.description
    )
    guard let changer else { return line }
    if owed {
        line.main = NextStep(
            label: t("payments.markPaid"),
            actions: paidWays(locale) { changer.settle(request, .paid($0), locale: locale) },
            isBusy: changer.busyId == request.id
        )
    }
    if request.can("remind") {
        line.more.append(LineAction(id: "remind", label: t("quotes.remind")) {
            changer.settle(request, .remind, locale: locale)
        })
    }
    if request.can("mark_unpaid") {
        line.more.append(LineAction(id: "unpaid", label: t("payments.notPaid")) {
            changer.settle(request, .unpaid, locale: locale)
        })
    }
    if request.allowed_actions?.contains("cancel") ?? paymentRequestCancellable(request.facts) {
        line.more.append(LineAction(id: "cancel", label: t("payments.cancelRequest"), isDestructive: true) {
            changer.settle(request, .cancel, locale: locale)
        })
    }
    return line
}

private func paymentSymbol(_ state: PaymentRequestState) -> String {
    switch state {
    case .requested, .expired: return "dollarsign.circle"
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

/// What the title leaves out: how it was paid, what went back, that they were reminded.
/// Reminded, and too soon to do it again.
private func wasReminded(_ request: PaymentRequest) -> Bool {
    request.can("mark_paid") && request.reminded_at != nil && !request.can("remind")
}

private func paymentNote(_ request: PaymentRequest, locale: String?) -> String {
    switch request.resolvedState {
    case .paid:
        guard let way = paidByKey(request.paid_by) else { return "" }
        return AppStrings.translate(locale, way) + ", "
    case .refunded:
        guard let refunded = request.amount_refunded_cents else { return "" }
        let money = request.billingCurrency
        let amount = formatMoneyIn(refunded, money, audience: money, locale: locale)
        return AppStrings.translate(locale, "payments.refundedBack", ["amount": amount]) + " "
    case .disputed:
        return AppStrings.translate(locale, "payments.disputedNote") + " "
    default:
        guard wasReminded(request) else { return "" }
        return AppStrings.translate(locale, "quotes.reminded") + ", "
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
private struct AskForPaymentSheet: View {
    /// Whether a card can pay it, or it can only be written down.
    let canCharge: Bool
    let businessName: String?
    let currency: BillingCurrency
    let messageLocale: String
    let prefill: PaymentPrefill?
    /// Returns the server's refusal, or nil on success.
    let onSend: @MainActor (Int, String, String) async -> String?
    /// The same, for money written down: the last value is how they paid, or nil when they still owe it.
    let onRecord: @MainActor (Int, String, String, String?) async -> String?
    let onDismiss: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var amountText = ""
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
                Text(t(canCharge ? "payments.askAction" : "payments.recordAction"))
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
        .interactiveDismissDisabled(sending)
        // #228: the Smart Default, in the reader's language. Guarded on empty so
        // a re-appearance never overwrites what somebody has typed.
        .onAppear {
            if let prefill, amountText.isEmpty {
                amountText = typedAmount(prefill.amountCents)
                description = prefill.description
            }
            if description.isEmpty {
                description = AppStrings.translate(
                    messageLocale,
                    canCharge ? "payments.deposit" : "payments.workDone"
                )
            }
        }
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
                .font(.scaled(IconSize.small, weight: .medium))
                .foregroundStyle(BrandColor.muted500)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(AppStrings.translate(appLocale, "common.cancel"))
    }
}
