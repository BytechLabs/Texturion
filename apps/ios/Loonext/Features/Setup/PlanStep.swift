import SwiftUI

private let paidRecheckDelay: Duration = .seconds(2)
private let setupPlans = ["starter", "pro"]

private struct SetupOffer {
    var company: CompanyView
    /// What each plan would be charged in.
    let currencies: [String: String]
    /// Their own number, on its way from another carrier.
    let moving: PortRequest?

    /// A number on the move can be swapped while its request can still be withdrawn.
    var canChangeNumber: Bool { moving == nil || moving?.allowed_actions.allows("cancel") == true }

    var audience: BillingCurrency { billingCurrencyFor(stored: nil, country: company.country) }
    var textsUs: Bool { company.country == "US" || company.us_texting_enabled }
    var owesFee: Bool { textsUs && company.registration_fee_paid_at == nil }

    func currency(of plan: String) -> BillingCurrency {
        currencies[plan].flatMap(BillingCurrency.init(rawValue:)) ?? audience
    }
}

/// The plan, what it costs, and Stripe's payment page in Safari.
@MainActor
struct PlanStep: View {
    let repo: SettingsRepository
    let companyId: String
    let onLoaded: @MainActor (_ company: CompanyView, _ moving: PortRequest?) -> Void
    let onChangeNumber: @MainActor () -> Void
    /// Looks again whether the workspace is paid for, which ends setup.
    let onRecheck: @MainActor () async -> Void
    let onSignOut: @MainActor () -> Void

    @State private var offer: LoadState<SetupOffer> = .loading
    @State private var tries = 0
    @State private var plan = setupPlans[0]
    @State private var isPaid = false
    @State private var busy = false
    @State private var error: String?
    /// Kept with the scene, so a payment made while iOS closed the app still counts.
    @SceneStorage private var paymentId: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    init(
        repo: SettingsRepository,
        companyId: String,
        onLoaded: @escaping @MainActor (_ company: CompanyView, _ moving: PortRequest?) -> Void,
        onChangeNumber: @escaping @MainActor () -> Void,
        onRecheck: @escaping @MainActor () async -> Void,
        onSignOut: @escaping @MainActor () -> Void
    ) {
        self.repo = repo
        self.companyId = companyId
        self.onLoaded = onLoaded
        self.onChangeNumber = onChangeNumber
        self.onRecheck = onRecheck
        self.onSignOut = onSignOut
        _paymentId = SceneStorage("setup.payment.\(companyId)")
    }

    var body: some View {
        SetupPage(
            title: text(isPaid ? "setup.paid" : "setup.planTitle"),
            onSignOut: onSignOut,
            onBack: canGoBack ? onChangeNumber : nil
        ) {
            if isPaid {
                waiting
            } else {
                choices
            }
        }
        .task(id: tries) { await load() }
        .onChange(of: scenePhase, initial: true) { _, phase in
            guard phase == .active, let paymentId, !isPaid, !busy else { return }
            attempt { isPaid = try await repo.confirmCheckout(companyId, sessionId: paymentId) }
        }
        .task(id: isPaid) {
            while isPaid, !Task.isCancelled {
                await onRecheck()
                try? await Task.sleep(for: paidRecheckDelay)
            }
        }
    }

    private var canGoBack: Bool {
        guard case .ready(let offer) = offer else { return false }
        return !isPaid && !busy && offer.canChangeNumber
    }

    private var waiting: some View {
        ProgressView()
            .frame(maxWidth: .infinity, minHeight: 300)
    }

    @ViewBuilder
    private var choices: some View {
        switch offer {
        case .loading:
            waiting
        case .failed(let message):
            LoadError(message: message, variant: .inline) { tries += 1 }
        case .ready(let offer):
            plans(offer)
            businessNumber(offer)
            usTexting(offer)
            dueToday(offer)
            if let startsKey = startsKey(offer) { SetupNote(text(startsKey)) }
            InlineError(error)
            PrimaryButton(title: text("setup.pay"), enabled: !busy) { pay(offer) }
                .padding(.top, 8)
            SetupNote(text("setup.cancelAnyTime"))
        }
    }

    @ViewBuilder
    private func plans(_ offer: SetupOffer) -> some View {
        ChoiceCards(
            options: setupPlans.compactMap { id -> ChoiceOption<String>? in
                let currency = offer.currency(of: id)
                guard let facts = planFacts(id, currency, locale: appLocale) else { return nil }
                let price = formatMoneyIn(
                    planPriceCents(id, currency), currency, audience: offer.audience, locale: appLocale
                )
                return ChoiceOption(
                    id,
                    title: facts.name,
                    detail: text(
                        facts.numbers == 1 ? "setup.planFitsOneNumber" : "setup.planFits",
                        ["seats": String(facts.seats), "numbers": String(facts.numbers)]
                    ),
                    trailing: text("setup.perMonth", ["price": price])
                )
            },
            selected: plan,
            enabled: !busy
        ) { plan = $0 }
        LinkButton(text("setup.fairUse")) { openExternal(fairUseUrl) }
    }

    private func businessNumber(_ offer: SetupOffer) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(text("setup.yourNumber"))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                if let number = offer.moving?.phone_e164 ?? offer.company.chosen_number_e164 {
                    CopyablePhoneNumber(number: number)
                        .font(.golos(16))
                } else {
                    Text(text("setup.numberInAreaCode", ["code": offer.company.requested_area_code]))
                        .font(.golos(16))
                }
            }
            Spacer()
            if offer.canChangeNumber {
                SetupButton(title: text("setup.change"), action: onChangeNumber)
                    .disabled(busy)
            }
        }
        .padding(.top, 12)
    }

    @ViewBuilder
    private func usTexting(_ offer: SetupOffer) -> some View {
        if offer.company.country == "CA" {
            LabeledToggleRow(
                label: text("setup.usTexting"),
                supporting: offer.owesFee ? nil : text("setup.usTextingNote", ["fee": money(feeCents(offer), offer)]),
                isOn: offer.company.us_texting_enabled,
                enabled: !busy
            ) { setUsTexting($0, on: offer) }
                .padding(.top, 12)
        }
    }

    private func dueToday(_ offer: SetupOffer) -> some View {
        let fee = offer.owesFee ? feeCents(offer) : 0
        return VStack(spacing: 8) {
            if offer.owesFee { amountRow("setup.registrationFee", money(fee, offer)) }
            amountRow("setup.dueToday", money(planPriceCents(plan, offer.currency(of: plan)) + fee, offer))
                .fontWeight(.semibold)
        }
        .font(.golos(16))
        .padding(.top, 12)
    }

    private func amountRow(_ key: String, _ amount: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(text(key))
            Spacer(minLength: 0)
            Text(amount).monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }

    private func feeCents(_ offer: SetupOffer) -> Int {
        usRegistrationFeeCents(offer.currency(of: plan))
    }

    private func money(_ cents: Int, _ offer: SetupOffer) -> String {
        formatMoneyIn(cents, offer.currency(of: plan), audience: offer.audience, locale: appLocale)
    }

    private func startsKey(_ offer: SetupOffer) -> String? {
        if offer.moving != nil { return "setup.startsWhenMoved" }
        return offer.textsUs ? "setup.usTextingStarts" : nil
    }

    private func load() async {
        offer = .loading
        let (repo, companyId) = (repo, companyId)
        do {
            async let company = repo.company(companyId)
            async let currencies = repo.checkoutCurrencies(companyId)
            async let ports = repo.ports(companyId)
            let loaded = try await SetupOffer(
                company: company,
                currencies: currencies,
                moving: ports.data.first { $0.status != PortStatus.cancelled }
            )
            offer = .ready(loaded)
            onLoaded(loaded.company, loaded.moving)
        } catch {
            if !Task.isCancelled { offer = .failed(error.userMessage) }
        }
    }

    private func setUsTexting(_ wanted: Bool, on offer: SetupOffer) {
        attempt {
            var changed = offer
            changed.company = try await repo.updateCompany(
                companyId, patch: .object(["us_texting_enabled": .bool(wanted)])
            )
            self.offer = .ready(changed)
            onLoaded(changed.company, changed.moving)
        }
    }

    private func pay(_ offer: SetupOffer) {
        attempt {
            let page = try await repo.checkout(companyId, plan: plan, expectedCurrency: offer.currencies[plan])
            paymentId = page.session_id
            openExternal(page.url)
        }
    }

    private func attempt(_ action: @escaping @MainActor () async throws -> Void) {
        busy = true
        error = nil
        Task {
            do {
                try await action()
            } catch {
                self.error = error.userMessage
            }
            busy = false
        }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
