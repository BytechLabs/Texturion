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
        SetupPage(title: text("shell.invitedTitle"), onSignOut: onSignOut) {
            if setup.me.display_name.isBlank {
                TextField(text("shell.authName"), text: $name, prompt: Text(verbatim: ""))
                    .textContentType(.name)
                    .fieldBox(text("shell.authName"))
            }
            ForEach(setup.invites, id: \.id) { invite in
                joinButton(invite)
            }
            InlineError(setup.joinFailure)
            SetupButton(title: text("shell.setUpOwnBusiness"), action: onSetUpOwn)
        }
        .refreshable { await onRefresh() }
    }

    @ViewBuilder
    private func joinButton(_ invite: Invite) -> some View {
        let title = label(for: invite)
        let canJoin = setup.joining == nil && !name.isBlank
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
        if setup.joining == invite.id { return text("shell.joining") }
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
