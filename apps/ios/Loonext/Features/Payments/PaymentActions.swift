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

    /// The row being changed, so its buttons wait.
    private(set) var busyId: String?
    /// The row whose text is on its way out.
    private(set) var textingId: String?

    init(payments: PaymentsApi, companyId: String, canText: Bool, onChanged: @escaping @MainActor () async -> Void) {
        self.payments = payments
        self.companyId = companyId
        self.canText = canText
        self.onChanged = onChanged
    }

    func settle(_ row: PaymentRequest, _ change: Change, locale: String?) {
        guard busyId == nil else { return }
        busyId = row.id
        switch change {
        case .remind, .sendAgain: textingId = row.id
        case .paid, .unpaid, .cancel: break
        }
        Task { @MainActor in
            do {
                try await send(row.id, change)
                if case .paid = change { offerUndo(row, locale: locale) }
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

    private func offerUndo(_ row: PaymentRequest, locale: String?) {
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: AppStrings.translate(locale, "payments.markedPaid", ["amount": row.amountLabel(locale: locale)]),
            locale: locale,
            undo: { self.settle(row, .unpaid, locale: locale) }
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
            HStack(spacing: 6) {
                Text(label)
                Image(systemName: "chevron.down")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .accessibilityHidden(true)
            }
        }
        .menuStyle(.button)
        .buttonStyle(style)
    }
}
