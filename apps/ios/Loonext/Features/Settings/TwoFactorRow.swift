import AuthenticationServices
import SwiftUI

/// The two kinds of second step. The same rules as `packages/shared/src/mfa-factors.ts`,
/// which `PasskeyEnrolmentTests` holds these to.
let factorPasskey = "webauthn"
let factorAuthenticator = "totp"

/// Says which kinds are on. A kind this app doesn't know still reads as "two-factor is on",
/// so nobody who is protected is told they aren't.
func mfaSummaryKey(_ factorTypes: [String?]) -> String {
    let passkey = factorTypes.contains(factorPasskey)
    let authenticator = factorTypes.contains(factorAuthenticator)
    switch (passkey, authenticator) {
    case (true, true): return "settingsMore.tfaBothOn"
    case (true, false): return "settingsMore.tfaPasskeyOn"
    case (false, true): return "settingsMore.tfaAuthenticatorOn"
    case (false, false): return "settingsMore.tfaOn"
    }
}

/// The kinds still missing. Empty for somebody with none, who is offered both to start with.
func missingFactorTypes(_ factorTypes: [String?]) -> [String] {
    guard !factorTypes.isEmpty else { return [] }
    return [factorPasskey, factorAuthenticator].filter { !factorTypes.contains($0) }
}

/// The one sheet that is open. The next takes the place of the one before it.
private enum TwoFactorSheet: Identifiable {
    case choices
    case turnOff
    case verify(factorId: String, secret: String, uri: String)
    case codes([String])

    var id: String {
        switch self {
        case .choices: "choices"
        case .turnOff: "turnOff"
        case .verify: "verify"
        case .codes: "codes"
        }
    }
}

/// Setting up two-factor, seeing what is on, and turning it off.
@MainActor
struct TwoFactorRow: View {
    let scope: SettingsScope

    @State private var state: LoadState<MfaState> = .loading
    @State private var refreshKey = 0
    @State private var step: TwoFactorSheet?
    @State private var code = ""
    @State private var busy = false
    @State private var actionError: String?
    /// False until the web address says this app may use passkeys for it.
    @State private var passkeysAvailable = false

    private let authClient = SettingsAuthClient()

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            switch state {
            case .loading:
                ItemRow(title: t("settingsMore.twoFactorTitle"))
            case .failed(let message):
                ItemRow(title: t("settingsMore.twoFactorTitle"))
                LoadError(message: message, variant: .inline) { refreshKey += 1 }
            case .ready(let mfa):
                row(mfa)
            }
            // A sheet that is open says what went wrong itself.
            if step == nil { ErrorLine(error: actionError) }
        }
        .task(id: "\(scope.me.user_id)|\(refreshKey)|\(ProofDesk.shared.recoveries)") {
            if case .ready = state {} else { state = .loading }
            do {
                state = .ready(try await scope.repo.mfa())
            } catch is CancellationError {
                return
            } catch {
                if case .ready = state {
                    scope.showMessage(error.userMessage(appLocale))
                } else {
                    state = .failed(error.userMessage(appLocale))
                }
            }
        }
        .task { passkeysAvailable = await Passkeys.isDomainAssociated() }
        .sheet(item: $step) { current in
            switch current {
            case .choices:
                choices
            case .turnOff:
                turnOffSheet
            case .verify(let factorId, let secret, let uri):
                verifySheet(factorId: factorId, secret: secret, uri: uri)
            case .codes(let codes):
                RecoveryCodesSheet(codes: codes) {
                    step = nil
                    refreshKey += 1
                    scope.showMessage(t("settingsMore.twoFactorOn"))
                }
            }
        }
    }

    // MARK: - The row and what it opens

    private func row(_ mfa: MfaState) -> some View {
        // With none left, a lost phone locks its owner out, so the row says it.
        let noCodesLeft = mfa.isEnrolled && mfa.codesRemaining == 0
        let warning = t("settingsMore.noRecoveryCodesLeft")
        return ItemRow(
            title: t("settingsMore.twoFactorTitle"),
            detail: noCodesLeft ? TimedText(visible: warning, spoken: warning) : nil,
            value: t(mfa.isEnrolled ? "account.on" : "account.off"),
            onOpen: {
                actionError = nil
                step = .choices
            },
            sign: {
                if noCodesLeft {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.scaled(IconSize.small, weight: .regular))
                        .foregroundStyle(BrandColor.overdueAmber)
                        .accessibilityHidden(true)
                }
            }
        )
    }

    @ViewBuilder
    private var choices: some View {
        if case .ready(let mfa) = state {
            TwoFactorChoices(
                mfa: mfa,
                passkeysAvailable: passkeysAvailable,
                busy: busy,
                error: actionError,
                onPasskey: { beginPasskey() },
                onAuthenticator: { beginEnrolment() },
                onNewCodes: { issueCodes() },
                onTurnOff: {
                    actionError = nil
                    step = .turnOff
                }
            )
        }
    }

    // MARK: - Sheets

    private var turnOffSheet: some View {
        ConfirmSheet(
            title: t("settingsMore.turnOffTwoFactorTitle"),
            message: t("settingsMore.turnOffTwoFactorBody"),
            confirmLabel: t("settingsMore.turnItOff"),
            destructive: true,
            pending: busy,
            error: actionError,
            onConfirm: { turnOff() },
            onDismiss: {
                step = nil
                actionError = nil
            }
        )
    }

    private func verifySheet(factorId: String, secret: String, uri: String) -> some View {
        ConfirmSheet(
            title: t("settingsMore.addToAuthenticator"),
            message: t("settingsMore.addToAuthenticatorBody"),
            confirmLabel: t("settingsMore.turnItOn"),
            pending: busy,
            error: actionError,
            confirmEnabled: code.filter(\.isNumber).count >= 6,
            onConfirm: { verify(factorId: factorId) },
            onDismiss: {
                step = nil
                code = ""
                actionError = nil
            },
            extra: {
                VStack(alignment: .leading, spacing: 10) {
                    if let url = URL(string: uri) {
                        // A phone can't scan a QR code on its own screen.
                        Link(t("settingsMore.openAuthenticator"), destination: url)
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                    }
                    ReadOnlyLine(t("settingsMore.orEnterKey"))
                    Text(secret)
                        .font(.system(.footnote, design: .monospaced))
                        .foregroundStyle(BrandColor.ink)
                        .textSelection(.enabled)
                    Button(t("settingsMore.copyKey")) { UIPasteboard.general.string = secret }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                    TextField(t("settingsMore.sixDigitCode"), text: $code)
                        .keyboardType(.numberPad)
                        .textContentType(.oneTimeCode)
                        .textFieldStyle(.roundedBorder)
                }
                .padding(.top, 12)
            }
        )
    }

    // MARK: - Actions

    private func beginEnrolment() {
        busy = true
        actionError = nil
        // Shown inside the person's own authenticator app.
        let factorName = t("settingsMore.tfaFactorName")
        let reader = appLocale
        Task {
            do {
                try await scope.repo.proveBeforeChange(scope.companyId)
                let token = try await scope.repo.freshAccessToken()
                let enrolment = try await authClient.enrollTotp(
                    accessToken: token,
                    friendlyName: factorName,
                    locale: reader
                )
                step = .verify(
                    factorId: enrolment.factorId,
                    secret: enrolment.secret,
                    uri: enrolment.uri
                )
            } catch {
                actionError = error.userMessage
            }
            busy = false
        }
    }

    /// The recovery codes come last, once the passkey works. Without them a lost phone
    /// would lock its owner out.
    private func beginPasskey() {
        busy = true
        actionError = nil
        let factorName = t("settingsMore.tfaPasskeyFactorName")
        let failedMessage = t("settingsMore.tfaPasskeyFailed")
        let reader = appLocale
        Task {
            var enrolledFactorId: String?
            do {
                try await scope.repo.proveBeforeChange(scope.companyId)
                let token = try await scope.repo.freshAccessToken()
                let factorId = try await authClient.enrollWebauthn(
                    accessToken: token,
                    friendlyName: factorName,
                    locale: reader
                )
                enrolledFactorId = factorId
                let challenge = try await authClient.challengeWebauthn(
                    accessToken: token,
                    factorId: factorId,
                    rpId: Passkeys.relyingPartyId,
                    step: .create,
                    locale: reader
                )
                guard let options = Passkeys.creationOptions(
                    fromJson: challenge.optionsJson
                ) else {
                    throw ApiError(
                        code: ApiErrorCode.network,
                        message: failedMessage,
                        httpStatus: 0
                    )
                }

                let authorization = try await PasskeyEnrolment().createCredential(
                    rpId: Passkeys.relyingPartyId,
                    options: options
                )
                guard let authorization else {
                    // They changed their mind, so the half-made passkey is removed.
                    try? await authClient.unenrollFactor(
                        accessToken: token, factorId: factorId
                    )
                    busy = false
                    return
                }
                guard
                    let registration = authorization.credential
                        as? ASAuthorizationPlatformPublicKeyCredentialRegistration,
                    let attestation = registration.rawAttestationObject,
                    let responseJson = Passkeys.registrationResponseJson(
                        credentialId: registration.credentialID,
                        clientDataJson: registration.rawClientDataJSON,
                        attestationObject: attestation
                    )
                else {
                    throw ApiError(
                        code: ApiErrorCode.network,
                        message: failedMessage,
                        httpStatus: 0
                    )
                }

                let session = try await authClient.verifyWebauthn(
                    accessToken: token,
                    factorId: factorId,
                    challengeId: challenge.challengeId,
                    rpId: Passkeys.relyingPartyId,
                    step: .create,
                    responseJson: responseJson
                )
                // A workspace that requires two-factor lets this phone in with the new session.
                scope.graph.sessionStore.save(session.session)
                try await finishEnrolment()
            } catch {
                actionError = error.userMessage
                if let enrolledFactorId,
                   let token = try? await scope.repo.freshAccessToken() {
                    try? await authClient.unenrollFactor(
                        accessToken: token, factorId: enrolledFactorId
                    )
                }
            }
            busy = false
        }
    }

    private func verify(factorId: String) {
        busy = true
        actionError = nil
        Task {
            do {
                let token = try await scope.repo.freshAccessToken()
                let challenge = try await authClient.challengeFactor(
                    accessToken: token, factorId: factorId
                )
                // A workspace that requires two-factor lets this phone in with the new session.
                let next = try await authClient.verifyFactor(
                    accessToken: token,
                    factorId: factorId,
                    challengeId: challenge,
                    code: code.filter(\.isNumber)
                )
                scope.graph.sessionStore.save(next.session)
                try await finishEnrolment()
                code = ""
            } catch {
                actionError = t("settingsMore.codeDidNotMatch")
            }
            busy = false
        }
    }

    /// Somebody who has recovery codes already keeps them, because a new set would quietly
    /// end the one they saved.
    private func finishEnrolment() async throws {
        if try await scope.repo.mfa().codesRemaining > 0 {
            step = nil
            refreshKey += 1
            scope.showMessage(t("settingsMore.tfaBothOn"))
            return
        }
        let issued = try await scope.repo.issueRecoveryCodes(scope.companyId)
        step = .codes(issued.all)
    }

    private func issueCodes() {
        busy = true
        actionError = nil
        Task {
            do {
                let issued = try await scope.repo.issueRecoveryCodes(scope.companyId)
                step = .codes(issued.all)
            } catch {
                actionError = error.userMessage
            }
            busy = false
        }
    }

    private func turnOff() {
        busy = true
        actionError = nil
        Task {
            do {
                try await scope.repo.turnOffTwoFactor(scope.companyId)
                step = nil
                refreshKey += 1
                scope.showMessage(t("settingsMore.twoFactorOff"))
            } catch {
                actionError = error.userMessage
            }
            busy = false
        }
    }
}

/// These codes are shown once, so this closes only after they are copied.
@MainActor
struct RecoveryCodesSheet: View {
    let codes: [String]
    let onSaved: @MainActor () -> Void

    @State private var copied = false
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        ConfirmSheet(
            title: t("settingsMore.saveRecoveryCodes"),
            message: t("settingsMore.saveRecoveryCodesBody"),
            confirmLabel: t("settingsMore.savedThem"),
            // People skip this step and need the codes months later.
            confirmEnabled: copied,
            dismissLabel: "",
            onConfirm: onSaved,
            onDismiss: {},
            extra: {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(codes, id: \.self) { entry in
                        Text(entry)
                            .font(.system(.footnote, design: .monospaced))
                            .foregroundStyle(BrandColor.ink)
                    }
                    Button(copied ? t("settingsMore.copied") : t("settingsMore.copyAllCodes")) {
                        UIPasteboard.general.string = codes.joined(separator: "\n")
                        copied = true
                    }
                    .buttonStyle(.secondary)
                    .padding(.top, 6)
                }
                .padding(.top, 12)
            }
        )
    }
}

/// What pressing the row opens: the kinds somebody can turn on, or what is on and what to
/// do about it.
@MainActor
struct TwoFactorChoices: View {
    let mfa: MfaState
    let passkeysAvailable: Bool
    var busy = false
    var error: String?
    let onPasskey: @MainActor () -> Void
    let onAuthenticator: @MainActor () -> Void
    let onNewCodes: @MainActor () -> Void
    let onTurnOff: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        if mfa.isEnrolled {
            turnedOn
        } else {
            turnedOff
        }
    }

    private var turnedOff: some View {
        SettingSheet(title: t("settingsMore.twoFactorTitle"), message: t("account.twoFactorHint")) {
            Group {
                // The passkey leads where this phone can use one.
                if passkeysAvailable {
                    let hint = t("account.passkeyHint")
                    ItemRow(
                        title: t("settingsMore.tfaUsePasskey"),
                        detail: TimedText(visible: hint, spoken: hint),
                        onOpen: onPasskey
                    )
                    RowDivider()
                }
                ItemRow(title: t("settingsMore.tfaUseAuthenticator"), onOpen: onAuthenticator)
            }
            .disabled(busy)
            ErrorLine(error: error)
        }
    }

    private var turnedOn: some View {
        let types = mfa.allFactors.map(\.type)
        let missing = missingFactorTypes(types)
        let left = codesLeft(mfa.codesRemaining)
        return SettingSheet(title: t("settingsMore.twoFactorTitle"), message: t(mfaSummaryKey(types))) {
            Group {
                if missing.contains(factorPasskey), passkeysAvailable {
                    ItemRow(title: t("settingsMore.tfaAddPasskey"), onOpen: onPasskey)
                    RowDivider()
                }
                if missing.contains(factorAuthenticator) {
                    ItemRow(title: t("settingsMore.tfaAddAuthenticator"), onOpen: onAuthenticator)
                    RowDivider()
                }
                ItemRow(
                    title: t("settingsMore.newRecoveryCodes"),
                    detail: TimedText(visible: left, spoken: left),
                    onOpen: onNewCodes
                )
                RowDivider()
                ItemRow(title: t("settingsMore.turnOff"), onOpen: onTurnOff)
            }
            .disabled(busy)
            ErrorLine(error: error)
        }
    }

    private func codesLeft(_ count: Int) -> String {
        switch count {
        case 0: t("settingsMore.noRecoveryCodesLeft")
        case 1: t("settingsMore.oneRecoveryCodeLeft")
        default: t("settingsMore.recoveryCodesLeft", ["count": String(count)])
        }
    }
}
