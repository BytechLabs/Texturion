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

/// "Paid", and the ways somebody hands over money.
struct MarkPaidMenu: View {
    /// What the button says when it isn't "Paid".
    var label: String?
    /// Said by VoiceOver instead, where several rows have the button.
    var spoken: String?
    /// The one main button of its form.
    var isMain = false
    let onPick: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    private var style: CapsuleButtonStyle { isMain ? .filled : .secondary }

    private var title: String { label ?? AppStrings.translate(appLocale, "payments.markPaid") }

    var body: some View {
        Menu {
            ForEach(paidByHand, id: \.self) { way in
                Button(AppStrings.translate(appLocale, paidByKey(way) ?? "payments.byOther")) { onPick(way) }
            }
        } label: {
            HStack(spacing: 6) {
                Text(title)
                Image(systemName: "chevron.down")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .accessibilityHidden(true)
            }
        }
        .menuStyle(.button)
        .buttonStyle(style)
        .accessibilityLabel(spoken ?? title)
    }
}

/// The buttons on one amount: a reminder, how they paid, and the way back.
struct PaymentRowActions: View {
    let request: PaymentRequest
    let changer: PaymentChanger

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var isReminding: Bool { changer.remindingId == request.id }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 6) { buttons }
            VStack(alignment: .leading, spacing: 4) { buttons }
        }
        .controlSize(.small)
        .disabled(changer.busyId != nil)
    }

    @ViewBuilder
    private var buttons: some View {
        if request.can("remind") || isReminding {
            Button(t(isReminding ? "quotes.sending" : "quotes.remind")) {
                changer.settle(request, .remind, locale: appLocale)
            }
            .buttonStyle(.secondary)
        } else if request.can("mark_paid"), request.reminded_at != nil {
            Text(t("quotes.reminded"))
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted500)
        }
        if request.can("mark_paid") {
            MarkPaidMenu(
                spoken: t(
                    "payments.markPaidAria",
                    ["amount": request.amountLabel(locale: appLocale), "description": request.description]
                )
            ) { way in
                changer.settle(request, .paid(way), locale: appLocale)
            }
        }
        if request.can("mark_unpaid") {
            Button(t("payments.notPaid")) {
                changer.settle(request, .unpaid, locale: appLocale)
            }
            .buttonStyle(.secondary)
        }
    }
}

/// Who still owes money, oldest first: they paid, or they need a reminder (D228).
struct MoneyOwedSection: View {
    let owed: MoneyOwed
    let changer: PaymentChanger?
    let onOpenConversation: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    private static let limit = 6

    private var rows: [PaymentRequest] {
        showsAll ? owed.data : Array(owed.data.prefix(Self.limit))
    }

    private var total: String {
        let amounts = owed.totals.map { $0.label(locale: appLocale) }.joined(separator: " + ")
        return AppStrings.translate(appLocale, "payments.owedTotal", ["amount": amounts])
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionHeader(
                label: AppStrings.translate(appLocale, "payments.owedTitle"),
                count: owed.total
            )
            PaperCard {
                Text(total)
                    .font(.golos(15, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(BrandColor.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                ForEach(rows) { row in
                    RowDivider()
                    MoneyOwedRow(request: row, changer: changer) {
                        onOpenConversation(row.conversation_id)
                    }
                }
                if owed.data.count > rows.count {
                    RowDivider()
                    showAllButton
                }
            }
        }
    }

    private var showAllButton: some View {
        Button(
            AppStrings.translate(appLocale, "quotes.showAll", ["count": String(owed.data.count)])
        ) { showsAll = true }
            .buttonStyle(.secondary)
            .controlSize(.small)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
    }
}

private struct MoneyOwedRow: View {
    let request: PaymentRequest
    let changer: PaymentChanger?
    let onTap: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var name: String? {
        guard let contact = request.contact else { return nil }
        if let name = contact.name, !name.isBlank { return name }
        return formatPhone(contact.phone_e164)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    if let name {
                        Text(name)
                            .font(.golos(13, weight: .semibold))
                            .foregroundStyle(BrandColor.ink)
                            .lineLimit(1)
                    }
                    Text(request.description)
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted500)
                        .lineLimit(2)
                }
                Spacer(minLength: 4)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(request.amountLabel(locale: appLocale))
                        .font(.golos(13, weight: .semibold))
                        .monospacedDigit()
                        .foregroundStyle(BrandColor.ink)
                    Text(relativeTime(request.created_at))
                        .exactTime(request.created_at)
                        .font(.golos(11))
                        .monospacedDigit()
                        .foregroundStyle(BrandColor.muted500)
                }
                .fixedSize(horizontal: true, vertical: false)
            }
            if let changer {
                PaymentRowActions(request: request, changer: changer)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
        .onTapGesture { onTap() }
    }
}
