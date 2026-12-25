import SwiftUI

/// Another business wants them too. `onJoin` accepts and opens that workspace.
@MainActor
struct WorkspaceInvitesCard: View {
    let invites: [Invite]
    let onJoin: @MainActor (Invite) async throws -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var joining: String?
    @State private var failure: String?

    var body: some View {
        if !invites.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader(label: AppStrings.translate(appLocale, "shell.invitedTitle"))
                PaperCard {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(invites, id: \.id) { invite in
                            Button(label(for: invite)) { join(invite) }
                                .buttonStyle(.secondary)
                                .disabled(joining != nil)
                        }
                        InlineError(failure)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(14)
                }
            }
        }
    }

    private func label(for invite: Invite) -> String {
        if joining == invite.id { return AppStrings.translate(appLocale, "shell.joining") }
        let company = invite.company_name ?? ""
        return AppStrings.translate(
            appLocale, "shell.joinCompany",
            ["company": company.isBlank ? AppStrings.translate(appLocale, "shell.aLoonextWorkspace") : company]
        )
    }

    private func join(_ invite: Invite) {
        joining = invite.id
        failure = nil
        Task {
            do {
                try await onJoin(invite)
            } catch {
                failure = error.userMessage
            }
            joining = nil
        }
    }
}
