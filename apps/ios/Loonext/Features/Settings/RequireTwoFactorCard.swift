import SwiftUI

/// The owner requires two-factor for the whole team. Turning it on only asks how long the
/// team gets. Turning it off lowers everyone's protection, so the server wants a code first.
@MainActor
struct RequireTwoFactorCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onChanged: @MainActor () -> Void

    private static let relaxAction = "relax_mfa"
    private static let recommendedGrace = 14
    private static let noGrace = 0

    /// What the server answered to the last change, until the company is read again.
    @State private var saved: WorkspaceMfa?
    @State private var isChoosingDeadline = false
    @State private var graceDays = Self.recommendedGrace
    @State private var proof: HandoverProof?
    @State private var codeRejected = false
    @State private var isBusy = false
    @State private var problem: String?

    @Environment(\.appLocale) private var appLocale

    private var isRequired: Bool {
        if let saved { return saved.required == true }
        return company.mfa_required_at != nil
    }

    private var graceUntil: String? {
        if let saved { return saved.grace_until }
        return company.mfa_grace_until
    }

    var body: some View {
        SettingsCard(title: t("settingsMore.securityTitle"), anchor: "require-two-factor") {
            LabeledToggleRow(
                label: t("settingsMore.requireTwoFactor"),
                supporting: policyNote,
                isOn: isRequired,
                enabled: !isBusy
            ) { isOn in
                problem = nil
                if isOn {
                    isChoosingDeadline = true
                } else {
                    relax(
                        HandoverProof(action: Self.relaxAction, label: "") { code in
                            changed(
                                try await scope.repo.setWorkspaceMfa(
                                    scope.companyId, required: false, code: code
                                )
                            )
                        },
                        code: nil
                    )
                }
            }
            if !isChoosingDeadline, let problem { InlineError(problem) }
        }
        .onChange(of: company.mfa_required_at) { _, _ in saved = nil }
        .sheet(isPresented: $isChoosingDeadline) { deadlineSheet }
        .sheet(item: $proof) { pending in
            HandoverProofSheet(
                kind: pending.kind,
                pending: isBusy,
                rejected: codeRejected,
                onConfirm: { relax(pending, code: $0) },
                onResend: { resendCode(pending) },
                onDismiss: {
                    proof = nil
                    codeRejected = false
                }
            )
        }
    }

    /// What the switch means right now: why to turn it on, when it starts, and who is ready.
    private var policyNote: String {
        guard isRequired else { return t("settingsMore.requireTwoFactorOff") }
        var note = t("settingsMore.twoFactorInForce")
        if let deadline = parseWireTimestamp(graceUntil), deadline > Date() {
            let day = TimestampFormat.calendarDate(
                graceUntil,
                locale: appLocale,
                timeZone: TimeZone(identifier: company.timezone) ?? .current
            )
            note = t("settingsMore.twoFactorRequiredFrom", ["when": day])
        }
        guard let team = company.mfa_setup?.team else { return note }
        let ready = t(
            "settingsMore.twoFactorTeamReady",
            ["enrolled": String(team.enrolled), "total": String(team.total)]
        )
        return "\(note) \(ready)"
    }

    private var lockoutWarning: String {
        let warning = t("settingsMore.graceNoneWarning")
        guard company.mfa_setup?.enrolled == false else { return warning }
        return "\(warning) \(t("settingsMore.graceNoneYou"))"
    }

    private var deadlineSheet: some View {
        ConfirmSheet(
            title: t("settingsMore.requireTwoFactorTitle"),
            message: t("settingsMore.requireTwoFactorBody"),
            confirmLabel: t("settingsMore.requireTwoFactorConfirm"),
            pending: isBusy,
            error: problem,
            onConfirm: require,
            onDismiss: {
                isChoosingDeadline = false
                problem = nil
            }
        ) {
            VStack(alignment: .leading, spacing: 6) {
                Text(t("settingsMore.graceLabel"))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                SelectField(
                    options: [7, Self.recommendedGrace, 30].map {
                        SelectOption($0, title: t("settingsMore.graceDays", ["count": String($0)]))
                    } + [SelectOption(Self.noGrace, title: t("settingsMore.graceNone"))],
                    selected: graceDays,
                    label: t("settingsMore.graceLabel"),
                    enabled: !isBusy,
                    onSelect: { graceDays = $0 }
                )
                if graceDays == Self.noGrace {
                    Text(lockoutWarning)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.destructive)
                }
            }
            .padding(.top, 10)
        }
    }

    private func changed(_ next: WorkspaceMfa) {
        saved = next
        isChoosingDeadline = false
        proof = nil
        codeRejected = false
        Haptics.confirm()
        onChanged()
    }

    private func require() {
        isBusy = true
        problem = nil
        Task {
            do {
                changed(
                    try await scope.repo.setWorkspaceMfa(
                        scope.companyId, required: true, graceDays: graceDays
                    )
                )
            } catch {
                problem = error.userMessage
            }
            isBusy = false
        }
    }

    private func relax(_ pending: HandoverProof, code: String?) {
        isBusy = true
        problem = nil
        Task {
            let outcome = await attemptHandover(
                scope: scope, proof: pending, code: code, alreadyOpen: proof != nil
            )
            switch outcome {
            case .done:
                break
            case let .needsCode(kind, refused):
                codeRejected = refused
                proof = pending.with(kind: kind)
            case let .failed(message):
                proof = nil
                codeRejected = false
                problem = message
            }
            isBusy = false
        }
    }

    private func resendCode(_ pending: HandoverProof) {
        Task {
            try? await scope.repo.requestHandoverCode(scope.companyId, action: pending.action)
            // Said either way. Whether an address exists is not ours to leak.
            scope.showMessage(t("settingsMore.codeSent"))
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
