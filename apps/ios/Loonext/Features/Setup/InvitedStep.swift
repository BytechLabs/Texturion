import SwiftUI

/// Shown before any setup to somebody a team is waiting for.
@MainActor
struct InvitedStep: View {
    let setup: WorkspaceSetup
    let onJoin: @MainActor (_ invite: Invite, _ name: String) -> Void
    let onSetUpOwn: @MainActor () -> Void
    let onRefresh: @MainActor () async -> Void
    let onSignOut: @MainActor () -> Void

    @State private var name: String
    @Environment(\.appLocale) private var appLocale

    init(
        setup: WorkspaceSetup,
        onJoin: @escaping @MainActor (_ invite: Invite, _ name: String) -> Void,
        onSetUpOwn: @escaping @MainActor () -> Void,
        onRefresh: @escaping @MainActor () async -> Void,
        onSignOut: @escaping @MainActor () -> Void
    ) {
        self.setup = setup
        self.onJoin = onJoin
        self.onSetUpOwn = onSetUpOwn
        self.onRefresh = onRefresh
        self.onSignOut = onSignOut
        _name = State(initialValue: setup.me.display_name)
    }

    var body: some View {
        Group {
            if setup.isInviteRefused { refused } else { invited }
        }
        .refreshable { await onRefresh() }
    }

    private var refused: some View {
        SetupPage(title: text("shell.inviteConflictTitle"), onSignOut: onSignOut) {
            Text(setup.failure ?? "")
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
            PrimaryButton(title: text("shell.checkInvitesAgain"), enabled: true) {
                Task { await onRefresh() }
            }
            LinkButton(text("shell.setUpOwnBusiness"), action: onSetUpOwn)
        }
    }

    private var invited: some View {
        SetupPage(title: text("shell.invitedTitle"), onSignOut: onSignOut) {
            if setup.me.display_name.isBlank {
                TextField(text("shell.authName"), text: $name, prompt: Text(verbatim: ""))
                    .textContentType(.name)
                    .fieldBox(text("shell.authName"))
            }
            ForEach(setup.invites, id: \.id) { invite in
                joinButton(invite)
            }
            InlineError(setup.failure)
            LinkButton(text("shell.setUpOwnBusiness"), action: onSetUpOwn)
        }
    }

    @ViewBuilder
    private func joinButton(_ invite: Invite) -> some View {
        let title = label(for: invite)
        let canJoin = setup.opening == nil && !name.isBlank
        let join: @MainActor () -> Void = {
            onJoin(invite, name.trimmingCharacters(in: .whitespacesAndNewlines))
        }
        if invite.id == setup.invites.first?.id {
            PrimaryButton(title: title, enabled: canJoin, action: join)
        } else {
            SetupButton(title: title, action: join)
                .disabled(!canJoin)
        }
    }

    private func label(for invite: Invite) -> String {
        if setup.opening == invite.id { return text("shell.joining") }
        let company = invite.company_name ?? ""
        return AppStrings.translate(
            appLocale, "shell.joinCompany",
            ["company": company.isBlank ? text("shell.aLoonextWorkspace") : company]
        )
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
