import SwiftUI

/// `source` of a landline that only texts through Loonext.
private let hostedSource = "hosted"

/// The number the app's banner names, for the link that leads here.
let needsYouAnchor = "needs-you"

/// Everything the numbers screen shows, loaded together.
private struct NumbersData {
    let numbers: [PhoneNumberSummary]
    let ports: [PortRequest]
    let textEnablements: [TextEnablementOrder]
    let registration: RegistrationDetailPair
}

/// Numbers (#163): one list of the workspace's numbers and the ones moving here, then whatever
/// else is under way (landlines, US registration), then one card to add another.
/// Realtime `number.updated` / `registration.updated` / `port.updated` events
/// refetch (payloads are ID-only by design).
@MainActor
struct NumbersSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onRefreshCompany: @MainActor () -> Void
    let onOpenPlans: @MainActor () -> Void

    @State private var state: LoadState<NumbersData> = .loading
    @State private var refreshKey = 0
    /// Nil until it is made, and for somebody who can't change the sources.
    @State private var sources: LeadSourceList?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Group {
            switch state {
            case .loading:
                ListSkeleton(rows: 3, lines: 2, inset: 0)
                    .frame(height: 200)
            case .failed(let message):
                LoadError(message: message) { refreshKey += 1 }
                    .frame(height: 200)
            case .ready(let data):
                let refresh: @MainActor () -> Void = {
                    refreshKey += 1
                    onRefreshCompany()
                }
                let inUse = data.numbers.filter { $0.status != NumberStatus.released }
                let canAdd = SettingsRoleGate.canManageNumbers(scope.role) && company.subscriptionActive
                let isUnfinished = isRegistrationUnfinished(
                    country: company.country,
                    usTextingEnabled: company.us_texting_enabled,
                    registration: data.registration
                )
                let kept = numbersToTakeBack(data.numbers)
                if inUse.isEmpty && kept.isEmpty && !canAdd {
                    SettingsCard(title: AppStrings.translate(appLocale, "settingsMore.yourNumber")) {
                        ReadOnlyLine(AppStrings.translate(appLocale, "settingsMore.noNumberYet"))
                    }
                }
                let need = company.needs_you
                let isRegistrationStuck = isUnfinished && need?.kind.hasPrefix("registration_") == true
                if isRegistrationStuck {
                    RegistrationCard(
                        scope: scope, company: company, registration: data.registration, onChanged: refresh
                    )
                }
                let ports = bannerNumberFirst(data.ports, need, e164: \.phone_e164)
                    .filter { isTransferOpen($0, in: inUse) }
                let landlines = bannerNumberFirst(data.textEnablements, need, e164: \.phone_e164)
                    .filter { isLandlineOrderOpen($0) }
                numberRows(
                    numbersWithCard(inUse),
                    ports: ports,
                    landlines: landlines,
                    kept: kept,
                    isOnly: inUse.count == 1,
                    refresh
                )
                // Directly under the numbers while it is what stops them texting,
                // and out of the way once it is done.
                if isUnfinished && !isRegistrationStuck {
                    RegistrationCard(
                        scope: scope, company: company, registration: data.registration, onChanged: refresh
                    )
                }
                // #286: what this member cannot reach, and why. Draws nothing for
                // anyone who reaches everything.
                MyAccessCard(scope: scope)
                if canAdd {
                    AddNumberCard(
                        scope: scope,
                        company: company,
                        numbersInUse: inUse.count,
                        onOpenPlans: onOpenPlans,
                        onChanged: refresh
                    )
                }
                // CA without US texting has nothing to register yet, and is offered it instead.
                let mayEnableUs = company.country == "CA" && !company.us_texting_enabled
                RowsCard(
                    MemberRole.has(scope.role, Capability.settingsManage)
                        ? AnyView(
                            WebsiteWidgetRow(
                                scope: scope,
                                company: company,
                                numbers: data.numbers,
                                onCompanyUpdated: { _ in onRefreshCompany() }
                            )
                        ) : nil,
                    sources.flatMap { $0.all == nil ? nil : AnyView(LeadSourcesRow(sources: $0)) },
                    isUnfinished || mayEnableUs
                        ? nil : AnyView(ApprovedRegistrationRow(registration: data.registration))
                )
                if mayEnableUs {
                    // #328: `billedIn` is this workspace's own currency, or its country's when the
                    // column was redacted for this reader.
                    EnableUsCard(scope: scope, currency: company.billedIn, onChanged: refresh)
                }
            }
        }
        .task(id: "\(scope.companyId)|\(refreshKey)") {
            if case .ready = state {} else { state = .loading }
            let repo = scope.repo
            let companyId = scope.companyId
            async let numbers = repo.numbers(companyId)
            async let ports = repo.ports(companyId)
            async let textEnablements = repo.textEnablements(companyId)
            async let registration = repo.registration(companyId)
            do {
                state = .ready(
                    NumbersData(
                        numbers: try await numbers.data,
                        ports: try await ports.data,
                        textEnablements: try await textEnablements.data,
                        registration: try await registration
                    )
                )
            } catch is CancellationError {
                return
            } catch {
                if case .ready = state {
                    scope.showMessage(error.userMessage)
                } else {
                    state = .failed(error.userMessage)
                }
            }
        }
        .task(id: scope.companyId) {
            for await event in await scope.graph.realtime.events()
                where event.event == "number.updated"
                || event.event == "registration.updated"
                || event.event == "port.updated" {
                refreshKey += 1
            }
        }
        .task(id: scope.companyId) {
            guard MemberRole.has(scope.role, Capability.settingsManage) else { return }
            let loading = LeadSourceList(scope: scope)
            sources = loading
            do {
                try await loading.load()
            } catch {
                if !Task.isCancelled { scope.showMessage(error.userMessage) }
            }
        }
        // #215: a socket re-JOIN (missed provisioning/registration/port frames
        // while offline) refetches; Part A does the same on foreground return.
        .task(id: scope.companyId) {
            for await _ in await scope.graph.realtime.reconnected() {
                refreshKey += 1
            }
        }
        .resyncOnForeground { refreshKey += 1 }
    }

    /// What waits for somebody comes before the numbers that work, and the one the app's
    /// banner names first of all. One on its way in goes last.
    @ViewBuilder
    private func numberRows(
        _ numbers: [PhoneNumberSummary],
        ports: [PortRequest],
        landlines: [TextEnablementOrder],
        kept: [PhoneNumberSummary],
        isOnly: Bool,
        _ refresh: @escaping @MainActor () -> Void
    ) -> some View {
        let rows = landlines.filter(landlineNeedsSomebody).map(NumberListRow.landline)
            + ports.filter(portNeedsSomebody).map(NumberListRow.transfer)
            + numbers.filter(needsNumberChoice).map(NumberListRow.number)
            + numbers.filter { !needsNumberChoice($0) }.map(NumberListRow.number)
            + ports.filter { !portNeedsSomebody($0) }.map(NumberListRow.transfer)
            + landlines.filter { !landlineNeedsSomebody($0) }.map(NumberListRow.landline)
            + kept.map(NumberListRow.kept)
        let activeCount = numbers.count { $0.status == NumberStatus.active }
        let asked = sources.flatMap { $0.asksAboutNumbers(count: activeCount) ? $0 : nil }
        if !rows.isEmpty {
            PaperCard {
                VStack(spacing: 0) {
                    ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                        if index > 0 { RowDivider() }
                        switch row {
                        case .transfer(let port):
                            PortRow(
                                scope: scope,
                                port: port,
                                isNamedByBanner: port.phone_e164 == company.needs_you?.number,
                                onChanged: refresh
                            )
                        case .landline(let order):
                            LandlineRow(
                                scope: scope,
                                order: order,
                                isNamedByBanner: order.phone_e164 == company.needs_you?.number,
                                onChanged: refresh
                            )
                        case .kept(let number):
                            KeptNumberRow(scope: scope, number: number, onChanged: refresh)
                        case .number(let number):
                            NumberRow(
                                scope: scope,
                                company: company,
                                number: number,
                                offersOwnSettings: !isOnly || (number.has_own_settings ?? true),
                                sources: asked,
                                onOpenPlans: onOpenPlans,
                                onChanged: refresh
                            )
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 4)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
        }
    }
}

/// A line of the list: a number the workspace has, or one on its way here.
private enum NumberListRow: Identifiable {
    case number(PhoneNumberSummary)
    case transfer(PortRequest)
    case landline(TextEnablementOrder)
    /// Released, and the owner can still take it back.
    case kept(PhoneNumberSummary)

    var id: String {
        switch self {
        case .number(let number): "number-\(number.id)"
        case .transfer(let port): "transfer-\(port.id)"
        case .landline(let order): "landline-\(order.id)"
        case .kept(let number): "kept-\(number.id)"
        }
    }
}

/// A number in a title, never split across two lines.
private func onOneLine(_ number: String) -> String {
    number.replacingOccurrences(of: " ", with: "\u{00A0}")
}

/// A released number that the owner can still take back.
private struct KeptNumberRow: View {
    let scope: SettingsScope
    let number: PhoneNumberSummary
    let onChanged: @MainActor () -> Void

    @State private var isOpen = false
    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var display: String { formatPhone(number.number_e164) }

    var body: some View {
        let detail = AppStrings.translate(
            appLocale,
            "settingsMore.releasedUntil",
            ["date": TimestampFormat.calendarDate(number.kept_until, locale: appLocale)]
        )
        ItemRow(
            title: display,
            detail: TimedText(visible: detail, spoken: detail),
            onOpen: {
                error = nil
                isOpen = true
            }
        )
        .sheet(isPresented: $isOpen) {
            ConfirmSheet(
                title: AppStrings.translate(
                    appLocale, "settingsMore.takeBackTitle", ["number": onOneLine(display)]
                ),
                message: AppStrings.translate(
                    appLocale,
                    number.comes_back_on_hold == true
                        ? "settingsMore.takeBackBodyOnHold" : "settingsMore.takeBackBody"
                ),
                confirmLabel: AppStrings.translate(appLocale, "settingsMore.takeBackConfirm"),
                pending: pending,
                error: error,
                onConfirm: takeBack,
                onDismiss: { if !pending { isOpen = false } }
            )
        }
    }

    private func takeBack() {
        pending = true
        error = nil
        Task {
            defer { pending = false }
            do {
                let back = try await scope.repo.takeBackNumber(scope.companyId, numberId: number.id)
                scope.showMessage(
                    AppStrings.translate(
                        appLocale,
                        back.status == NumberStatus.active
                            ? "settingsMore.takeBackDone" : "settingsMore.takeBackDoneOnHold",
                        ["number": display]
                    )
                )
                isOpen = false
                onChanged()
            } catch {
                self.error = error.userMessage
            }
        }
    }
}

// MARK: - One number the workspace has

/// One number. Pressing it opens what can be done with it.
private struct NumberRow: View {
    let scope: SettingsScope
    let company: CompanyView
    let number: PhoneNumberSummary
    /// Whether to offer this number's own greeting, hours and replies. With one
    /// number they are the workspace's settings a second time.
    let offersOwnSettings: Bool
    /// Nil when nobody is asked where this number's customers come from.
    let sources: LeadSourceList?
    let onOpenPlans: @MainActor () -> Void
    let onChanged: @MainActor () -> Void

    /// One sheet at a time: opening the next takes the place of the one before.
    @State private var panel: NumberPanel?

    @Environment(\.appLocale) private var appLocale

    /// #523 — may this row be given up, by the one rule all three clients share?
    private var releasable: Bool {
        mayReleaseNumber(
            status: number.status,
            numberE164: number.number_e164,
            subscriptionActive: company.subscriptionActive
        )
    }

    /// #722: and the server's list must offer the remediation.
    private var isChoosable: Bool {
        SettingsRoleGate.canManageNumbers(scope.role) && needsNumberChoice(number)
            && number.allowed_actions.allows("remediate")
    }

    private var display: String {
        if let e164 = number.number_e164 { return formatPhone(e164) }
        if let code = number.requested_area_code {
            return AppStrings.translate(
                appLocale, "settingsMore.areaCodeIs", ["areaCode": code]
            )
        }
        return AppStrings.translate(appLocale, "settingsMore.yourNumber")
    }

    private var onOpen: (@MainActor () -> Void)? {
        if isChoosable { return { panel = .choose } }
        if number.number_e164 != nil { return { panel = .actions } }
        return nil
    }

    var body: some View {
        ItemRow(
            title: display,
            copyValue: number.number_e164,
            detail: detail.map { TimedText(visible: $0, spoken: $0) },
            detailLines: 6,
            onOpen: onOpen,
            sign: { statusPill }
        )
        .sheet(item: $panel) { opened in
            sheet(opened)
        }
    }

    private var detail: String? {
        switch number.status {
        case NumberStatus.active where number.health != nil:
            AppStrings.translate(appLocale, "settingsMore.numberUnreliable")
        case NumberStatus.provisioning:
            provisioningWaitCopy(number.created_at, locale: appLocale)
        case NumberStatus.provisionFailed:
            failedNumberCopy(number, locale: appLocale)
        default:
            nil
        }
    }

    /// Says something only when the number isn't simply working.
    @ViewBuilder
    private var statusPill: some View {
        switch number.status {
        case NumberStatus.active:
            EmptyView()
        case NumberStatus.suspended:
            StatusPill(label: words("settingsMore.statusOnHold"), tone: .neutral, systemImage: "pause")
        case NumberStatus.provisionFailed where needsNumberChoice(number):
            if number.failure_reason == "timeout" {
                ActionNeededPill()
            } else {
                StatusPill(label: words("settingsMore.statusFailed"), tone: .bad)
            }
        default:
            StatusPill(label: words("settingsMore.statusSettingUp"), tone: .neutral)
        }
    }

    private func words(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    @ViewBuilder
    private func sheet(_ opened: NumberPanel) -> some View {
        let close: @MainActor () -> Void = { panel = nil }
        switch opened {
        case .actions:
            NumberActionsSheet(
                scope: scope,
                number: number,
                subscriptionStatus: company.subscription_status,
                canRelease: releasable && SettingsRoleGate.canReleaseNumber(scope.role),
                offersOwnSettings: offersOwnSettings,
                sources: sources,
                onOpen: { panel = $0 },
                onOpenPlans: {
                    close()
                    onOpenPlans()
                },
                onDismiss: close
            )
        case .access:
            NumberAccessSheet(scope: scope, number: number, onDismiss: close)
        case .identity:
            NumberIdentitySheet(scope: scope, number: number, onDismiss: close)
        case .hours:
            NumberHoursSheet(scope: scope, number: number, onDismiss: close)
        case .source:
            if let sources {
                NumberSourceSheet(numberId: number.id, sources: sources, onChosen: { panel = .actions })
            }
        case .release:
            // `releasable` rather than a bare digits check: this sheet performs
            // the release, so it answers to the same rule as the row that opens it.
            if releasable {
                ReleaseNumberSheet(
                    scope: scope,
                    number: number
                ) {
                    panel = nil
                    onChanged()
                } onDismiss: {
                    panel = nil
                }
            }
        case .choose:
            RemediateNumberSheet(scope: scope, number: number) {
                panel = nil
                onChanged()
            } onDismiss: {
                panel = nil
            }
        }
    }
}

/// What pressing a number opened.
private enum NumberPanel: String, Identifiable {
    case actions, access, identity, hours, source, release, choose

    var id: String { rawValue }
}

/// What is worth knowing about a number, and what can be done with it.
private struct NumberActionsSheet: View {
    let scope: SettingsScope
    let number: PhoneNumberSummary
    let subscriptionStatus: String?
    let canRelease: Bool
    let offersOwnSettings: Bool
    let sources: LeadSourceList?
    let onOpen: @MainActor (NumberPanel) -> Void
    let onOpenPlans: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    /// Who may use it, how it answers and when it is open all describe a number
    /// that is answering, and one on hold is not.
    private var canConfigure: Bool {
        SettingsRoleGate.canManageNumbers(scope.role) && number.status == NumberStatus.active
    }

    private var canManageBilling: Bool { SettingsRoleGate.canManageBilling(scope.role) }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    CopyablePhoneNumber(number: number.number_e164)
                        .font(.golos(20, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                    statusBody
                    if number.status == NumberStatus.suspended && canManageBilling {
                        // Billing sells the number back, or says what stands in the way.
                        Button(t("settingsMore.numberHoldSeeHow")) { onOpenPlans() }
                            .buttonStyle(.filled)
                            .padding(.top, 4)
                    }
                    if number.status == NumberStatus.active && number.source == hostedSource {
                        ReadOnlyLine(t("settingsMore.addNumberLandlineNote"))
                    }
                    VStack(spacing: 0) { actions }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
            }
            .toolbar {
                SheetDismissAction(placement: .confirmationAction) {
                    Button(t("common.close")) { onDismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    @ViewBuilder
    private var actions: some View {
        if canConfigure {
            ItemRow(title: t("settingsMore.whoCanUse"), onOpen: { onOpen(.access) })
        }
        if canConfigure && offersOwnSettings {
            RowDivider()
            ItemRow(title: t("settingsMore.numberIdentityTitle"), onOpen: { onOpen(.identity) })
            RowDivider()
            ItemRow(title: t("settingsMore.numberHoursTitle"), onOpen: { onOpen(.hours) })
        }
        if let sources, number.status == NumberStatus.active {
            if canConfigure { RowDivider() }
            ItemRow(
                title: t("settings.numberSourceTitle"),
                value: sources.source(ofNumber: number.id)?.name ?? t("settings.leadSourceNotTracked"),
                onOpen: { onOpen(.source) }
            )
        }
        if canRelease {
            if canConfigure { RowDivider() }
            ItemRow(
                title: t(
                    number.source == hostedSource
                        ? "settingsMore.hostedRemoveTexting" : "settingsMore.release"
                ),
                onOpen: { onOpen(.release) }
            )
        }
    }

    @ViewBuilder
    private var statusBody: some View {
        if number.status == NumberStatus.active, let health = number.health {
            // #235: a carrier is filtering this line.
            Text(t("settingsMore.numberUnreliable"))
                .font(.golos(15))
            ReadOnlyLine(numberHealthCopy(health, appLocale))
        } else if number.status == NumberStatus.suspended {
            // #523: before the ring ceiling, because on hold is the one fact that
            // matters.
            ReadOnlyLine(
                suspendedNumberNote(subscriptionStatus, canManageBilling: canManageBilling, locale: appLocale)
            )
                .fixedSize(horizontal: false, vertical: true)
        } else if let ceiling = ringCeilingLine(number, locale: appLocale) {
            // #366: a crew bigger than one call can ring. Shown to EVERY
            // member, because the person who most needs it is the tech wondering
            // why their phone rings less than a colleague's.
            ReadOnlyLine(ceiling)
        }
    }
}

// MARK: - Release (owner-only, type-the-number confirmation)

private struct ReleaseNumberSheet: View {
    let scope: SettingsScope
    let number: PhoneNumberSummary
    let onReleased: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var typed = ""
    @State private var pending = false
    @State private var error: String?
    // #537 audit: whoever holds this number after its 30 days receives the texts
    // this business's customers send it. Typing the number guards against a slip; it
    // is no guard at all against somebody who is not the owner.
    @State private var proof: HandoverProof?
    @State private var codeRejected = false

    @Environment(\.appLocale) private var appLocale

    private var display: String { formatPhone(number.number_e164) }

    /// A landline stays with its own carrier: releasing it only takes texting off.
    private var isLandline: Bool { number.source == hostedSource }

    private var matches: Bool {
        let expected = (number.number_e164 ?? "").filter(\.isNumber)
        let typedDigits = typed.filter(\.isNumber)
        return !expected.isEmpty && (typedDigits == expected || "1\(typedDigits)" == expected)
    }

    var body: some View {
        ConfirmSheet(
            title: AppStrings.translate(
                appLocale,
                isLandline ? "settingsMore.hostedRemoveTitle" : "settingsMore.releaseTitle",
                ["number": onOneLine(display)]
            ),
            message: AppStrings.translate(
                appLocale, isLandline ? "settingsMore.hostedRemoveBody" : "settingsMore.releaseBody"
            ),
            confirmLabel: AppStrings.translate(
                appLocale, isLandline ? "settingsMore.hostedRemoveTexting" : "settingsMore.releaseConfirm"
            ),
            destructive: true,
            pending: pending,
            error: error,
            confirmEnabled: matches,
            dismissLabel: AppStrings.translate(
                appLocale, isLandline ? "settingsMore.hostedKeepTexting" : "settingsMore.keepNumber"
            ),
            onConfirm: { attempt(nil) },
            onDismiss: { onDismiss() }
        ) {
            TextField(
                AppStrings.translate(
                    appLocale, "settingsMore.typeToConfirm", ["text": display]
                ),
                text: $typed
            )
                .textFieldStyle(.roundedBorder)
                .keyboardType(.phonePad)
                .disabled(pending)
                .padding(.top, 10)
        }
        // #537 audit: the proof the server asks for before the number is released.
        // A sheet over this one — presented from inside the presented view, so
        // it stacks rather than fighting it for the screen.
        .sheet(item: $proof) { pendingProof in
            HandoverProofSheet(
                kind: pendingProof.kind,
                pending: pending,
                rejected: codeRejected,
                onConfirm: { code in attempt(code) },
                onResend: { resendCode(pendingProof) },
                onDismiss: {
                    proof = nil
                    codeRejected = false
                }
            )
        }
    }

    /// One attempt. The number is closed over, so a retry releases the same one.
    private func attempt(_ code: String?) {
        pending = true
        error = nil
        let companyId = scope.companyId
        let repo = scope.repo
        let numberId = number.id
        let done = AppStrings.translate(
            appLocale,
            isLandline ? "settingsMore.hostedTextingRemoved" : "settingsMore.numberReleased",
            ["number": display]
        )
        Task {
            // The kind is carried FORWARD from the demand we are answering, not left at
            // the default. This screen rebuilds its proof on every press — the other two
            // hand the held one back — and the funnel now reads the kind to decide who
            // checks the six digits. Rebuilt as `.email`, a stale-factor code goes to us
            // where nothing reads it: the sheet says "that code didn't work" to a correct
            // code, and only the NEXT press works, because by then the refusal has stored
            // the real kind. One wrong answer and one wasted round trip that puts a live
            // single-use code in one of our own request bodies.
            let request = HandoverProof(
                action: "release_number", label: done, kind: proof?.kind ?? .email
            ) { digits in
                _ = try await repo.releaseNumber(companyId, numberId: numberId, code: digits)
            }
            let outcome = await attemptHandover(
                scope: scope, proof: request, code: code, alreadyOpen: proof != nil
            )
            switch outcome {
            case .done:
                proof = nil
                codeRejected = false
                scope.showMessage(done)
                onReleased()

            case let .needsCode(kind, refused):
                codeRejected = refused
                proof = request.with(kind: kind)

            case let .failed(message):
                proof = nil
                error = message
            }
            pending = false
        }
    }

    private func resendCode(_ pendingProof: HandoverProof) {
        Task {
            try? await scope.repo.requestHandoverCode(
                scope.companyId, action: pendingProof.action
            )
            // Said either way. Whether an address exists is not ours to leak.
            scope.showMessage(AppStrings.translate(appLocale, "settingsMore.codeSent"))
        }
    }
}

// MARK: - #106 access sheet

private enum AccessMode: CaseIterable {
    case everyone
    case membersView
    case admins
    case users

    init(_ access: NumberAccess) {
        switch access.access {
        case NumberAccessKind.everyone: self = .everyone
        case NumberAccessKind.role: self = access.role == MemberRole.admin ? .admins : .membersView
        default: self = .users
        }
    }

    /// The catalogue key for this option's name.
    ///
    /// A KEY rather than the sentence, because an enum outside a view has no
    /// locale to read. It doubles as the stable `ForEach` id the list needs —
    /// which is what the English used to be, and would have started changing
    /// under the reader the moment it became translated.
    var labelKey: String {
        switch self {
        case .everyone: "settingsMore.accessEveryone"
        case .membersView: "settingsMore.accessMembersView"
        case .admins: "settingsMore.accessAdmins"
        case .users: "settingsMore.accessUsers"
        }
    }

    var detailKey: String {
        switch self {
        case .everyone: "settingsMore.accessEveryoneDetail"
        case .membersView: "settingsMore.accessMembersViewDetail"
        case .admins: "settingsMore.accessAdminsDetail"
        case .users: "settingsMore.accessUsersDetail"
        }
    }
}

private struct NumberAccessSheet: View {
    let scope: SettingsScope
    let number: PhoneNumberSummary
    let onDismiss: @MainActor () -> Void

    @State private var loaded: LoadState<[Member]> = .loading
    @State private var saved: NumberAccess?
    /// Whoever was given a level of their own from the Team page.
    @State private var differs = ""
    @State private var retryKey = 0
    @State private var mode: AccessMode = .everyone
    @State private var level = NumberAccessLevel.text
    @State private var pickedUserIds: Set<String> = []
    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var display: String {
        number.number_e164.map(formatPhone)
            ?? AppStrings.translate(appLocale, "settingsMore.thisNumber")
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text(AppStrings.translate(appLocale, "settingsMore.adminsAlwaysUse"))
                        .font(.golos(13))
                        .foregroundStyle(.secondary)
                    Spacer().frame(height: 8)
                    switch loaded {
                    case .loading:
                        ProgressView()
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 20)
                    case .failed(let message):
                        LoadError(message: message, variant: .inline) { retryKey += 1 }
                    case .ready(let members):
                        modeOptions
                        if mode == .users {
                            Spacer().frame(height: 8)
                            userPicker(members)
                        }
                    }
                    InlineError(error)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
            }
            .navigationTitle(
                AppStrings.translate(
                    appLocale, "settingsMore.whoCanUseNumber", ["number": display]
                )
            )
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(AppStrings.translate(appLocale, "common.cancel")) { onDismiss() }
                        .disabled(pending)
                }
                SheetMainAction {
                    Button(
                        AppStrings.translate(
                            appLocale,
                            pending ? "common.saving" : "common.save"
                        )
                    ) { save() }
                        .disabled(!isReady || pending)
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(pending)
        .task(id: "\(number.id)|\(retryKey)") {
            loaded = .loading
            do {
                let access = try await scope.repo.numberAccess(scope.companyId, numberId: number.id)
                let active = try await scope.repo.members(scope.companyId).data.filter { $0.deactivated_at == nil }
                let members = active.filter { $0.role == MemberRole.member }
                let chosen = Set(access.people.map(\.user_id))
                let teammate = AppStrings.translate(appLocale, "settingsMore.teammate")
                differs = active.filter { chosen.contains($0.user_id) }
                    .map { $0.display_name.isBlank ? teammate : $0.display_name }
                    .joined(separator: ", ")
                saved = access
                mode = AccessMode(access)
                level = access.level ?? NumberAccessLevel.text
                pickedUserIds = Set(access.user_ids)
                loaded = .ready(members)
            } catch {
                loaded = .failed(error.userMessage)
            }
        }
    }

    private var isReady: Bool {
        if case .ready = loaded { return true }
        return false
    }

    private var modeOptions: some View {
        ChoiceCards(
            options: AccessMode.allCases.map {
                ChoiceOption(
                    $0,
                    title: AppStrings.translate(appLocale, $0.labelKey),
                    detail: detail($0)
                )
            },
            selected: mode,
            enabled: !pending,
            onSelect: { mode = $0 }
        )
    }

    private func detail(_ option: AccessMode) -> String {
        let hint = AppStrings.translate(appLocale, option.detailKey)
        guard let saved, option != .users, option == AccessMode(saved), !differs.isEmpty else { return hint }
        return hint + " " + AppStrings.translate(appLocale, "settingsMore.numberAccessDiffers", ["names": differs])
    }

    private func isSaved(_ picked: [String]) -> Bool {
        guard let saved, mode == AccessMode(saved) else { return false }
        return mode != .users || (level == saved.level && Set(picked) == Set(saved.user_ids))
    }

    @ViewBuilder
    private func userPicker(_ members: [Member]) -> some View {
        if members.isEmpty {
            Text(AppStrings.translate(appLocale, "settingsMore.noMembersToPick"))
                .font(.golos(13))
                .foregroundStyle(.secondary)
        } else {
            ForEach(members, id: \.id) { member in
                let checked = pickedUserIds.contains(member.user_id)
                Button {
                    if checked {
                        pickedUserIds.remove(member.user_id)
                    } else {
                        pickedUserIds.insert(member.user_id)
                    }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: checked ? "checkmark.square.fill" : "square")
                            .foregroundStyle(checked ? BrandColor.olive : Color.secondary)
                        Text(
                            member.display_name.isBlank
                                ? AppStrings.translate(appLocale, "settingsMore.teammate")
                                : member.display_name
                        )
                            .font(.golos(15))
                            .foregroundStyle(Color.primary)
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 4)
                }
                .buttonStyle(.plain)
                .disabled(pending)
            }
            Spacer().frame(height: 6)
            ChoiceCards(
                options: [
                    ChoiceOption(NumberAccessLevel.text, title: AppStrings.translate(appLocale, "settingsMore.levelText")),
                    ChoiceOption(NumberAccessLevel.note, title: AppStrings.translate(appLocale, "settingsMore.levelNote")),
                ],
                selected: level,
                enabled: !pending,
                onSelect: { level = $0 }
            )
        }
    }

    private func save() {
        guard case .ready(let members) = loaded else { return }
        // Stale/deactivated selections are silently dropped (web parity).
        let activeMemberIds = Set(members.map(\.user_id))
        let picked = Array(pickedUserIds.intersection(activeMemberIds))
        if mode == .users && picked.isEmpty {
            error = AppStrings.translate(appLocale, "settingsMore.pickAtLeastOne")
            return
        }
        // Saving who it already was would undo what was chosen for somebody on their own.
        if isSaved(picked) {
            onDismiss()
            return
        }
        pending = true
        error = nil
        let body = accessBody(mode: mode, level: level, pickedUserIds: picked)
        Task {
            do {
                _ = try await scope.repo.setNumberAccess(scope.companyId, numberId: number.id, body: body)
                scope.showMessage(
                    AppStrings.translate(
                        appLocale, "settingsMore.accessUpdated", ["number": display]
                    )
                )
                onDismiss()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}

private func accessBody(mode: AccessMode, level: String, pickedUserIds: [String]) -> JSONValue {
    switch mode {
    case .everyone:
        return .object(["access": .string(NumberAccessKind.everyone)])
    case .membersView:
        return .object([
            "access": .string(NumberAccessKind.role),
            "role": .string(MemberRole.member),
            "level": .string(NumberAccessLevel.note),
        ])
    case .admins:
        // Admins always have full access; the level is moot — send 'text'.
        return .object([
            "access": .string(NumberAccessKind.role),
            "role": .string(MemberRole.admin),
            "level": .string(NumberAccessLevel.text),
        ])
    case .users:
        return .object([
            "access": .string(NumberAccessKind.users),
            "user_ids": .array(pickedUserIds.map { .string($0) }),
            "level": .string(level),
        ])
    }
}

// MARK: - Add a number (buy) + remediation

/// The three ways to get another number. A transfer and a landline need a number
/// the plan already includes, so they are offered only while one is free: the
/// server refuses them otherwise, and that came after a long form. Same as
/// apps/web/src/components/settings/add-number-card.tsx.
private struct AddNumberCard: View {
    private enum Way: String, Identifiable {
        case new, transfer, landline

        var id: String { rawValue }
    }

    let scope: SettingsScope
    let company: CompanyView
    let numbersInUse: Int
    let onOpenPlans: @MainActor () -> Void
    let onChanged: @MainActor () -> Void

    @State private var open: Way?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if let facts = planFacts(company.plan, company.billedIn, locale: appLocale) {
            let hasFreeNumber = numbersInUse < facts.numbers
            if hasFreeNumber || company.billing_writes_enabled {
                card(hasFreeNumber: hasFreeNumber)
            }
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func card(hasFreeNumber: Bool) -> some View {
        let blockedReason = hasFreeNumber ? nil : extraNumberBlockedReason(
            plan: company.plan,
            numbersInUse: numbersInUse,
            country: company.country,
            usTextingEnabled: company.us_texting_enabled,
            billingCurrency: company.billing_currency,
            locale: appLocale
        )
        let extraPrice = hasFreeNumber
            ? nil : extraNumberMonthly(company.plan, audience: company.billedIn, locale: appLocale)
        return SettingsCard(title: t("settingsMore.addNumber"), anchor: "add-number") {
            if blockedReason == nil {
                wayRow(
                    .new, t("settingsMore.addNumberNew"),
                    extraPrice.map { t("settingsMore.addNumberNewPrice", ["price": $0]) }
                        ?? t("settingsMore.addNumberNewIncluded")
                )
                RowDivider()
            }
            if hasFreeNumber {
                SettingsRowAnchor(anchor: "port-number") {
                    wayRow(.transfer, t("settingsMore.bringNumber"), t("settingsMore.addNumberBringNote"))
                }
                RowDivider()
                SettingsRowAnchor(anchor: "text-enable") {
                    wayRow(.landline, t("settingsMore.addNumberLandline"), t("settingsMore.addNumberLandlineNote"))
                }
            } else {
                noFreeNumber(blockedReason)
            }
        }
        .sheet(item: $open) { way in form(way, extraPrice: extraPrice) }
    }

    private func wayRow(_ way: Way, _ title: String, _ note: String) -> some View {
        ItemRow(title: title, detail: TimedText(visible: note, spoken: note), onOpen: { open = way })
    }

    @ViewBuilder
    private func noFreeNumber(_ blockedReason: String?) -> some View {
        ReadOnlyLine(
            blockedReason.map { t("settingsMore.addNumberAllInUse", ["reason": $0]) }
                ?? t("settingsMore.addNumberNeedsRoom")
        )
        .fixedSize(horizontal: false, vertical: true)
        .padding(.top, blockedReason == nil ? 12 : 0)
        if company.plan == "starter" {
            Button(t("settingsMore.seePlans")) { onOpenPlans() }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .padding(.top, 10)
        }
    }

    @ViewBuilder
    private func form(_ way: Way, extraPrice: String?) -> some View {
        switch way {
        case .new:
            NewNumberSheet(scope: scope, company: company, extraPrice: extraPrice) {
                open = nil
                onChanged()
            } onDismiss: {
                open = nil
            }
        case .transfer:
            StartPortSheet(scope: scope, company: company) {
                open = nil
                onChanged()
            } onDismiss: {
                open = nil
            }
        case .landline:
            StartTextEnableSheet(scope: scope) {
                open = nil
                onChanged()
            } onDismiss: {
                open = nil
            }
        }
    }
}

private struct NewNumberSheet: View {
    let scope: SettingsScope
    let company: CompanyView
    /// What the number adds to the bill each month, or nil for one the plan includes.
    let extraPrice: String?
    let onAdded: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    /// One key per time this opens, kept across retries.
    @State private var idempotencyKey = UUID().uuidString
    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        NumberPickerSheet(
            scope: scope,
            country: company.country,
            initialAreaCode: company.requested_area_code.isEmpty ? nil : company.requested_area_code,
            title: AppStrings.translate(appLocale, "settingsMore.chooseNumber"),
            note: extraPrice.map {
                AppStrings.translate(appLocale, "settingsMore.addNumberPaidNote", ["price": $0])
            },
            pending: pending,
            error: error,
            onDismiss: {
                if !pending { onDismiss() }
            },
            onPick: provision
        )
    }

    private func provision(_ number: NumberPick) {
        pending = true
        error = nil
        let key = idempotencyKey
        Task {
            do {
                _ = try await scope.repo.provisionNumber(scope.companyId, idempotencyKey: key, number: number)
                scope.showMessage(
                    AppStrings.translate(appLocale, "settingsMore.numberBeingSetUp")
                )
                onAdded()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}

private struct RemediateNumberSheet: View {
    let scope: SettingsScope
    let number: PhoneNumberSummary
    let onDone: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        NumberPickerSheet(
            scope: scope,
            country: number.country,
            initialAreaCode: number.requested_area_code,
            title: AppStrings.translate(appLocale, "settingsMore.chooseNumberFinish"),
            pending: pending,
            error: error,
            onDismiss: {
                if !pending { onDismiss() }
            },
            onPick: remediate
        )
    }

    private func remediate(_ pick: NumberPick) {
        pending = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.remediateNumber(scope.companyId, numberId: number.id, number: pick)
                scope.showMessage(
                    AppStrings.translate(appLocale, "settingsMore.setupRestarted")
                )
                onDone()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}

/// #235 — what a degraded number is told to its owner.
///
/// Ported 1:1 from web's `number-health-notice.tsx` and Android's
/// `numberHealthCopy`, because a crew with two devices must not read two
/// different accounts of the same problem.
///
/// It never says "spam" or "flagged": we know delivery fell, we do not know
/// which vendor labelled it or whether one did, and naming a cause we have not
/// established would be a guess dressed as a diagnosis. It also promises no
/// self-serve fix — remediation is registry paperwork that takes days.
///
/// `locale` is the reader's, defaulted to nil — the English table — the rule
/// this app uses for copy that lives outside a View.
func numberHealthCopy(_ health: NumberHealth, _ locale: String? = nil) -> String {
    let opening: String
    if let rate = health.delivery_rate {
        opening = AppStrings.translate(
            locale,
            "settingsMore.numberHealthRate",
            ["percent": String(Int((rate * 100).rounded()))]
        )
    } else {
        opening = AppStrings.translate(locale, "settingsMore.numberHealthNoRate")
    }
    return opening + " " + AppStrings.translate(locale, "settingsMore.numberHealthCause")
}

/**
 #286 — what this member cannot reach, and why.

 Hand-port of `apps/web/src/components/settings/my-access-card.tsx` and
 `NumbersSection.kt`'s card.

 Only the RESTRICTED rows: the numbers they can fully use are the cards above
 this one, and repeating them would make this a second copy of that list rather
 than an answer to the question the reader actually has.

 Renders nothing for anybody who reaches everything — every owner and admin,
 and most members. A panel reassuring somebody about a problem they do not have
 is furniture, and furniture is not read.
 */
private struct MyAccessCard: View {
    let scope: SettingsScope

    @State private var rows: [NumberAccessExplanation] = []

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if let note = numberAccessSelfNote(rows, locale: appLocale) {
            SettingsCard(
                title: AppStrings.translate(appLocale, "settingsMore.whatYouReach"), anchor: "my-access",
                description: AppStrings.translate(
                    appLocale, "settingsMore.whatYouReachDesc"
                )
            ) {
                Text(note).font(.golos(16))
                ForEach(rows.sortedForOwner().filter { $0.level != "text" }) { row in
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 10) {
                            CopyablePhoneNumber(
                                number: row.number_e164,
                                label: row.number_e164.map(formatPhone)
                                    ?? AppStrings.translate(
                                        appLocale, "settingsMore.aNumber"
                                    )
                            )
                                .font(.golos(16))
                            Text(numberAccessLevelLabel(row.level, locale: appLocale))
                                .font(.golos(13))
                                .foregroundStyle(.secondary)
                        }
                        Text(numberAccessReason(
                            row.decided_by, row.principal, isSelf: true, locale: appLocale
                        ))
                            .font(.golos(13))
                            .foregroundStyle(.secondary)
                    }
                    .padding(.top, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .task { await load() }
        } else {
            // Nothing to explain — but the read still has to happen once, or
            // the card could never appear for the member who does need it.
            Color.clear.frame(height: 0).task { await load() }
        }
    }

    private func load() async {
        // A read that fails hides the card rather than showing an error about
        // a screen the member did not ask for.
        rows = (try? await scope.repo.myNumberAccess(scope.companyId).numbers) ?? []
    }
}
