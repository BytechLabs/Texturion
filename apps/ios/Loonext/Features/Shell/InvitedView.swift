import SwiftUI

/// Shown before any setup to somebody a team is waiting for.
struct InvitedView: View {
    let setup: WorkspaceSetup
    let onJoin: @MainActor (_ invite: Invite, _ name: String) -> Void
    let onSignOut: @MainActor () -> Void

    @State private var name: String
    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale

    init(
        setup: WorkspaceSetup,
        onJoin: @escaping @MainActor (_ invite: Invite, _ name: String) -> Void,
        onSignOut: @escaping @MainActor () -> Void
    ) {
        self.setup = setup
        self.onJoin = onJoin
        self.onSignOut = onSignOut
        _name = State(initialValue: setup.me.display_name)
    }

    var body: some View {
        SetupStepView(headline: text("shell.invitedTitle")) {
            if setup.me.display_name.isBlank {
                AuthField(text("shell.authName"), text: $name, kind: .name)
            }
            ForEach(setup.invites, id: \.id) { invite in
                joinButton(invite)
            }
            InlineError(setup.joinFailure)
            Button(text("shell.setUpOwnBusiness")) { openURL(ExternalStepView.nameURL) }
                .font(.golos(15, weight: .medium))
                .frame(minHeight: 44)
            Button(text("shell.signOut"), action: onSignOut)
                .font(.golos(13, weight: .medium))
        }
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
            Button(title, action: join)
                .font(.golos(15, weight: .medium))
                .frame(minHeight: 44)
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

/// A signed-in screen before the app itself. Scrolls when the window is short, so Sign out stays reachable.
struct SetupStepView<Content: View>: View {
    let headline: String
    @ViewBuilder let content: Content

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 8) {
                    Text(headline)
                        .font(.display(24))
                        .foregroundStyle(BrandColor.ink)
                        .multilineTextAlignment(.center)
                        .accessibilityAddTraits(.isHeader)
                    content
                }
                // The cap keeps the column from stretching on iPad.
                .frame(maxWidth: 440)
                .padding(.horizontal, 28)
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity, minHeight: proxy.size.height)
            }
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .tint(BrandColor.olive)
    }
}
