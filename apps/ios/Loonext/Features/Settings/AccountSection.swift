import SwiftUI

/// Apple makes the addresses at this domain and forwards them, so nobody can change one.
private let appleRelayDomain = "@privaterelay.appleid.com"

/// Settings, Account: you, how you sign in, your calendar, and how to leave.
@MainActor
struct AccountSectionView: View {
    let scope: SettingsScope
    let workspaceName: String
    let onSignOut: @MainActor () -> Void
    let onChangeOwner: @MainActor () -> Void
    let onCloseWorkspace: @MainActor () -> Void

    var body: some View {
        AccountProfileCard(scope: scope)
        SigningInCard(scope: scope)
        CalendarFeedCard(scope: scope)
        LeavingCard(
            scope: scope,
            workspaceName: workspaceName,
            onSignOut: onSignOut,
            onChangeOwner: onChangeOwner,
            onCloseWorkspace: onCloseWorkspace
        )
    }
}

// MARK: - Profile

private struct AccountProfileCard: View {
    let scope: SettingsScope

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsCard(title: AppStrings.translate(appLocale, "account.profileTitle"), anchor: "display-name") {
            VStack(alignment: .leading, spacing: 12) {
                AccountNameRow(scope: scope)
                RowDivider()
                SettingsRowAnchor(anchor: "your-language") { AccountLanguageRow(scope: scope) }
                RowDivider()
                SettingsRowAnchor(anchor: "theme") { AccountThemeRow(prefs: scope.graph.prefs) }
            }
        }
    }
}

/// The name to send, or nil when there is nothing to save or it is too short or too long.
func nameToSave(_ typed: String, saved: String) -> String? {
    let name = typed.trimmingCharacters(in: .whitespacesAndNewlines)
    return name != saved && (1 ... 80).contains(name.count) ? name : nil
}

private struct AccountNameRow: View {
    let scope: SettingsScope

    @State private var savedName: String
    @State private var name: String
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    init(scope: SettingsScope) {
        self.scope = scope
        _savedName = State(initialValue: scope.me.display_name)
        _name = State(initialValue: scope.me.display_name)
    }

    private var isWrongLength: Bool {
        name.trimmingCharacters(in: .whitespacesAndNewlines) != savedName
            && nameToSave(name, saved: savedName) == nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            TextField(t("account.name"), text: $name, prompt: Text(verbatim: ""))
                .textContentType(.name)
                .submitLabel(.done)
                .onSubmit { save() }
                .fieldBox(t("account.name"))
            if isWrongLength { InlineError(t("settingsMore.nameLength")) }
            ErrorLine(error: error)
            if nameToSave(name, saved: savedName) != nil {
                Button(t(saving ? "common.saving" : "common.save")) { save() }
                    .buttonStyle(.filled)
                    .disabled(saving)
                    .padding(.top, 10)
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func save() {
        guard !saving, let value = nameToSave(name, saved: savedName) else { return }
        error = nil
        saving = true
        Task {
            do {
                try await scope.graph.meApi.updateDisplayName(value)
                savedName = value
                scope.showMessage(t("account.nameSaved"))
                await scope.reloadMe()
            } catch {
                self.error = error.userMessage(appLocale)
            }
            saving = false
        }
    }
}

/// Changes the app's language first, then saves it. True once the server has it. Otherwise
/// the language goes back to what it was.
@MainActor
func saveReadingLanguage(_ locale: String?, api: MeApi, store: UiLocaleStore) async -> Bool {
    let previous = store.userLocale
    store.setUserLocale(locale)
    do {
        try await api.updateLocale(locale)
        return true
    } catch {
        store.setUserLocale(previous)
        return false
    }
}

private struct AccountLanguageRow: View {
    let scope: SettingsScope

    @State private var saving = false
    @State private var failed = false

    @Environment(\.appLocale) private var appLocale

    /// Each language is named in itself, so somebody can find their own.
    private var options: [SelectOption<String?>] {
        [SelectOption<String?>(nil, title: t("account.languageSameAsPhone"))]
            + MessageLocale.all.map { SelectOption<String?>($0, title: MessageLocale.label($0)) }
    }

    var body: some View {
        SettingRow(label: t("account.language")) {
            SelectField(
                options: options,
                // The store changes with the choice. `scope.me` is only read again later.
                selected: UiLocaleStore.shared.userLocale,
                label: t("account.language"),
                enabled: !saving,
                onSelect: { save($0) }
            )
        }
        ErrorLine(error: failed ? t("account.languageFailed") : nil)
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func save(_ locale: String?) {
        guard !saving, locale != UiLocaleStore.shared.userLocale else { return }
        failed = false
        saving = true
        Task {
            let saved = await saveReadingLanguage(
                locale, api: scope.graph.meApi, store: UiLocaleStore.shared
            )
            failed = !saved
            saving = false
        }
    }
}

private struct AccountThemeRow: View {
    @Bindable var prefs: AppPrefs

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(AppStrings.translate(appLocale, "account.theme"))
                .font(.golos(13.5, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                // The control below says this name itself.
                .accessibilityHidden(true)
            ThemeSegmentedControl(theme: $prefs.theme)
        }
    }
}

// MARK: - Signing in

struct SigningInCard: View {
    let scope: SettingsScope

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsCard(title: AppStrings.translate(appLocale, "account.signingInTitle"), anchor: "change-email") {
            VStack(alignment: .leading, spacing: 0) {
                AccountEmailRow(scope: scope)
                RowDivider()
                SettingsRowAnchor(anchor: "change-password") { AccountPasswordRow(scope: scope) }
                RowDivider()
                SettingsRowAnchor(anchor: "two-factor") { TwoFactorRow(scope: scope) }
            }
        }
    }
}

private struct AccountEmailRow: View {
    let scope: SettingsScope

    @State private var editing = false
    @State private var sent = false

    @Environment(\.appLocale) private var appLocale

    private var email: String? {
        guard let value = scope.graph.sessionStore.current()?.email, !value.isEmpty else { return nil }
        return value
    }

    private var isAppleRelay: Bool {
        email?.lowercased().hasSuffix(appleRelayDomain) == true
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ItemRow(
                title: t("account.email"),
                detail: email.map { TimedText(visible: $0, spoken: $0) },
                onOpen: onOpen
            )
            if isAppleRelay {
                ReadOnlyLine(t("settings.emailRelayNote"))
                    .padding(.bottom, 10)
            }
            if sent {
                Text(t("settingsMore.emailConfirmSent"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.ink)
                    .padding(.bottom, 10)
                    .onAppear {
                        AccessibilityNotification.Announcement(t("settingsMore.emailConfirmSent")).post()
                    }
            }
        }
        .sheet(isPresented: $editing) {
            AccountEmailSheet(
                scope: scope,
                onSent: {
                    editing = false
                    sent = true
                },
                onDismiss: { editing = false }
            )
        }
    }

    private var onOpen: (@MainActor () -> Void)? {
        guard !isAppleRelay else { return nil }
        return {
            sent = false
            editing = true
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

private struct AccountEmailSheet: View {
    let scope: SettingsScope
    let onSent: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var newEmail = ""
    @State private var sending = false
    @State private var error: String?
    @FocusState private var isTyping: Bool

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ConfirmSheet(
            title: t("account.changeEmail"),
            message: t("settings.emailConfirmBoth"),
            confirmLabel: t("account.changeEmail"),
            pending: sending,
            error: error,
            confirmEnabled: !newEmail.isBlank,
            onConfirm: { submit() },
            onDismiss: onDismiss,
            extra: {
                TextField(t("settingsMore.newEmail"), text: $newEmail, prompt: Text(verbatim: ""))
                    .keyboardType(.emailAddress)
                    .textContentType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($isTyping)
                    .submitLabel(.go)
                    .onSubmit { submit() }
                    .fieldBox(t("settingsMore.newEmail"))
                    .disabled(sending)
                    .padding(.top, 12)
                    .onAppear { isTyping = true }
            }
        )
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func submit() {
        guard !sending else { return }
        let address = newEmail.trimmingCharacters(in: .whitespaces)
        guard address.contains("@"), address.count >= 3 else {
            error = t("settingsMore.enterNewEmail")
            return
        }
        sending = true
        error = nil
        Task {
            do {
                let token = try await scope.repo.freshAccessToken()
                try await SettingsAuthClient().updateEmail(
                    accessToken: token, newEmail: address, locale: appLocale
                )
                onSent()
            } catch {
                self.error = error.userMessage(appLocale)
            }
            sending = false
        }
    }
}

private struct AccountPasswordRow: View {
    let scope: SettingsScope

    @State private var editing = false

    @Environment(\.appLocale) private var appLocale

    /// "Google", "Google or Apple", or nil for somebody who only has a password.
    private var linkedAccountsName: String? {
        switch (scope.me.linked_accounts.contains("google"), scope.me.linked_accounts.contains("apple")) {
        case (true, true): AppStrings.translate(appLocale, "settings.signInGoogleOrApple")
        case (true, false): "Google"
        case (false, true): "Apple"
        case (false, false): nil
        }
    }

    private var signsInWith: TimedText? {
        guard let linkedAccountsName else { return nil }
        let words = AppStrings.translate(
            appLocale,
            scope.me.has_password ? "account.alsoSignsInWith" : "account.signsInWith",
            ["accounts": linkedAccountsName]
        )
        return TimedText(visible: words, spoken: words)
    }

    var body: some View {
        ItemRow(
            title: AppStrings.translate(appLocale, "account.password"),
            detail: signsInWith,
            onOpen: { editing = true }
        )
        .sheet(isPresented: $editing) {
            AccountPasswordSheet(scope: scope) { editing = false }
        }
    }
}

struct AccountPasswordSheet: View {
    let scope: SettingsScope
    let onDismiss: @MainActor () -> Void

    @State private var password = ""
    @State private var code = ""
    @State private var codeNeeded = false
    @State private var saving = false
    @State private var error: String?
    @FocusState private var focus: AuthFieldKind?

    @Environment(\.appLocale) private var appLocale

    private var hasPassword: Bool { scope.me.has_password }

    private var actionName: String {
        t(hasPassword ? "account.changePassword" : "account.addPassword")
    }

    var body: some View {
        ConfirmSheet(
            title: actionName,
            message: t("shell.authPasswordHint"),
            confirmLabel: actionName,
            pending: saving,
            error: error,
            confirmEnabled: !password.isEmpty && !(codeNeeded && code.isBlank),
            onConfirm: { submit() },
            onDismiss: onDismiss,
            extra: {
                fields
                    .disabled(saving)
                    .padding(.top, 12)
                    .onAppear { focus = .newPassword }
            }
        )
    }

    private var fields: some View {
        VStack(alignment: .leading, spacing: 10) {
            AuthField(
                t("settingsMore.newPassword"),
                text: $password,
                kind: .newPassword,
                focus: $focus,
                onGo: { submit() }
            )
            if codeNeeded {
                ReadOnlyLine(t("settings.passwordReauthSent"))
                    .onAppear {
                        focus = .code
                        AccessibilityNotification.Announcement(t("settings.passwordReauthSent")).post()
                    }
                AuthField(
                    t("settingsMore.codeFromEmail"),
                    text: $code,
                    kind: .code,
                    focus: $focus,
                    onGo: { submit() }
                )
                Button(t("shell.authCodeResend")) {
                    saving = true
                    Task {
                        await emailCode()
                        saving = false
                    }
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func submit() {
        guard !saving else { return }
        guard password.count >= minPasswordLength else {
            error = t("settingsMore.passwordTooShort")
            return
        }
        saving = true
        error = nil
        let auth = SettingsAuthClient()
        let typedCode = code.trimmingCharacters(in: .whitespaces)
        Task {
            do {
                let token = try await scope.repo.freshAccessToken()
                try await auth.updatePassword(
                    accessToken: token,
                    password: password,
                    nonce: typedCode.isEmpty ? nil : typedCode
                )
                onDismiss()
                scope.showMessage(t(hasPassword ? "settingsMore.passwordUpdated" : "settings.passwordSet"))
                await scope.reloadMe()
            } catch let cause as ApiError where cause.code == reauthenticationNeededCode && !codeNeeded {
                // The sign-in is too old to change a password, so a code goes out by email
                // and the same change is sent again with it.
                await emailCode()
            } catch {
                if (error as? ApiError)?.code == "same_password" {
                    // The server spent the code on this attempt, so the next one asks for another.
                    code = ""
                    codeNeeded = false
                }
                self.error = error.userMessage(appLocale)
            }
            saving = false
        }
    }

    private func emailCode() async {
        do {
            let token = try await scope.repo.freshAccessToken()
            try await SettingsAuthClient().requestReauthenticationNonce(accessToken: token)
            code = ""
            codeNeeded = true
            error = nil
        } catch {
            self.error = error.userMessage(appLocale)
        }
    }
}

// MARK: - Sign out or leave

private struct LeavingCard: View {
    let scope: SettingsScope
    let workspaceName: String
    let onSignOut: @MainActor () -> Void
    let onChangeOwner: @MainActor () -> Void
    let onCloseWorkspace: @MainActor () -> Void

    @State private var signingOut = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsCard(title: t("account.leavingTitle"), anchor: "sign-out") {
            VStack(alignment: .leading, spacing: 0) {
                SettingRow(label: t("account.thisPhone")) {
                    Button(t(signingOut ? "account.signingOut" : "account.signOut")) {
                        signingOut = true
                        onSignOut()
                    }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(signingOut)
                }
                .padding(.bottom, 10)
                // Without its owner nobody could run the workspace.
                if scope.role != MemberRole.owner {
                    RowDivider()
                    LeaveWorkspaceRow(scope: scope, workspaceName: workspaceName, onLeft: onSignOut)
                }
                RowDivider()
                DeleteAccountRow(
                    scope: scope,
                    onDeleted: onSignOut,
                    onChangeOwner: onChangeOwner,
                    onCloseWorkspace: onCloseWorkspace
                )
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
