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

/// What can be done about money a customer owes, the same in a thread and on For you (D228).
@MainActor
@Observable
final class PaymentChanger {
    enum Change {
        case paid(String)
        case unpaid
        case remind
        case cancel
    }

    private let payments: PaymentsApi
    let companyId: String
    /// Runs after every try: a refusal means somebody got there first.
    private let onChanged: @MainActor () async -> Void

    /// The row being changed, so its buttons wait.
    private(set) var busyId: String?
    /// The row whose reminder is on its way out.
    private(set) var remindingId: String?

    init(payments: PaymentsApi, companyId: String, onChanged: @escaping @MainActor () async -> Void) {
        self.payments = payments
        self.companyId = companyId
        self.onChanged = onChanged
    }

    func settle(_ row: PaymentRequest, _ change: Change, locale: String?) {
        guard busyId == nil else { return }
        busyId = row.id
        if case .remind = change { remindingId = row.id }
        Task { @MainActor in
            do {
                try await send(row.id, change)
                if case .paid = change { offerUndo(row, locale: locale) }
            } catch {
                AppRouter.shared.say(error.userMessage(locale ?? MessageLocale.en))
            }
            await onChanged()
            busyId = nil
            remindingId = nil
        }
    }

    private func send(_ id: String, _ change: Change) async throws {
        switch change {
        case .paid(let way): try await payments.markPaid(companyId: companyId, requestId: id, paidBy: way)
        case .unpaid: try await payments.markUnpaid(companyId: companyId, requestId: id)
        case .remind: try await payments.remind(companyId: companyId, requestId: id)
        case .cancel: _ = try await payments.cancelRequest(companyId: companyId, requestId: id)
        }
    }

    private func offerUndo(_ row: PaymentRequest, locale: String?) {
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: AppStrings.translate(locale, "payments.markedPaid"),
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

/// Who, what for and how much. Pressing it says what can be done about it (D239).
struct MoneyRow: View {
    let contact: String?
    let detail: String
    let amount: String
    /// When it was asked for.
    let since: String?
    /// What has happened since, in place of the time.
    let note: MoneyRowNote?
    let isBusy: Bool
    let actions: [LineAction]

    /// A morning's worth, until somebody asks for the rest.
    static let shown = 3

    var body: some View {
        Menu {
            LineActionButtons(actions: actions)
        } label: {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    if let contact {
                        Text(contact)
                            .font(.golos(13, weight: .semibold))
                            .foregroundStyle(BrandColor.ink)
                    }
                    Text(detail)
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted500)
                }
                .lineLimit(1)
                Spacer(minLength: 4)
                money
                Image(systemName: "ellipsis")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(BrandColor.muted500)
                    .accessibilityHidden(true)
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isBusy)
    }

    private var money: some View {
        VStack(alignment: .trailing, spacing: 2) {
            Text(amount)
                .font(.golos(13, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(BrandColor.ink)
            HStack(spacing: 3) {
                if let symbol = note?.symbol {
                    Image(systemName: symbol).accessibilityHidden(true)
                }
                Text(note?.text ?? since.map { relativeTime($0) } ?? "")
                    .monospacedDigit()
            }
            .font(.golos(11))
            .foregroundStyle(BrandColor.muted500)
        }
        .fixedSize(horizontal: true, vertical: false)
    }
}

/// What has happened since it went out. The sign keeps it from reading as a date.
struct MoneyRowNote {
    let text: String
    var symbol: String?
}

/// The name on a row, or the number for somebody without one.
func moneyRowName(_ name: String?, _ phone: String?) -> String? {
    if let name, !name.isBlank { return name }
    guard let phone else { return nil }
    return formatPhone(phone)
}

/// "Show all 9" under the first few.
struct ShowAllButton: View {
    let count: Int
    let onPress: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        RowDivider()
        Button(AppStrings.translate(appLocale, "quotes.showAll", ["count": String(count)])) { onPress() }
            .buttonStyle(.secondary)
            .controlSize(.small)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
    }
}

/// Who still owes money, oldest first: they paid, or they need a reminder (D228).
struct MoneyOwedSection: View {
    let owed: MoneyOwed
    let changer: PaymentChanger?
    let onOpenConversation: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    private var rows: [PaymentRequest] {
        showsAll ? owed.data : Array(owed.data.prefix(MoneyRow.shown))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionHeader(
                label: AppStrings.translate(appLocale, "payments.owedTitle"),
                note: owed.totals.map { $0.label(locale: appLocale) }.joined(separator: " + ")
            )
            PaperCard {
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, request in
                    if index > 0 { RowDivider() }
                    row(request)
                }
                if owed.data.count > rows.count {
                    ShowAllButton(count: owed.data.count) { showsAll = true }
                }
            }
        }
    }

    private func row(_ request: PaymentRequest) -> some View {
        MoneyRow(
            contact: moneyRowName(request.contact?.name, request.contact?.phone_e164),
            detail: request.description,
            amount: request.amountLabel(locale: appLocale),
            since: request.created_at,
            note: note(request),
            isBusy: changer?.busyId == request.id,
            actions: actions(request)
        )
    }

    private func note(_ request: PaymentRequest) -> MoneyRowNote? {
        if changer?.remindingId == request.id {
            return MoneyRowNote(text: AppStrings.translate(appLocale, "quotes.sending"))
        }
        guard request.reminded_at != nil, !request.can("remind") else { return nil }
        return MoneyRowNote(text: AppStrings.translate(appLocale, "quotes.reminded"), symbol: "bell")
    }

    private func actions(_ request: PaymentRequest) -> [LineAction] {
        let open = LineAction(id: "open", label: AppStrings.translate(appLocale, "payments.openConversation")) {
            onOpenConversation(request.conversation_id)
        }
        guard let changer else { return [open] }
        var all = [open]
        if request.can("mark_paid") {
            all += paidWays(appLocale) { changer.settle(request, .paid($0), locale: appLocale) }
        }
        if request.can("remind") {
            all.append(LineAction(id: "remind", label: AppStrings.translate(appLocale, "quotes.remind")) {
                changer.settle(request, .remind, locale: appLocale)
            })
        }
        return all
    }
}
