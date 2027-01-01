import SwiftUI

/// #496/#314 — the two-factor wall, and the way through it.
///
/// #496 is the reason it exists at all: "I am able to login without any 2fa
/// codes even though 2fa is enabled." GoTrue signs a password login in at
/// `aal1` and expects the APPLICATION to ask for the code; nothing in it
/// refuses the session on its own, and before this nothing on any client
/// asked. So "two-factor is on" meant a factor existed and a password still
/// opened everything.
///
/// One screen with two states rather than two screens, because the question is
/// one question — "prove your second factor" — and the answer only differs in
/// whether they have one yet:
///
///   * ENROLLED (#496) — use their passkey, or enter the code from the app.
///   * NOT ENROLLED (#314) — the WORKSPACE requires a factor and this person
///     has none, so the first step is getting one. Never shipped to the phones
///     when #314 landed, which meant an iOS user in an enforcing workspace met
///     a bare "Couldn't load your workspace." — a lockout with no explanation
///     and no route out.
///
/// The design constraint is not friction, it is LOCKOUT: an authenticator
/// lives on a phone, and this IS the phone. Somebody who lost or replaced it
/// must see the way out without hunting, so the recovery path is on screen
/// rather than behind a menu — and it says plainly what it costs, because
/// burning a code REMOVES the factor rather than letting them past it once.
@MainActor
struct MfaGateView: View {
    let graph: AppGraph
    /// True when the WORKSPACE demands a factor this person does not have.
    let enrolmentRequired: Bool
    let onSatisfied: () -> Void
    let onSignOut: () -> Void

    private struct IssuedCodes: Identifiable {
        let id = UUID()
        let codes: [String]
    }

    private enum Step: Hashable {
        case loading
        case loadFailed
        /// Has a passkey: one touch.
        case passkey(factorId: String)
        /// Has an authenticator app: ask for the six digits.
        case challenge
        /// Has none and the workspace insists. Setting one up may ask for an emailed code first.
        case start
        case enrol(factorId: String, uri: String, secret: String)
        /// The authenticator is gone. Burning a code turns the factor OFF.
        case recovery
    }

    /// Where they went from the first step.
    @State private var laterStep: Step?
    /// What they can prove it with. Nil until we know.
    @State private var factors: SecondFactors?
    @State private var didLoadFail = false
    @State private var code = ""
    @State private var busy = false
    @State private var error: String?
    @State private var issuedCodes: IssuedCodes?
    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale

    private var step: Step {
        if let laterStep { return laterStep }
        if enrolmentRequired { return .start }
        if didLoadFail { return .loadFailed }
        return factors == nil ? .loading : waysIn[0]
    }

    private var repo: SettingsRepository {
        SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
    }

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            content
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(.horizontal, 26)
        .background(BrandColor.canvas.ignoresSafeArea())
        .task(id: enrolmentRequired) {
            laterStep = nil
            await loadFactors()
        }
        .sheet(item: $issuedCodes) { issued in
            RecoveryCodesSheet(codes: issued.codes) {
                issuedCodes = nil
                onSatisfied()
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch step {
        case .loading:
            ProgressView().tint(BrandColor.olive)
        case .loadFailed:
            VStack(spacing: 16) {
                LoadError(message: AppStrings.translate(appLocale, "common.loadFailed"), variant: .card) {
                    Task { await loadFactors() }
                }
                signOutButton
            }
        default:
            form
        }
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title)
                .font(.golos(24, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            Text(blurb)
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 6)

            if case .enrol(_, let uri, let secret) = step {
                Button {
                    // The mobile answer to "scan this QR with this phone": a
                    // code shown ON the device that would have to scan it is
                    // useless, so the URI is handed to whatever authenticator
                    // is installed instead.
                    guard let url = URL(string: uri) else {
                        error = AppStrings.translate(
                            appLocale, "shell.mfaNoAuthenticatorApp"
                        )
                        return
                    }
                    openURL(url)
                } label: {
                    Text(AppStrings.translate(appLocale, "shell.mfaOpenAuthenticator"))
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .padding(.top, 14)
                Text(secret)
                    .font(.caption.monospaced())
                    .foregroundStyle(BrandColor.muted600)
                    .textSelection(.enabled)
                    .padding(.top, 4)
            }

            if step != .start, !isPasskeyStep {
                codeField
                    .padding(.top, 20)
            }

            if let error {
                Text(error)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.destructive)
                    .padding(.top, 6)
            }

            PrimaryButton(
                title: AppStrings.translate(appLocale, primaryActionKey),
                enabled: !busy && (step == .start || isPasskeyStep || !code.trimmingCharacters(in: .whitespaces).isEmpty)
            ) {
                Task { step == .start ? await start() : await submit() }
            }
            .padding(.top, 18)

            // Only offered to somebody who HAS a factor: recovery codes are
            // issued at enrolment, so a person who has not enrolled has none.
            ForEach(otherWaysIn, id: \.self) { other in
                Button {
                    laterStep = other
                    code = ""
                    error = nil
                } label: {
                    Text(AppStrings.translate(appLocale, labelKey(other)))
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(busy)
                .padding(.top, 16)
            }

            // Sign-out stays reachable on every gate in this app (#207): a
            // person who can satisfy neither path must still be able to get out.
            signOutButton
                .padding(.top, 28)
        }
    }

    private var signOutButton: some View {
        Button(action: onSignOut) {
            Text(AppStrings.translate(appLocale, "shell.signOut"))
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
    }

    private var codeField: some View {
        let label = AppStrings.translate(
            appLocale,
            step == .recovery ? "shell.mfaRecoveryCodeLabel" : "shell.mfaSixDigitLabel"
        )
        return VStack(alignment: .leading, spacing: 6) {
            FieldLabel(label)
                .padding(.horizontal, 4)
            Group {
                if step == .recovery {
                    TextField(label, text: $code, prompt: Text(verbatim: ""))
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                } else {
                    TextField(label, text: $code, prompt: Text(verbatim: ""))
                        // The OS offers the code straight from the SMS/keychain
                        // prompt with this, so the common path is one tap.
                        .textContentType(.oneTimeCode)
                        .keyboardType(.numberPad)
                }
            }
            .font(.golos(14))
            .foregroundStyle(BrandColor.ink)
            .disabled(busy)
            .padding(.horizontal, 15)
            .padding(.vertical, 13)
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .edge(RoundedRectangle(cornerRadius: 16, style: .continuous), BrandColor.insetDeep, lineWidth: 1.5)
        }
    }

    // MARK: - Copy

    private var isEnrolStep: Bool {
        if case .enrol = step { return true }
        return false
    }

    private var isPasskeyStep: Bool {
        if case .passkey = step { return true }
        return false
    }

    /// Every way in this person has, the easiest first.
    private var waysIn: [Step] {
        [factors?.passkey.map { .passkey(factorId: $0) }, factors?.code.map { _ in .challenge }, .recovery]
            .compactMap(\.self)
    }

    /// One other way at a time: after the last comes the first again. Somebody who typed
    /// nothing yet may have left the passkey by mistake, so the code names both.
    private var otherWaysIn: [Step] {
        let ways = waysIn
        guard let here = ways.firstIndex(of: step) else { return [] }
        let next = ways[(here + 1) % ways.count]
        return ways.filter { $0 != step && (step == .challenge || $0 == next) }
    }

    private func labelKey(_ other: Step) -> String {
        switch other {
        case .passkey: "shell.mfaUsePasskey"
        case .challenge: isPasskeyStep ? "shell.mfaUseCode" : "shell.mfaHaveItAfterAll"
        default: isPasskeyStep ? "shell.mfaRecoveryTitle" : "shell.mfaNoAuthenticator"
        }
    }

    private var title: String {
        if step == .start || isEnrolStep {
            return AppStrings.translate(appLocale, "shell.mfaEnrolTitle")
        }
        if isPasskeyStep {
            return AppStrings.translate(appLocale, "shell.mfaPasskeyTitle")
        }
        return AppStrings.translate(
            appLocale,
            step == .recovery ? "shell.mfaRecoveryTitle" : "shell.mfaChallengeTitle"
        )
    }

    private var blurb: String {
        if step == .start { return AppStrings.translate(appLocale, "shell.mfaEnrolWhy") }
        if isEnrolStep {
            return AppStrings.translate(appLocale, "shell.mfaEnrolBody")
        }
        if isPasskeyStep {
            return AppStrings.translate(appLocale, "shell.mfaPasskeyBody")
        }
        return AppStrings.translate(
            appLocale,
            step == .recovery ? "shell.mfaRecoveryBody" : "shell.mfaChallengeBody"
        )
    }

    /// The one filled button, which says what comes next.
    private var primaryActionKey: String {
        if step == .start { return "shell.mfaSetupAction" }
        if busy { return "shell.mfaChecking" }
        if isPasskeyStep { return "shell.mfaUsePasskey" }
        return step == .recovery ? "shell.mfaUseThisCode" : "shell.mfaContinue"
    }

    // MARK: - Work

    private func loadFactors() async {
        guard !enrolmentRequired else { return }
        didLoadFail = false
        do {
            factors = try await repo.secondFactors()
        } catch is CancellationError {
            // The next look starts afresh.
        } catch {
            didLoadFail = true
        }
    }

    private func start() async {
        guard !busy else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await repo.proveBeforeChange(graph.prefs.activeCompanyId)
            let token = try await repo.freshAccessToken(locale: appLocale)
            let enrolment = try await SettingsAuthClient().enrollTotp(
                accessToken: token,
                // NOT translated: this is the label the member's authenticator
                // app shows beside the code, and it is the product's name.
                friendlyName: "Loonext",
                locale: appLocale
            )
            laterStep = .enrol(
                factorId: enrolment.factorId,
                uri: enrolment.uri,
                secret: enrolment.secret
            )
        } catch {
            self.error = (error as? ApiError)?.userMessage(appLocale)
                ?? AppStrings.translate(appLocale, "shell.mfaSetupFailed")
        }
    }

    private func submit() async {
        guard !busy else { return }
        busy = true
        error = nil
        defer { busy = false }

        if step == .recovery {
            do {
                _ = try await repo.recoverWithCode(code.trimmingCharacters(in: .whitespaces))
                // The factor is gone, so this session no longer needs lifting.
                // Settings will show two-factor as off, which is the honest
                // state and the prompt to set it up again.
                code = ""
                onSatisfied()
            } catch {
                self.error = AppStrings.translate(appLocale, "shell.mfaCodeInvalid")
            }
            return
        }

        if case .passkey(let factorId) = step {
            do {
                try await repo.proveWithPasskey(factorId: factorId)
                onSatisfied()
            } catch {
                self.error = AppStrings.translate(appLocale, "shell.mfaPasskeyFailed")
            }
            return
        }

        do {
            var enrolling: String?
            if case .enrol(let id, _, _) = step { enrolling = id }
            // Without the newer session the app keeps presenting the old aal1 token and the
            // gate never opens.
            try await handoverReproveFactor(graph: graph, repo: repo, code: code, only: enrolling)
            // Codes are issued only after the factor is verified: a set handed
            // out before the app is proven working would be recovery for a lock
            // that was never fitted.
            var issued: RecoveryCodes?
            if enrolling != nil { issued = try? await repo.issueRecoveryCodes(graph.prefs.activeCompanyId) }
            code = ""
            if let issued {
                issuedCodes = IssuedCodes(codes: issued.all)
            } else {
                onSatisfied()
            }
        } catch {
            // One message for every failure mode: telling a wrong code apart
            // from an expired one helps an attacker more than the person
            // holding the phone, who tries the next one either way.
            self.error = AppStrings.translate(appLocale, "shell.mfaCodeMismatch")
        }
    }
}
