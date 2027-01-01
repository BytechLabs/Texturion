import SwiftUI

enum PasswordSaveResult: Equatable {
    case saved
    /// Somebody in no workspace gets this far without their authenticator being asked for.
    case needsFactor
    case refused(String)
}

/// Saves the password chosen after a reset code.
@MainActor
func saveNewPassword(
    _ password: String,
    repo: SettingsRepository,
    auth: SupabaseAuth,
    locale: String
) async -> PasswordSaveResult {
    do {
        let token = try await repo.freshAccessToken(locale: locale)
        try await auth.setPassword(password, accessToken: token)
        return .saved
    } catch {
        switch (error as? ApiError)?.code {
        // They remembered it after all: what they typed is their password.
        case "same_password": return .saved
        case "insufficient_aal", "mfa_reprove_required": return .needsFactor
        case reauthenticationNeededCode:
            return .refused(AppStrings.translate(locale, "shell.authNewPasswordTooLate"))
        default:
            let message = error.userMessage(locale)
            return .refused(
                message.isEmpty
                    ? AppStrings.translate(locale, "shell.authNewPasswordFailed")
                    : message
            )
        }
    }
}

/// What a reset code opens: they are signed in, and the password is still the one they forgot.
@MainActor
struct NewPasswordView: View {
    let graph: AppGraph
    let onDone: @MainActor () -> Void
    let onSignOut: @MainActor () -> Void

    @State private var password = ""
    @State private var isSaving = false
    @State private var error: String?
    @State private var needsFactor = false
    @FocusState private var focus: AuthFieldKind?
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if needsFactor {
            MfaGateView(
                graph: graph,
                enrolmentRequired: false,
                onSatisfied: { needsFactor = false },
                onSignOut: onSignOut
            )
        } else {
            form
        }
    }

    private var canSave: Bool {
        !isSaving && password.count >= minPasswordLength
    }

    private var form: some View {
        AuthColumn {
            VStack(spacing: 12) {
                AuthHeadline(title: AppStrings.translate(appLocale, "shell.authNewPasswordTitle"))
                AuthField(
                    AppStrings.translate(appLocale, "shell.authNewPassword"),
                    text: $password,
                    kind: .newPassword,
                    focus: $focus,
                    onGo: save
                )
                ErrorLine(error: error)
                PrimaryButton(
                    title: AppStrings.translate(
                        appLocale,
                        isSaving ? "common.saving" : "shell.authSavePassword"
                    ),
                    enabled: canSave,
                    action: save
                )
                Button(AppStrings.translate(appLocale, "shell.authNotNow"), action: onDone)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(isSaving)
            }
            .frame(maxWidth: .infinity)
        }
    }

    private func save() {
        guard canSave else { return }
        isSaving = true
        error = nil
        Task {
            let result = await saveNewPassword(
                password,
                repo: SettingsRepository(api: graph.api, sessionStore: graph.sessionStore),
                auth: graph.supabaseAuth,
                locale: appLocale
            )
            isSaving = false
            switch result {
            case .saved: onDone()
            case .needsFactor: needsFactor = true
            case .refused(let message): error = message
            }
        }
    }
}
