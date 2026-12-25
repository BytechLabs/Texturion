import SwiftUI

/// The workspaces this person owns. Until each has another owner or is closed, their
/// account can't be deleted.
func ownedWorkspaceNames(_ me: Me) -> [String] {
    me.memberships.filter { $0.role == MemberRole.owner }.map(\.name)
}

/// Says which workspaces stand in the way of deleting the account, and what to do first.
func ownershipNote(_ names: [String], _ locale: String) -> String {
    let list = ListFormatter()
    list.locale = Locale(identifier: locale)
    return AppStrings.translate(
        locale,
        names.count == 1 ? "account.ownsOne" : "account.ownsMany",
        ["workspaces": list.string(from: names) ?? names.joined(separator: ", ")]
    )
}

/// The word that has to be typed is in the reader's language, like the label that asks for it.
func isDeleteWord(_ typed: String, _ locale: String) -> Bool {
    let word = AppStrings.translate(locale, "account.deleteWord")
    return typed.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == word
}

/// Deleting your own account. An owner sees what to do first instead of the button.
@MainActor
struct DeleteAccountRow: View {
    let scope: SettingsScope
    let onDeleted: @MainActor () -> Void
    let onChangeOwner: @MainActor () -> Void
    let onCloseWorkspace: @MainActor () -> Void

    @State private var asking = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let owned = ownedWorkspaceNames(scope.me)
        SettingsRowAnchor(anchor: "delete-account") {
            if owned.isEmpty {
                SettingRow(label: t("account.yourAccount"), hint: t("account.deleteHint")) {
                    Button(t("account.deleteAccount")) { asking = true }
                        .buttonStyle(.secondary(BrandColor.destructive))
                        .controlSize(.small)
                }
            } else {
                SettingRow(label: t("account.yourAccount"), hint: ownershipNote(owned, appLocale))
                // Both screens are about the workspace that is open now.
                if scope.role == MemberRole.owner {
                    WrappingRows(spacing: 8, lineSpacing: 8) {
                        Button(t("account.changeOwner")) { onChangeOwner() }
                            .buttonStyle(.secondary)
                        Button(t("account.closeWorkspace")) { onCloseWorkspace() }
                            .buttonStyle(.secondary)
                    }
                    .controlSize(.small)
                    .padding(.top, 8)
                }
            }
        }
        .sheet(isPresented: $asking) {
            DeleteAccountSheet(scope: scope, onDeleted: onDeleted, onDismiss: { asking = false })
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

@MainActor
struct DeleteAccountSheet: View {
    let scope: SettingsScope
    let onDeleted: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    /// Nil until the server has answered.
    @State private var preview: AccountDeletionPreview?
    @State private var typed = ""
    @State private var deleting = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var mayHaveOpenWork: Bool {
        guard let preview else { return true }
        return preview.openWork > 0
    }

    var body: some View {
        ConfirmSheet(
            title: t("account.deleteTitle"),
            message: t("account.deleteSignedOut"),
            confirmLabel: t("account.deleteAccount"),
            destructive: true,
            pending: deleting,
            error: error,
            confirmEnabled: isDeleteWord(typed, appLocale),
            onConfirm: { remove() },
            onDismiss: onDismiss,
            extra: {
                VStack(alignment: .leading, spacing: 8) {
                    if mayHaveOpenWork { line("account.deleteWorkGoesBack") }
                    // Somebody deleting their account may expect their texts to go too.
                    line("account.deleteRecordStays")
                    // Said here because nobody is signed in afterwards to read it.
                    line("account.deleteEmail")
                    wordField
                }
                .padding(.top, 8)
            }
        )
        .task { preview = try? await scope.repo.accountDeletionPreview() }
    }

    private func line(_ key: String) -> some View {
        Text(t(key)).font(.golos(16))
    }

    private var wordField: some View {
        let label = AppStrings.translate(
            appLocale, "settings.deleteTypeToConfirm", ["word": t("account.deleteWord")]
        )
        return TextField(label, text: $typed, prompt: Text(verbatim: ""))
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .disabled(deleting)
            .fieldBox(label)
            .padding(.top, 8)
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func remove() {
        error = nil
        deleting = true
        Task {
            do {
                _ = try await scope.repo.deleteAccount()
                onDeleted()
            } catch {
                deleting = false
                self.error = error.userMessage(appLocale)
            }
        }
    }
}
