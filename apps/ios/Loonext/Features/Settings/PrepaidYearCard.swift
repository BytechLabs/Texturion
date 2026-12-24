import SwiftUI

/// Stripe tells our server about a payment a moment after its page closes.
private let paidCheckDelay = Duration.seconds(2)
private let paidChecks = 10

struct PrepaidYearFigures: Equatable {
    let price: Int
    let monthlyTotal: Int
    let saving: Int
    let perDay: Int
    let currency: BillingCurrency

    func money(_ cents: Int, locale: String?) -> String {
        formatMoneyIn(cents, currency, audience: currency, locale: locale)
    }
}

/// The offer in cents, or nil when there is none to make.
func prepaidYearFigures(_ offer: PrepayOffer) -> PrepaidYearFigures? {
    guard offer.eligible, let price = offer.price_cents, let monthly = offer.monthly_cents,
        let currency = BillingCurrency(rawValue: offer.currency)
    else { return nil }
    let monthlyTotal = monthly * offer.months
    guard monthlyTotal > price else { return nil }
    return PrepaidYearFigures(
        price: price,
        monthlyTotal: monthlyTotal,
        saving: monthlyTotal - price,
        perDay: Int((Double(price) / 365).rounded()),
        currency: currency
    )
}

/// Paying for a year up front (D107). The server decides who may, so this shows nothing
/// until it has said yes, and no error when it can't be asked: it is only an offer.
@MainActor
struct PrepaidYearCard: View {
    let scope: SettingsScope
    let canBuy: Bool

    @State private var offer: PrepayOffer?
    @State private var isPaying = false
    @State private var returns = 0
    @State private var isOpening = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let offer, paidUntil != nil || figures != nil {
                SettingsCard(title: title, anchor: "prepaid-year") {
                    VStack(alignment: .leading, spacing: 12) {
                        if let figures { price(figures, months: offer.months) }
                        Text(t("settingsMore.prepaidYearExtras"))
                            .font(.golos(14))
                            .foregroundStyle(BrandColor.muted600)
                            .fixedSize(horizontal: false, vertical: true)
                        if let figures {
                            Button(
                                t(
                                    "settingsMore.prepaidYearPayAction",
                                    ["price": figures.money(figures.price, locale: appLocale)]
                                )
                            ) { pay() }
                            .buttonStyle(.secondary)
                            .disabled(isOpening)
                            InlineError(error)
                        }
                    }
                }
            }
        }
        .task(id: "\(scope.companyId)|\(returns)") { await load() }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active, isPaying else { return }
            isPaying = false
            returns += 1
        }
    }

    private var paidUntil: String? {
        TimestampFormat.longDate(offer?.open?.granted_through, locale: appLocale)
    }

    private var figures: PrepaidYearFigures? {
        canBuy ? offer.flatMap(prepaidYearFigures) : nil
    }

    private var title: String {
        paidUntil.map { t("settingsMore.prepaidYearOpenTitle", ["date": $0]) }
            ?? t("settingsMore.prepaidYearTitle")
    }

    private func price(_ figures: PrepaidYearFigures, months: Int) -> some View {
        Text(
            t(
                "settingsMore.prepaidYearOffer",
                [
                    "price": figures.money(figures.price, locale: appLocale),
                    "monthly": figures.money(figures.monthlyTotal, locale: appLocale),
                    "months": String(months),
                    "perDay": figures.money(figures.perDay, locale: appLocale),
                    "saving": figures.money(figures.saving, locale: appLocale),
                ]
            )
        )
        .font(.golos(14))
        .foregroundStyle(BrandColor.ink)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func load() async {
        for _ in 0..<(returns == 0 ? 1 : paidChecks) {
            if let answer = try? await scope.repo.prepayOffer(scope.companyId) { offer = answer }
            if Task.isCancelled || offer?.open != nil { return }
            try? await Task.sleep(for: paidCheckDelay)
        }
    }

    private func pay() {
        isOpening = true
        error = nil
        Task {
            do {
                let page = try await scope.repo.buyPrepaidYear(scope.companyId)
                isPaying = true
                openExternal(page.url)
            } catch {
                self.error = error.userMessage
            }
            isOpening = false
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
