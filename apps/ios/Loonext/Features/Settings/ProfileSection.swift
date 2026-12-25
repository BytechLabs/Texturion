import SwiftUI

/// Apple makes the addresses at this domain and forwards them, so nobody can change one.
private let appleRelayDomain = "@privaterelay.appleid.com"

/// Profile & account (#163): your display name (PATCH /v1/me), the theme
/// choice, who you're signed in as, and the two GoTrue account operations —
/// change email (double-confirm) and change/set password (with the
/// reauthentication-nonce retry when the session is stale).
@MainActor
struct ProfileSectionView: View {
    let scope: SettingsScope
    let workspaceName: String
    let onSignOut: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        DisplayNameCard(scope: scope)
        // #245: a PERSONAL subscription — your scheduled work, in your own
        // calendar app — so it sits with the other things that belong to the
        // person rather than to the workspace. Directly under your name, which
        // is where web put it too. It renders nothing for a role without
        // `conversations.read`; see the card.
        CalendarFeedCard(scope: scope)
        ThemeCard(prefs: scope.graph.prefs)
        AccountCard(scope: scope)
        // #314: directly under the password, because it is the same question —
        // how somebody proves they are you.
        TwoFactorCard(scope: scope)
        SettingsCard(title: AppStrings.translate(appLocale, "settingsMore.signOut"), anchor: "sign-out") {
            // Destructive (red) — the founder-feedback sign-out styling (#186).
            Button(
                AppStrings.translate(appLocale, "settingsMore.signOutThisDevice"),
                role: .destructive
            ) { onSignOut() }
                .buttonStyle(.secondary(BrandColor.destructive))
        }
        // #406: here because every role can open this screen. Workspace settings
        // are for owners and admins only. An owner leaving would strand a
        // workspace nobody can run (#332).
        if scope.role != "owner" {
            LeaveWorkspaceCard(scope: scope, workspaceName: workspaceName, onLeft: onSignOut)
        }
        // #346: last — leaving is not one of the everyday account settings.
        DeleteAccountCard(scope: scope, onDeleted: onSignOut)
    }
}

// MARK: - Display name

struct DisplayNameCard: View {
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

    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var dirty: Bool { trimmed != savedName }
    private var valid: Bool { (1 ... 80).contains(trimmed.count) }

    var body: some View {
        SettingsCard(
            title: AppStrings.translate(appLocale, "settingsMore.yourName"), anchor: "display-name",
            description: AppStrings.translate(appLocale, "settingsMore.yourNameDesc")
        ) {
            TextField(
                AppStrings.translate(appLocale, "settingsMore.yourName"),
                text: $name,
                prompt: Text(verbatim: "")
            )
                .textContentType(.name)
                .fieldBox(AppStrings.translate(appLocale, "settingsMore.yourName"))
            if dirty && !valid {
                Text(AppStrings.translate(appLocale, "settingsMore.nameLength"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.destructive)
                    .padding(.top, 4)
            }
            InlineError(error)
            if dirty {
                Button(
                    AppStrings.translate(
                        appLocale, saving ? "common.saving" : "common.save"
                    )
                ) { save() }
                    .buttonStyle(.filled)
                    .disabled(!valid || saving)
                    .padding(.top, 10)
            }
        }
    }

    private func save() {
        error = nil
        saving = true
        let value = trimmed
        Task {
            do {
                try await scope.graph.meApi.updateDisplayName(value)
                savedName = value
                scope.showMessage(AppStrings.translate(appLocale, "settingsMore.nameSaved"))
                await scope.reloadMe()
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

// MARK: - Theme

private struct ThemeCard: View {
    @Bindable var prefs: AppPrefs

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsCard(title: AppStrings.translate(appLocale, "settingsMore.theme"), anchor: "theme") {
            // Styled segmented control (ink pill), matching Android/web (#186).
            ThemeSegmentedControl(theme: $prefs.theme)
        }
    }
}

// MARK: - Account (email + password via GoTrue)

struct AccountCard: View {
    let scope: SettingsScope

    @Environment(\.appLocale) private var appLocale

    private var email: String? {
        let value = scope.graph.sessionStore.current()?.email
        return (value?.isEmpty == false) ? value : nil
    }

    var body: some View {
        SettingsCard(
            title: AppStrings.translate(appLocale, "settingsMore.account"),
            description: email.map {
                AppStrings.translate(
                    appLocale, "settingsMore.signedInAs", ["email": $0]
                )
            }
        ) {
            SettingsRowAnchor(anchor: "change-email") {
                if email?.lowercased().hasSuffix(appleRelayDomain) == true {
                    ReadOnlyLine(AppStrings.translate(appLocale, "settings.emailRelayNote"))
                } else {
                    ChangeEmailBlock(scope: scope)
                }
            }
            Spacer().frame(height: 16)
            SettingsRowAnchor(anchor: "change-password") { ChangePasswordBlock(scope: scope) }
        }
    }
}

private struct ChangeEmailBlock: View {
    let scope: SettingsScope

    @State private var editing = false
    @State private var newEmail = ""
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if !editing {
            Button(AppStrings.translate(appLocale, "settingsMore.changeEmail")) {
                editing = true
            }
                .buttonStyle(.secondary)
        } else {
            VStack(alignment: .leading, spacing: 0) {
                TextField(
                    AppStrings.translate(appLocale, "settingsMore.newEmail"),
                    text: $newEmail,
                    prompt: Text(verbatim: "")
                )
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .disabled(saving)
                    .fieldBox(AppStrings.translate(appLocale, "settingsMore.newEmail"))
                InlineError(error)
                Button(
                    AppStrings.translate(
                        appLocale,
                        saving ? "settingsMore.sending" : "settingsMore.sendConfirmLinks"
                    )
                ) { submit() }
                    .buttonStyle(.filled)
                    .disabled(saving || newEmail.isBlank)
                    .padding(.top, 8)
            }
        }
    }

    private func submit() {
        let trimmed = newEmail.trimmingCharacters(in: .whitespaces)
        guard trimmed.contains("@"), trimmed.count >= 3 else {
            error = AppStrings.translate(appLocale, "settingsMore.enterNewEmail")
            return
        }
        saving = true
        error = nil
        Task {
            do {
                let token = try await scope.repo.freshAccessToken()
                try await SettingsAuthClient().updateEmail(accessToken: token, newEmail: trimmed, locale: appLocale)
                editing = false
                newEmail = ""
                scope.showMessage(
                    AppStrings.translate(appLocale, "settingsMore.emailConfirmSent")
                )
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

private struct ChangePasswordBlock: View {
    let scope: SettingsScope

    @State private var editing = false
    @State private var password = ""
    @State private var nonce = ""
    @State private var nonceNeeded = false
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var hasPassword: Bool { scope.me.has_password }

    /// "Google", "Google or Apple", or nil for somebody who only has a password.
    private var linkedAccountsName: String? {
        switch (scope.me.linked_accounts.contains("google"), scope.me.linked_accounts.contains("apple")) {
        case (true, true): AppStrings.translate(appLocale, "settings.signInGoogleOrApple")
        case (true, false): "Google"
        case (false, true): "Apple"
        case (false, false): nil
        }
    }

    var body: some View {
        if !editing {
            VStack(alignment: .leading, spacing: 4) {
                Button(AppStrings.translate(
                    appLocale, hasPassword ? "settings.passwordChangeAction" : "settings.passwordSetAction"
                )) {
                    editing = true
                }
                    .buttonStyle(.secondary)
                if let linkedAccountsName {
                    ReadOnlyLine(
                        AppStrings.translate(
                            appLocale,
                            hasPassword ? "settings.passwordAlsoAccounts" : "settings.passwordOnlyAccounts",
                            ["accounts": linkedAccountsName]
                        )
                    )
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 0) {
                SecureField(
                    AppStrings.translate(appLocale, "settingsMore.newPassword"),
                    text: $password,
                    prompt: Text(verbatim: "")
                )
                    .textContentType(.newPassword)
                    .disabled(saving)
                    .fieldBox(AppStrings.translate(appLocale, "settingsMore.newPassword"))
                Text(AppStrings.translate(appLocale, "settingsMore.atLeast8"))
                    .font(.golos(12))
                    .foregroundStyle(.secondary)
                    .padding(.top, 2)
                if nonceNeeded {
                    Text(AppStrings.translate(appLocale, "settingsMore.reauthCodeNote"))
                    .font(.golos(13))
                    .foregroundStyle(.secondary)
                    .padding(.top, 8)
                    TextField(
                        AppStrings.translate(appLocale, "settingsMore.codeFromEmail"),
                        text: $nonce,
                        prompt: Text(verbatim: "")
                    )
                        .keyboardType(.numberPad)
                        .textContentType(.oneTimeCode)
                        .disabled(saving)
                        .fieldBox(AppStrings.translate(appLocale, "settingsMore.codeFromEmail"))
                        .padding(.top, 4)
                }
                InlineError(error)
                Button(
                    AppStrings.translate(
                        appLocale,
                        saving ? "common.saving" : "settingsMore.savePassword"
                    )
                ) { submit() }
                    .buttonStyle(.filled)
                    .disabled(saving || password.isEmpty || (nonceNeeded && nonce.isBlank))
                    .padding(.top, 8)
                if nonceNeeded {
                    Button(AppStrings.translate(appLocale, "shell.authCodeResend")) {
                        saving = true
                        Task {
                            await emailCode()
                            saving = false
                        }
                    }
                        .buttonStyle(.secondary)
                        .disabled(saving)
                        .padding(.top, 8)
                }
            }
        }
    }

    private func submit() {
        guard password.count >= 8 else {
            error = AppStrings.translate(appLocale, "settingsMore.passwordTooShort")
            return
        }
        saving = true
        error = nil
        let auth = SettingsAuthClient()
        Task {
            do {
                let token = try await scope.repo.freshAccessToken()
                let trimmedNonce = nonce.trimmingCharacters(in: .whitespaces)
                try await auth.updatePassword(
                    accessToken: token,
                    password: password,
                    nonce: trimmedNonce.isEmpty ? nil : trimmedNonce
                )
                editing = false
                password = ""
                nonce = ""
                nonceNeeded = false
                scope.showMessage(
                    AppStrings.translate(
                        appLocale, hasPassword ? "settingsMore.passwordUpdated" : "settings.passwordSet"
                    )
                )
                await scope.reloadMe()
            } catch let cause as ApiError where cause.code == reauthenticationNeededCode && !nonceNeeded {
                // Stale session: GoTrue wants a fresh proof. Email the
                // one-time code, then retry the same change with it.
                await emailCode()
            } catch {
                if (error as? ApiError)?.code == "same_password" {
                    // GoTrue spent the code on this attempt, so the next one asks for another.
                    nonce = ""
                    nonceNeeded = false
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
            nonce = ""
            nonceNeeded = true
            error = nil
        } catch {
            self.error = error.userMessage(appLocale)
        }
    }
}
