import AuthenticationServices
import Observation
import SwiftUI

private let emailCodeLength = 6

/// One password-path attempt, kept whole so the SAME call can be retried
/// with a fresh single-use captcha token (#166).
enum PasswordAuthAction: Equatable {
    case signIn(email: String, password: String)
    case signUp(name: String, email: String, password: String)
    case sendCode(EmailCodeType, email: String, again: Bool)
    case verifyCode(EmailCodeType, email: String, code: String)

    /// The code this emails, on the first time of asking. Refused for asking
    /// twice in a minute, that earlier code still works.
    var firstCode: EmailCodeType? {
        switch self {
        case .signUp: .signUp
        case .sendCode(let type, email: _, again: false): type
        default: nil
        }
    }
}

/// The signed-out surface's state: busy/error, the code from the email, and the
/// #166 captcha-retry machine. Session appearance is observed
/// upstream (Root) — success needs no callback.
///
/// Captcha machine: every password path first runs WITHOUT a token; when
/// Supabase answers with its captcha gate, the attempt parks in
/// `pendingAction`, the Turnstile bridge sheet opens, and the token it mints
/// retries the SAME call. Tokens are single-use — a rejected retry never
/// loops; the next tap re-mints from scratch.
@MainActor
@Observable
final class AuthViewModel {
    private(set) var busy = false
    private(set) var error: String?
    /// A code is in their email, so the screen asks for it.
    private(set) var codeSent: EmailCodeType?
    /// They asked for another one and it went out.
    private(set) var isCodeResent = false
    private(set) var isCodeRefused = false
    private(set) var resendInSeconds = 0
    private var resendCountdown: Task<Void, Never>?

    /// What one screen was told doesn't follow somebody to the next one.
    func resetScreenState() {
        resendCountdown?.cancel()
        resendCountdown = nil
        resendInSeconds = 0
        codeSent = nil
        isCodeResent = false
        isCodeRefused = false
        error = nil
    }

    /// Turnstile bridge sheet visibility (settable: the sheet binding writes
    /// false on swipe-down).
    var captchaVisible = false
    /// What the sheet minted, used once it has closed.
    private var captchaToken: String?

    /// The attempt waiting on a captcha token.
    private var pendingAction: PasswordAuthAction?

    /// Raw SIWA nonce for the in-flight Apple request — its SHA-256 hex rides
    /// in the request; the raw value goes to Supabase for the exchange.
    private var appleRawNonce = ""

    private let authManager: AuthManager
    /// GoTrue refuses a second email to the same address sooner than this.
    private let resendWaitSeconds: Int

    init(authManager: AuthManager, resendWaitSeconds: Int = 60) {
        self.authManager = authManager
        self.resendWaitSeconds = resendWaitSeconds
    }

    /// #228: the language for the four sentences this model writes itself.
    ///
    /// Read from the store rather than taken from the environment, because
    /// nothing here is a view — and because at the front door the answer is the
    /// PHONE's language anyway: there is no session yet, so there is no member
    /// setting to prefer over it.
    private var locale: String { UiLocaleStore.shared.resolved }

    // MARK: - Password paths (captcha-aware)

    func signIn(email: String, password: String) {
        start(.signIn(email: normalized(email), password: password))
    }

    func signUp(name: String, email: String, password: String) {
        start(.signUp(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
            email: normalized(email),
            password: password
        ))
    }

    func sendReset(email: String) {
        start(.sendCode(.recovery, email: normalized(email), again: false))
    }

    func resendCode(_ type: EmailCodeType, email: String) {
        guard resendInSeconds == 0 else { return }
        start(.sendCode(type, email: normalized(email), again: true))
    }

    func verifyCode(_ type: EmailCodeType, email: String, code: String) {
        start(.verifyCode(type, email: normalized(email), code: code))
    }

    private func onCodeSent(_ type: EmailCodeType, again: Bool) {
        codeSent = type
        isCodeResent = again
        resendCountdown?.cancel()
        // Counted against the clock, because iOS pauses the app while they read their email.
        let resendAt = Date().addingTimeInterval(TimeInterval(resendWaitSeconds))
        resendInSeconds = resendWaitSeconds
        resendCountdown = Task { [weak self] in
            while let self, self.resendInSeconds > 0 {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { return }
                self.resendInSeconds = max(0, Int(resendAt.timeIntervalSinceNow.rounded(.up)))
            }
        }
    }

    /// Token from the captcha sheet (nil = canceled).
    func captchaAnswered(_ token: String?) {
        captchaToken = token
        captchaVisible = false
    }

    /// The retry waits until the sheet has closed, because it can need another one:
    /// signing in with an unconfirmed email goes on to send a code.
    func captchaClosed() {
        let token = captchaToken
        captchaToken = nil
        guard let action = pendingAction else { return }
        pendingAction = nil
        guard let token else {
            busy = false // user closed the check — calm, no error line
            return
        }
        perform(action, captchaToken: token)
    }

    private func start(_ action: PasswordAuthAction) {
        guard !busy else { return }
        perform(action, captchaToken: nil)
    }

    private func perform(_ action: PasswordAuthAction, captchaToken: String?) {
        busy = true
        error = nil
        isCodeRefused = false
        Task { [self] in
            do {
                try await execute(action, captchaToken: captchaToken)
                busy = false
            } catch let failure where SupabaseAuth.isCaptchaRejection(failure) {
                if captchaToken == nil {
                    // Supabase wants a captcha: mint one on the bridge page,
                    // then retry the SAME call. busy stays true — the sheet
                    // owns the screen until it resolves.
                    pendingAction = action
                    captchaVisible = true
                } else {
                    // The minted token was rejected (expired or consumed —
                    // they're single-use). The next tap re-mints from scratch.
                    busy = false
                    error = AppStrings.translate(locale, "shell.authCaptchaRejected")
                }
            } catch let failure {
                refused(action, by: failure)
            }
        }
    }

    private func refused(_ action: PasswordAuthAction, by failure: Error) {
        let code = (failure as? ApiError)?.code
        if case .signIn(let email, _) = action, code == "email_not_confirmed" {
            // They signed up and left before typing the code.
            perform(.sendCode(.signUp, email: email, again: false), captchaToken: nil)
            return
        }
        busy = false
        if code == "over_email_send_rate_limit", let sentEarlier = action.firstCode {
            onCodeSent(sentEarlier, again: false)
            return
        }
        isCodeRefused = code == "otp_expired"
        let message = failure.userMessage
        error = message.isEmpty ? fallbackMessage(for: action) : message
    }

    private func execute(_ action: PasswordAuthAction, captchaToken: String?) async throws {
        switch action {
        case .signIn(let email, let password):
            try await authManager.signIn(
                email: email,
                password: password,
                captchaToken: captchaToken
            )
        case .signUp(let name, let email, let password):
            let signedIn = try await authManager.signUp(
                email: email,
                password: password,
                displayName: name,
                captchaToken: captchaToken,
                locale: locale
            )
            if !signedIn { onCodeSent(.signUp, again: false) }
        case .sendCode(let type, let email, let again):
            switch type {
            case .signUp:
                try await authManager.resendSignupConfirmation(email: email, captchaToken: captchaToken)
            case .recovery:
                try await authManager.sendPasswordReset(email: email, captchaToken: captchaToken)
            }
            onCodeSent(type, again: again)
        case .verifyCode(let type, let email, let code):
            try await authManager.verifyEmailCode(type, email: email, code: code)
        }
    }

    private func fallbackMessage(for action: PasswordAuthAction) -> String {
        switch action {
        case .signIn, .verifyCode: AppStrings.translate(locale, "shell.authSignInFailed")
        case .signUp: AppStrings.translate(locale, "shell.authSignUpFailed")
        case .sendCode: AppStrings.translate(locale, "shell.authCodeNotSent")
        }
    }

    private func normalized(_ email: String) -> String {
        email.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // MARK: - Providers (#166)

    func signInWithGoogle() {
        guard !busy else { return }
        busy = true
        error = nil
        Task { [self] in
            do {
                // false = the user closed the sheet (calm no-op); on success
                // the session appears in the store and Root routes away.
                _ = try await authManager.signInWithGoogle()
                busy = false
            } catch let failure {
                busy = false
                error = failure.userMessage
            }
        }
    }

    /// SignInWithAppleButton.onRequest — mint a fresh nonce per attempt.
    func prepareAppleRequest(_ request: ASAuthorizationAppleIDRequest) {
        appleRawNonce = SiwaNonce.random()
        AppleSignIn.configure(request, rawNonce: appleRawNonce)
    }

    /// SignInWithAppleButton.onCompletion.
    func completeApple(_ result: Result<ASAuthorization, Error>) {
        let credential: AppleSignIn.Credential?
        do {
            credential = try AppleSignIn.credential(from: result, locale: locale)
        } catch let failure {
            error = failure.userMessage
            return
        }
        guard let credential else { return } // user canceled — silent no-op
        let rawNonce = appleRawNonce
        busy = true
        error = nil
        Task { [self] in
            do {
                try await authManager.signInWithApple(
                    idToken: credential.idToken,
                    rawNonce: rawNonce,
                    fullName: credential.fullName
                )
                busy = false
            } catch let failure {
                busy = false
                error = failure.userMessage
            }
        }
    }
}

enum AuthScreen: Equatable {
    case login
    case signUp
    case forgot
    case code(EmailCodeType)
}

/// The signed-out surface: login / signup / forgot-password, one calm column.
@MainActor
struct AuthFlow: View {
    @State private var model: AuthViewModel
    @State private var screen: AuthScreen
    /// Leaving the code screen goes back to the form that asked for the code.
    @State private var codeOpenedFrom: AuthScreen = .login
    // Held here so the forms share them: nobody types their email twice.
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""

    /// `startingAt` exists so the #238 accessibility audit can open each screen
    /// directly; the app itself always begins at sign in.
    init(
        authManager: AuthManager,
        startingAt screen: AuthScreen = .login,
        email: String = ""
    ) {
        _model = State(initialValue: AuthViewModel(authManager: authManager))
        _screen = State(initialValue: screen)
        _email = State(initialValue: email)
    }

    var body: some View {
        AuthColumn {
            switch screen {
            case .login:
                LoginForm(
                    model: model,
                    email: $email,
                    password: $password,
                    onForgot: { show(.forgot) },
                    onSignUp: { show(.signUp) }
                )
            case .signUp:
                SignUpForm(
                    model: model,
                    name: $name,
                    email: $email,
                    password: $password,
                    onLogin: { show(.login) }
                )
            case .forgot:
                ForgotForm(model: model, email: $email, onLogin: { show(.login) })
            case .code(let type):
                CodeForm(
                    model: model,
                    type: type,
                    email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                    onBack: { show(codeOpenedFrom) }
                )
            }
        }
        .onChange(of: model.codeSent) { _, type in
            guard let type else { return }
            if screen != .code(type) { codeOpenedFrom = screen }
            screen = .code(type)
        }
        .sheet(
            isPresented: $model.captchaVisible,
            onDismiss: { model.captchaClosed() }
        ) {
            CaptchaSheet { token in model.captchaAnswered(token) }
        }
    }

    private func show(_ next: AuthScreen) {
        guard !model.busy else { return }
        model.resetScreenState()
        // The code screen goes back to a form still filled in.
        if case .code = screen {} else { password = "" }
        screen = next
    }
}

/// The column every signed-out screen sits in.
struct AuthColumn<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Wordmark()
                    .padding(.bottom, 24)
                content
            }
            .frame(maxWidth: 440, alignment: .leading)
            .padding(.horizontal, 24)
            .padding(.top, 64)
            .padding(.bottom, 32)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(BrandColor.canvas.ignoresSafeArea())
    }
}

/// The brand wordmark (#206, brand/README.md): 'Loonext' in Golos SemiBold
/// with the SECOND o in the accent — olive on light, lime on dark (that's
/// BrandColor.olive's adaptive pair). Always exactly the second o, always
/// text spans, never an image.
private struct Wordmark: View {
    /// #228: the product's own name, which is the same word in every language.
    ///
    /// A constant rather than a catalogue key: an entry saying "Loonext" in both
    /// columns is an invitation for somebody to translate it one day, and the
    /// rule on all three clients is that product names are never translated. It
    /// is a value rather than a literal in the modifier only so the hardcoded-
    /// string ledger does not have to carry a permanent entry for it.
    private static let name = "Loonext"

    var body: some View {
        (
            Text("Lo").foregroundStyle(BrandColor.ink)
                + Text("o").foregroundStyle(BrandColor.olive)
                + Text("next").foregroundStyle(BrandColor.ink)
        )
        .font(.golos(20, weight: .semibold))
        .kerning(-0.4)
        .accessibilityLabel(Self.name)
    }
}

/// Bricolage display heading + one muted sub-line (specs 10–12).
struct AuthHeadline: View {
    let title: String
    var sub: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.display(28))
                .kerning(-0.3)
                .foregroundStyle(BrandColor.ink)
                .fixedSize(horizontal: false, vertical: true)
            if let sub {
                Text(sub)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.bottom, 22)
    }
}

/// Quiet text link (olive by default) — forgot/switch-screen affordances.
struct LinkButton: View {
    let title: String
    var tint: Color = BrandColor.olive
    let action: @MainActor () -> Void

    init(_ title: String, tint: Color = BrandColor.olive, action: @escaping @MainActor () -> Void) {
        self.title = title
        self.tint = tint
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.golos(12.5, weight: .semibold))
                .foregroundStyle(tint)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// SSO stacked above the email form (mirrors the web login §1.7): Apple's
/// required native button first, then Google, then a quiet "or" rule.
@MainActor
private struct SsoButtons: View {
    let model: AuthViewModel
    let appleLabel: SignInWithAppleButton.Label

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 10) {
            SignInWithAppleButton(appleLabel) { request in
                model.prepareAppleRequest(request)
            } onCompletion: { result in
                model.completeApple(result)
            }
            .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
            .frame(height: 46)
            .clipShape(Capsule())
            .disabled(model.busy)

            Button {
                model.signInWithGoogle()
            } label: {
                Text(AppStrings.translate(appLocale, "shell.authContinueGoogle"))
                    .font(.golos(13.5, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 13)
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .background(BrandColor.paper, in: Capsule())
            // #218: in Paper & Olive LIGHT mode `paper` (#FDFDF9) and `canvas`
            // (#F3F3EE) are nearly identical, so a bare paper fill vanishes
            // against the auth canvas. A hairline (the same the email fields
            // carry) gives the button an edge that reads in BOTH themes.
            .overlay(Capsule().strokeBorder(BrandColor.insetDeep, lineWidth: 1.5))
            .disabled(model.busy)

            HStack(spacing: 10) {
                Rectangle().fill(BrandColor.insetDeep).frame(height: 1)
                Text(AppStrings.translate(appLocale, "shell.authOr"))
                    .font(.golos(11, weight: .semibold))
                    .foregroundStyle(BrandColor.muted300)
                Rectangle().fill(BrandColor.insetDeep).frame(height: 1)
            }
            .padding(.vertical, 4)
        }
    }
}

@MainActor
private struct LoginForm: View {
    let model: AuthViewModel
    @Binding var email: String
    @Binding var password: String
    let onForgot: @MainActor () -> Void
    let onSignUp: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 12) {
            AuthHeadline(
                title: AppStrings.translate(appLocale, "shell.authLoginTitle"),
                sub: AppStrings.translate(appLocale, "shell.authLoginSub")
            )
            SsoButtons(model: model, appleLabel: .signIn)
            AuthField(
                AppStrings.translate(appLocale, "shell.authEmail"),
                text: $email,
                kind: .email
            )
            AuthField(
                AppStrings.translate(appLocale, "shell.authPassword"),
                text: $password,
                kind: .password
            )
            LinkButton(
                AppStrings.translate(appLocale, "shell.authInvitePassword"),
                action: onForgot
            )
            ErrorLine(error: model.error)
            PrimaryButton(
                title: AppStrings.translate(
                    appLocale,
                    model.busy ? "shell.authSigningIn" : "shell.authSignIn"
                ),
                enabled: !model.busy && !email.isBlank && !password.isBlank
            ) {
                model.signIn(email: email, password: password)
            }
            LinkButton(
                AppStrings.translate(appLocale, "shell.authForgot"),
                tint: BrandColor.muted500,
                action: onForgot
            )
            .padding(.top, 6)
            LinkButton(
                AppStrings.translate(appLocale, "shell.authNewHere"),
                tint: BrandColor.ink,
                action: onSignUp
            )
            .padding(.top, 10)
        }
        .frame(maxWidth: .infinity)
    }
}

@MainActor
private struct SignUpForm: View {
    let model: AuthViewModel
    @Binding var name: String
    @Binding var email: String
    @Binding var password: String
    let onLogin: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 12) {
            AuthHeadline(
                title: AppStrings.translate(appLocale, "shell.authSignUpTitle"),
                sub: AppStrings.translate(appLocale, "shell.authSignUpSub")
            )
            SsoButtons(model: model, appleLabel: .signUp)
            AuthField(
                AppStrings.translate(appLocale, "shell.authName"),
                text: $name,
                kind: .name
            )
            AuthField(
                AppStrings.translate(appLocale, "shell.authEmail"),
                text: $email,
                kind: .email
            )
            VStack(alignment: .leading, spacing: 5) {
                AuthField(
                    AppStrings.translate(appLocale, "shell.authPassword"),
                    text: $password,
                    kind: .newPassword
                )
                Text(AppStrings.translate(appLocale, "shell.authPasswordHint"))
                    .font(.golos(10.5))
                    .foregroundStyle(BrandColor.muted300)
                    .padding(.horizontal, 4)
            }
            ErrorLine(error: model.error)
            PrimaryButton(
                title: AppStrings.translate(
                    appLocale,
                    model.busy ? "shell.authCreating" : "shell.authCreateAccount"
                ),
                enabled: !model.busy && !name.isBlank && !email.isBlank && password.count >= 8
            ) {
                model.signUp(name: name, email: email, password: password)
            }
            LinkButton(
                AppStrings.translate(appLocale, "shell.authHaveAccount"),
                tint: BrandColor.ink,
                action: onLogin
            )
            .padding(.top, 10)
        }
        .frame(maxWidth: .infinity)
    }
}

@MainActor
private struct ForgotForm: View {
    let model: AuthViewModel
    @Binding var email: String
    let onLogin: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 12) {
            AuthHeadline(
                title: AppStrings.translate(appLocale, "shell.authResetTitle"),
                sub: AppStrings.translate(appLocale, "shell.authResetSub")
            )
            AuthField(
                AppStrings.translate(appLocale, "shell.authEmail"),
                text: $email,
                kind: .email
            )
            ErrorLine(error: model.error)
            PrimaryButton(
                title: AppStrings.translate(
                    appLocale,
                    model.busy ? "shell.authSending" : "shell.authSendCode"
                ),
                enabled: !model.busy && !email.isBlank
            ) {
                model.sendReset(email: email)
            }
            LinkButton(
                AppStrings.translate(appLocale, "shell.authRemembered"),
                tint: BrandColor.ink,
                action: onLogin
            )
            .padding(.top, 10)
        }
        .frame(maxWidth: .infinity)
    }
}

/// The code we emailed, typed here so nobody has to open a link.
@MainActor
private struct CodeForm: View {
    let model: AuthViewModel
    let type: EmailCodeType
    let email: String
    let onBack: @MainActor () -> Void

    @State private var code = ""
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 12) {
            AuthHeadline(
                title: AppStrings.translate(appLocale, "shell.authCheckEmailTitle"),
                sub: AppStrings.translate(
                    appLocale,
                    type == .signUp ? "shell.authCodeSentTo" : "shell.authResetCodeSentTo",
                    ["email": email]
                )
            )
            AuthField(
                AppStrings.translate(appLocale, "shell.mfaSixDigitLabel"),
                text: $code,
                kind: .code
            )
            ErrorLine(error: model.error)
            PrimaryButton(
                title: AppStrings.translate(
                    appLocale,
                    model.busy ? "shell.mfaChecking" : "shell.mfaContinue"
                ),
                enabled: !model.busy && code.count == emailCodeLength,
                action: submit
            )
            Text(
                AppStrings.translate(
                    appLocale,
                    model.isCodeResent ? "shell.authCodeResent" : "shell.authCodeCheckSpam"
                )
            )
            .font(.golos(12.5))
            .foregroundStyle(BrandColor.muted600)
            .multilineTextAlignment(.center)
            .padding(.top, 6)
            if model.resendInSeconds > 0 {
                Text(
                    AppStrings.translate(
                        appLocale,
                        "shell.authCodeResendIn",
                        ["seconds": String(model.resendInSeconds)]
                    )
                )
                .font(.golos(12.5, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(BrandColor.muted600)
                .frame(minHeight: 44)
            } else {
                LinkButton(AppStrings.translate(appLocale, "shell.authCodeResend")) {
                    model.resendCode(type, email: email)
                }
            }
            LinkButton(
                AppStrings.translate(appLocale, "shell.authUseAnotherEmail"),
                tint: BrandColor.ink,
                action: onBack
            )
        }
        .frame(maxWidth: .infinity)
        .onChange(of: code) { _, typed in
            let digits = String(typed.filter(\.isNumber).prefix(emailCodeLength))
            if digits != typed {
                code = digits
            } else if digits.count == emailCodeLength {
                submit()
            }
        }
        // A refused code leaves an empty box for the next one.
        .onChange(of: model.isCodeRefused) { _, isRefused in
            if isRefused { code = "" }
        }
    }

    private func submit() {
        model.verifyCode(type, email: email, code: code)
    }
}

// MARK: - Form pieces

enum AuthFieldKind {
    case name
    case email
    case password
    case newPassword
    case code
}

struct AuthField: View {
    let title: String
    @Binding var text: String
    let kind: AuthFieldKind

    @FocusState private var isFocused: Bool

    /// The field fills its whole row, so a tap anywhere in the pill lands in it.
    /// Scaled, so a bigger font does not clip inside a fixed height.
    @ScaledMetric(relativeTo: .body) private var fieldHeight: CGFloat = 44

    init(_ title: String, text: Binding<String>, kind: AuthFieldKind) {
        self.title = title
        self._text = text
        self.kind = kind
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            SectionLabel(title)
                .padding(.horizontal, 4)
            Group {
                switch kind {
                case .name:
                    TextField(title, text: $text)
                        .textContentType(.name)
                case .email:
                    TextField(title, text: $text)
                        .textContentType(.emailAddress)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                case .password:
                    SecureField(title, text: $text)
                        .textContentType(.password)
                case .newPassword:
                    SecureField(title, text: $text)
                        .textContentType(.newPassword)
                case .code:
                    TextField(title, text: $text)
                        // iOS offers the code from Mail above the keyboard, so it has to be up.
                        .textContentType(.oneTimeCode)
                        .keyboardType(.numberPad)
                        .focused($isFocused)
                        .onAppear { isFocused = true }
                }
            }
            .font(.golos(14))
            .foregroundStyle(BrandColor.ink)
            .accessibilityLabel(title)
            .frame(height: fieldHeight)
            .padding(.horizontal, 15)
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(BrandColor.insetDeep, lineWidth: 1.5)
            )
        }
    }
}

struct ErrorLine: View {
    let error: String?

    var body: some View {
        if let error {
            Text(error)
                .font(.golos(12))
                .foregroundStyle(BrandColor.destructive)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 2)
        }
    }
}

/// The one filled CTA per screen — the ink pill with the lime arrow circle
/// (Paper & Olive primary-button grammar, specs 10–17).
struct PrimaryButton: View {
    let title: String
    let enabled: Bool
    let action: @MainActor () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Text(title)
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.paper)
                Spacer(minLength: 8)
                ZStack {
                    Circle()
                        .fill(BrandColor.lime)
                        .frame(width: 42, height: 42)
                    Image(systemName: "arrow.right")
                        .font(.scaled(IconSize.standard, weight: .semibold))
                        .foregroundStyle(BrandColor.onLime)
                }
            }
            .padding(.leading, 22)
            .padding(.trailing, 8)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity)
            .background(BrandColor.ink, in: Capsule())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .compositingGroup()
        .opacity(enabled ? 1 : 0.55)
        .padding(.top, 8)
    }
}

// MARK: - Previews

// #180 responsive matrix — the auth column already scrolls and caps at 440;
// fixed frames prove the login form stays reachable at each ratio (nothing
// here touches the network until a button is tapped).

// #218 — both themes must be legible. The signed-out surface has no theme
// picker, so it follows the scheme; these pin light AND dark so a regression
// (a fixed dark surface, a control that blends into the near-identical
// paper/canvas pair) shows in the canvas.
#Preview("Auth · light") {
    AuthFlow(authManager: AppGraph().authManager)
        .preferredColorScheme(.light)
}

#Preview("Auth · dark") {
    AuthFlow(authManager: AppGraph().authManager)
        .preferredColorScheme(.dark)
}

#Preview("Auth · tall phone") {
    AuthFlow(authManager: AppGraph().authManager)
        .frame(width: 390, height: 720)
}

#Preview("Auth · 1:1 square") {
    AuthFlow(authManager: AppGraph().authManager)
        .frame(width: 380, height: 380)
}

#Preview("Auth · iPad width") {
    AuthFlow(authManager: AppGraph().authManager)
        .frame(width: 900, height: 760)
}
