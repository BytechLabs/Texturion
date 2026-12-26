import SwiftUI

/// `source` of a landline that only texts through Loonext.
private let hostedSource = "hosted"

/// Everything the numbers screen shows, loaded together.
private struct NumbersData {
    let numbers: [PhoneNumberSummary]
    let ports: [PortRequest]
    let textEnablements: [TextEnablementOrder]
    let registration: RegistrationDetailPair
}

/// Numbers (#163): the workspace's own numbers first, then whatever is still on
/// its way (transfers, landlines, US registration), then one card to add another.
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
                if inUse.isEmpty && !canAdd {
                    SettingsCard(title: AppStrings.translate(appLocale, "settingsMore.yourNumber")) {
                        ReadOnlyLine(AppStrings.translate(appLocale, "settingsMore.noNumberYet"))
                    }
                }
                ForEach(numbersWithCard(inUse), id: \.id) { number in
                    NumberCard(
                        scope: scope,
                        company: company,
                        number: number,
                        offersOwnSettings: inUse.count > 1 || (number.has_own_settings ?? true),
                        onChanged: refresh
                    )
                }
                ForEach(data.ports.filter { isTransferOpen($0, in: inUse) }, id: \.id) { port in
                    PortCard(scope: scope, port: port, onChanged: refresh)
                }
                ForEach(data.textEnablements.filter { isLandlineOrderOpen($0) }, id: \.id) { order in
                    TextEnableCard(scope: scope, order: order, onChanged: refresh)
                }
                // Directly under the numbers while it is what stops them texting,
                // and out of the way once it is done.
                if isUnfinished {
                    RegistrationBlock(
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
                // #232: gated on the capability the API gates the key with: a card
                // that renders a 403 is a worse answer than no card.
                if MemberRole.has(scope.role, Capability.settingsManage) {
                    WebsiteWidgetCard(
                        scope: scope,
                        company: company,
                        numbers: data.numbers,
                        onCompanyUpdated: { _ in onRefreshCompany() }
                    )
                }
                LeadSourceSettingsCard(scope: scope, numbers: data.numbers)
                if !isUnfinished {
                    RegistrationBlock(
                        scope: scope, company: company, registration: data.registration, onChanged: refresh
                    )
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
        // #215: a socket re-JOIN (missed provisioning/registration/port frames
        // while offline) refetches; Part A does the same on foreground return.
        .task(id: scope.companyId) {
            for await _ in await scope.graph.realtime.reconnected() {
                refreshKey += 1
            }
        }
        .resyncOnForeground { refreshKey += 1 }
    }
}

// MARK: - Per-number card

private struct NumberCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let number: PhoneNumberSummary
    /// Whether to offer this number's own greeting, hours and replies. With one
    /// number they are the workspace's settings a second time.
    let offersOwnSettings: Bool
    let onChanged: @MainActor () -> Void

    @State private var releasing = false
    @State private var managingAccess = false
    @State private var managingIdentity = false
    @State private var managingHours = false
    @State private var choosing = false

    @Environment(\.appLocale) private var appLocale

    private var canManage: Bool { SettingsRoleGate.canManageNumbers(scope.role) }
    private var canRelease: Bool { SettingsRoleGate.canReleaseNumber(scope.role) }
    private var canConfigure: Bool { canManage && number.status == NumberStatus.active }

    /// #523 — may this row be given up, by the one rule all three clients share?
    ///
    /// The reasoning lives on `mayReleaseNumber`, next to the copy it decides.
    /// The short version is that iOS was the only client offering "give it up
    /// for good" to a workspace whose real problem is a declined card, and the
    /// only client with no subscription check on the control at all.
    private var releasable: Bool {
        mayReleaseNumber(
            status: number.status,
            numberE164: number.number_e164,
            subscriptionActive: company.subscriptionActive
        )
    }

    /// #523 — the hold this card may be about, worked out ONCE.
    ///
    /// The confirmation sheet reads it too, and the one thing worse than no
    /// Release button on a held number is a Release button whose sheet describes
    /// a different situation. It is the allowance hold specifically — suspended
    /// while the subscription is live — which is the same split
    /// `mayReleaseNumber` makes, so a sheet that opens is always a sheet whose
    /// paragraph is true.
    private var heldOverAllowance: Bool {
        number.status == NumberStatus.suspended && company.subscriptionActive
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

    var body: some View {
        SettingsCard(title: display, phoneNumber: number.number_e164) {
            if let statusLabel {
                StatusPill(label: AppStrings.translate(appLocale, statusLabel.key), tone: statusLabel.tone)
                    .padding(.bottom, 8)
            }

            statusBody

            if number.status == NumberStatus.active && number.source == hostedSource {
                ReadOnlyLine(AppStrings.translate(appLocale, "settingsMore.addNumberLandlineNote"))
            }

            if canConfigure || (canRelease && releasable) {
                WrappingRows(spacing: 8) {
                    if canConfigure {
                        Button(
                            AppStrings.translate(appLocale, "settingsMore.whoCanUse")
                        ) { managingAccess = true }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                    }
                    if canConfigure && offersOwnSettings {
                        Button(
                            AppStrings.translate(appLocale, "settingsMore.numberIdentityTitle")
                        ) { managingIdentity = true }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                        Button(
                            AppStrings.translate(appLocale, "settingsMore.numberHoursTitle")
                        ) { managingHours = true }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                    }
                    if canRelease && releasable {
                        Button(
                            AppStrings.translate(
                                appLocale,
                                number.source == hostedSource
                                    ? "settingsMore.hostedRemoveTexting" : "settingsMore.release"
                            )
                        ) { releasing = true }
                            .buttonStyle(.secondary(BrandColor.destructive))
                            .controlSize(.small)
                    }
                }
                .padding(.top, 6)
            }
        }
        .sheet(isPresented: $releasing) {
            // `releasable` rather than a bare digits check: the sheet is the
            // thing that performs the release, so it answers to the same rule
            // as the control that opens it. Nothing can present it while the
            // subscription is down, whichever way it was reached.
            if releasable {
                ReleaseNumberSheet(
                    scope: scope,
                    number: number,
                    heldOverAllowance: heldOverAllowance
                ) {
                    releasing = false
                    onChanged()
                } onDismiss: {
                    releasing = false
                }
            }
        }
        .sheet(isPresented: $managingAccess) {
            NumberAccessSheet(scope: scope, number: number) {
                managingAccess = false
            }
        }
        .sheet(isPresented: $managingIdentity) {
            NumberIdentitySheet(scope: scope, number: number) {
                managingIdentity = false
            }
        }
        .sheet(isPresented: $managingHours) {
            NumberHoursSheet(scope: scope, number: number) {
                managingHours = false
            }
        }
        .sheet(isPresented: $choosing) {
            RemediateNumberSheet(scope: scope, number: number) {
                choosing = false
                onChanged()
            } onDismiss: {
                choosing = false
            }
        }
    }

    /// Says something only when the number isn't simply working.
    private var statusLabel: (key: String, tone: PillTone)? {
        switch number.status {
        case NumberStatus.active:
            return nil
        case NumberStatus.suspended:
            return (key: "settingsMore.statusOnHold", tone: .warn)
        case NumberStatus.provisionFailed where needsNumberChoice(number):
            if number.failure_reason == "timeout" {
                return (key: "settingsMore.statusActionNeeded", tone: .warn)
            }
            return (key: "settingsMore.statusFailed", tone: .bad)
        default:
            return (key: "settingsMore.statusSettingUp", tone: .warn)
        }
    }

    @ViewBuilder
    private var statusBody: some View {
        if number.status == NumberStatus.active, let health = number.health {
            // #235: a carrier is filtering this line. Only the confident
            // 'degraded' state exists, because a maybe-degraded warning on a
            // thin sample is how a false alarm becomes a cancellation.
            Text(AppStrings.translate(appLocale, "settingsMore.numberUnreliable"))
                .font(.golos(15))
            Text(numberHealthCopy(health, appLocale))
                .font(.golos(13))
                .foregroundStyle(.secondary)
        } else if number.status == NumberStatus.suspended {
            // #523: this line used to name ONE of the two reasons a number is
            // suspended — "update your payment method" — and since a resubscribe
            // onto a smaller plan started holding the surplus, it is the less
            // likely one. The workspace reading it is paid up. See
            // `suspendedNumberLine` for why it does not guess the other one
            // either.
            //
            // ABOVE THE RING-CEILING ARM, which it used to sit under. This
            // chain is exclusive — whichever arm matches first is the only
            // thing the card says about the row's state — and "nobody is rung
            // on every call" in place of "this line is on hold" answers a
            // question nobody asked while dropping the one fact that matters.
            // Nothing renders differently today: `GET /v1/numbers` resolves
            // `ring_targets` only for rows whose status is `active`
            // (apps/api/src/routes/numbers.ts), so the ceiling is nil for a
            // held row. The order is here so this card does not depend on that
            // staying true.
            // Kept on ONE line through `canManageBilling:`: HeldNumbersTests
            // reads this file raw and asserts the literal
            // `suspendedNumberLine(canManageBilling:`, so a wrap after the
            // paren retires that guard silently.
            Text(suspendedNumberLine(canManageBilling: SettingsRoleGate.canManageBilling(scope.role),
                                     locale: appLocale))
                .font(.golos(13))
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        } else if let ceiling = ringCeilingLine(number, locale: appLocale) {
            // #366: a crew bigger than one call can ring. Shown to EVERY
            // member, not only owners, because the person who most needs it is
            // the tech wondering why their phone rings less than a
            // colleague's — and with the fan-out now rotating per call, the
            // honest thing to say is about the workspace rather than them.
            Text(ceiling)
                .font(.golos(13))
                .foregroundStyle(.secondary)
        } else if number.status == NumberStatus.provisioning {
            Text(provisioningWaitCopy(number.created_at, locale: appLocale))
                .font(.golos(13))
                .foregroundStyle(.secondary)
        } else if number.status == NumberStatus.provisionFailed {
            Text(failedNumberCopy(number, locale: appLocale))
                .font(.golos(13))
                .foregroundStyle(.secondary)
            // #722: and the server's list must offer the remediation.
            if canManage && needsNumberChoice(number) && number.allowed_actions.allows("remediate") {
                Button(AppStrings.translate(appLocale, "settingsMore.chooseNumber")) {
                    choosing = true
                }
                    .buttonStyle(.secondary)
                    .padding(.top, 8)
            }
        }
    }
}

// MARK: - Release (owner-only, type-the-number confirmation)

private struct ReleaseNumberSheet: View {
    let scope: SettingsScope
    let number: PhoneNumberSummary
    /// #523 — this row is held because the plan covers fewer numbers than the
    /// workspace has, decided by the card that opened this sheet. Handed down
    /// rather than re-derived from `status`, which cannot tell that hold from a
    /// past-due suspension and would put the wrong paragraph in front of
    /// somebody whose card was declined.
    let heldOverAllowance: Bool
    let onReleased: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var typed = ""
    @State private var pending = false
    @State private var error: String?
    // #537 audit: permanent, and whoever holds this number next receives the texts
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
                ["number": display]
            ),
            // #523: the ordinary sentence promises a free replacement, which is
            // false for a row on hold.
            message: isLandline
                ? AppStrings.translate(appLocale, "settingsMore.hostedRemoveBody")
                : releaseNumberMessage(heldOverAllowance: heldOverAllowance, locale: appLocale),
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
        // #537 audit: the proof the server asks for before the number is gone for
        // good. A sheet over this one — presented from inside the presented view, so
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
                NumberWayRow(
                    title: t("settingsMore.addNumberNew"),
                    note: extraPrice.map { t("settingsMore.addNumberNewPrice", ["price": $0]) }
                        ?? t("settingsMore.addNumberNewIncluded")
                ) { open = .new }
                RowDivider()
            }
            if hasFreeNumber {
                SettingsRowAnchor(anchor: "port-number") {
                    NumberWayRow(
                        title: t("settingsMore.bringNumber"), note: t("settingsMore.addNumberBringNote")
                    ) { open = .transfer }
                }
                RowDivider()
                SettingsRowAnchor(anchor: "text-enable") {
                    NumberWayRow(
                        title: t("settingsMore.addNumberLandline"), note: t("settingsMore.addNumberLandlineNote")
                    ) { open = .landline }
                }
            } else {
                noFreeNumber(blockedReason)
            }
        }
        .sheet(item: $open) { way in form(way, extraPrice: extraPrice) }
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

private struct NumberWayRow: View {
    let title: String
    let note: String
    let onPress: @MainActor () -> Void

    var body: some View {
        Button {
            onPress()
        } label: {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.golos(15, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                    ReadOnlyLine(note)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted400)
                    .accessibilityHidden(true)
            }
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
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
