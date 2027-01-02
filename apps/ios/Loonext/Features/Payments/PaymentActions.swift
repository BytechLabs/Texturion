import SwiftUI

/// The ways somebody hands over money without the link. Mirrors `PAID_BY_HAND` in packages/shared.
let paidByHand = ["cash", "cheque", "transfer", "other"]

/// What a way of paying is called, or nil for one this build has not heard of.
func paidByKey(_ way: String?) -> String? {
    switch way {
    case "card": return "payments.byCard"
    case "cash": return "payments.byCash"
    case "cheque": return "payments.byCheque"
    case "transfer": return "payments.byTransfer"
    case "other": return "payments.byOther"
    default: return nil
    }
}

/// What can be done about money a customer owes, the same in a thread and on For you (D259).
@MainActor
@Observable
final class PaymentChanger {
    enum Change {
        case paid(String)
        case unpaid
        case remind
        /// The text that asked for it, which never arrived.
        case sendAgain(messageId: String)
        case cancel
    }

    private let payments: PaymentsApi
    let companyId: String
    /// Whether this member may text customers at all.
    let canText: Bool
    /// Runs after every try: a refusal means somebody got there first.
    private let onChanged: @MainActor () async -> Void

    /// The payment being changed, or the quote whose work is, so its buttons wait.
    private(set) var busyId: String?
    /// The row whose text is on its way out.
    private(set) var textingId: String?
    /// Whether a customer can be sent a way to pay. Without card payments the money is only written down.
    private(set) var canCharge = false

    init(payments: PaymentsApi, companyId: String, canText: Bool, onChanged: @escaping @MainActor () async -> Void) {
        self.payments = payments
        self.companyId = companyId
        self.canText = canText
        self.onChanged = onChanged
    }

    func loadAccount() async {
        let account = try? await PayoutAccountCache.shared.account(companyId: companyId, using: payments)
        canCharge = account?.resolvedReadiness == .ready
    }

    func settle(_ row: PaymentRequest, _ change: Change, locale: String?) {
        guard busyId == nil else { return }
        switch change {
        case .remind, .sendAgain: textingId = row.id
        case .paid, .unpaid, .cancel: break
        }
        carryOut(row.id, locale: locale) {
            try await self.send(row.id, change)
            let amount = row.amountLabel(locale: locale)
            switch change {
            case .paid: self.sayPaid(row.id, amount, locale: locale)
            case .cancel: self.sayUndoable("payments.dropped", row.id, amount, locale: locale)
            case .unpaid, .remind, .sendAgain: break
            }
        }
    }

    /// Finished work they paid for before anybody asked (D338).
    func paidFor(_ work: WorkToBill, by way: String, locale: String?) {
        let id = UUID().uuidString.lowercased()
        carryOut(work.id, locale: locale) {
            try await self.payments.record(
                companyId: self.companyId, conversationId: work.conversation_id, id: id,
                amountCents: work.amount_cents, description: String(work.description.prefix(paymentDescriptionMax)),
                paidBy: way, quoteId: work.quote_id
            )
            self.sayPaid(id, work.amountLabel(locale: locale), locale: locale)
        }
    }

    /// Nothing more has to be asked for about it: it was billed another way, or let go.
    func settle(_ work: WorkToBill, locale: String?) {
        let quotes = QuotesApi(api: payments.api)
        carryOut(work.id, locale: locale) {
            try await quotes.settle(companyId: self.companyId, quoteId: work.quote_id, settled: true)
            AppRouter.shared.notice = Toast.undoable(
                id: AppRouter.newNoticeId(), text: AppStrings.translate(locale, "quotes.settle"), locale: locale,
                undo: { self.unsettle(work.quote_id, locale: locale) }
            )
        }
    }

    /// There is something left to bill after all.
    func unsettle(_ quoteId: String, locale: String?) {
        carryOut(quoteId, locale: locale) {
            try await QuotesApi(api: self.payments.api).settle(companyId: self.companyId, quoteId: quoteId, settled: false)
        }
    }

    /// Where a dispute is answered.
    func openStripe(_ row: PaymentRequest, locale: String?) {
        carryOut(row.id, locale: locale) {
            openExternal(try await self.payments.dashboardLink(companyId: self.companyId).url)
        }
    }

    private func carryOut(_ id: String, locale: String?, _ step: @escaping @MainActor () async throws -> Void) {
        guard busyId == nil else { return }
        busyId = id
        Task { @MainActor in
            do {
                try await step()
            } catch {
                AppRouter.shared.say(error.userMessage(locale ?? MessageLocale.en))
            }
            await onChanged()
            busyId = nil
            textingId = nil
        }
    }

    private func send(_ id: String, _ change: Change) async throws {
        switch change {
        case .paid(let way): try await payments.markPaid(companyId: companyId, requestId: id, paidBy: way)
        case .unpaid: try await payments.markUnpaid(companyId: companyId, requestId: id)
        case .remind: try await payments.remind(companyId: companyId, requestId: id)
        case .sendAgain(let messageId):
            _ = try await MessagingRepository(api: payments.api).retry(companyId: companyId, messageId: messageId)
        case .cancel: _ = try await payments.cancelRequest(companyId: companyId, requestId: id)
        }
    }

    private func sayPaid(_ id: String, _ amount: String, locale: String?) {
        sayUndoable("payments.markedPaid", id, amount, locale: locale)
    }

    private func sayUndoable(_ key: String, _ id: String, _ amount: String, locale: String?) {
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: AppStrings.translate(locale, key, ["amount": amount]),
            locale: locale,
            undo: { self.carryOut(id, locale: locale) { try await self.send(id, .unpaid) } }
        )
    }
}

/// "Paid in cash" and the other ways, as things to press.
func paidWays(_ locale: String?, _ onPick: @escaping @MainActor (String) -> Void) -> [LineAction] {
    let labels = [
        "cash": "payments.paidCash",
        "cheque": "payments.paidCheque",
        "transfer": "payments.paidTransfer",
        "other": "payments.paidOther",
    ]
    return paidByHand.map { way in
        LineAction(
            id: way,
            label: AppStrings.translate(locale, labels[way] ?? "payments.paidOther"),
            short: AppStrings.translate(locale, paidByKey(way) ?? "payments.byOther"),
            onSelect: { onPick(way) }
        )
    }
}

extension PaymentChanger {
    /// What can be done about work to bill beside asking: they paid already, or nothing more has to be asked for.
    func waysToBill(_ work: WorkToBill, locale: String?) -> [LineAction] {
        let settle = LineAction(id: "settle", label: AppStrings.translate(locale, "quotes.settle")) {
            self.settle(work, locale: locale)
        }
        return paidWays(locale) { self.paidFor(work, by: $0, locale: locale) } + [settle]
    }
}

/// The ways somebody hands over money, behind one button.
struct MarkPaidMenu: View {
    let label: String
    /// The one main button of its form.
    var isMain = false
    let onPick: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    private var style: CapsuleButtonStyle { isMain ? .filled : .secondary }

    var body: some View {
        Menu {
            LineActionButtons(actions: paidWays(appLocale, onPick), isShort: true)
        } label: {
            MenuButtonLabel(title: label)
        }
        .menuStyle(.button)
        .buttonStyle(style)
    }
}
