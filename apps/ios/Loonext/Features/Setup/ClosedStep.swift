import SwiftUI

/// Until a closed workspace is erased, its owner can open it again here.
@MainActor
struct ClosedStep: View {
    let setup: WorkspaceSetup
    let onReopen: @MainActor (_ companyId: String) -> Void
    let onJoin: @MainActor (_ invite: Invite, _ name: String) -> Void
    let onStartNew: @MainActor () -> Void
    let onRefresh: @MainActor () async -> Void
    let onSignOut: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var closed: [ClosedWorkspace] { setup.me.closed_workspaces }
    private var hasOpenWorkspace: Bool { !setup.me.memberships.isEmpty }
    private var isIdle: Bool { setup.opening == nil }

    var body: some View {
        SetupPage(title: title(closed.first), onSignOut: onSignOut, onBack: goBack) {
            ForEach(closed, id: \.company_id) { workspace in
                if workspace.company_id != closed.first?.company_id {
                    Text(title(workspace))
                        .font(.display(26))
                        .foregroundStyle(BrandColor.ink)
                        .accessibilityAddTraits(.isHeader)
                        .padding(.top, 32)
                        .padding(.bottom, 16)
                }
                details(workspace)
                if workspace.role == MemberRole.owner {
                    reopenButton(workspace).padding(.top, 20)
                }
            }
            InlineError(setup.failure)
            if !hasOpenWorkspace {
                VStack(spacing: 8) {
                    ForEach(setup.invites, id: \.id) { invite in
                        wideButton(label(for: invite)) { onJoin(invite, setup.me.display_name) }
                    }
                    wideButton(text("shell.startNewWorkspace"), action: onStartNew)
                }
                .padding(.top, 20)
            }
        }
        .refreshable {
            if !hasOpenWorkspace { await onRefresh() }
        }
    }

    private var goBack: (@MainActor () -> Void)? {
        guard hasOpenWorkspace else { return nil }
        return { Task { await onRefresh() } }
    }

    private func details(_ workspace: ClosedWorkspace) -> some View {
        let isOwner = workspace.role == MemberRole.owner
        return VStack(alignment: .leading, spacing: 10) {
            Text(text(isOwner ? "shell.closedForOwner" : "shell.closedForCrew", ["date": day(workspace.erased_on)]))
            if isOwner, let renewsOn = workspace.plan_renews_on {
                Text(text("shell.closedPlanRenews", ["date": day(renewsOn)]))
            }
        }
        .font(.golos(15))
        .foregroundStyle(BrandColor.muted600)
        .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private func reopenButton(_ workspace: ClosedWorkspace) -> some View {
        let isReopening = setup.opening == workspace.company_id
        let title = isReopening
            ? text("shell.reopening")
            : text("shell.reopenWorkspace", ["name": workspace.name])
        if workspace.company_id == closed.first?.company_id {
            PrimaryButton(title: title, enabled: isIdle) { onReopen(workspace.company_id) }
        } else {
            wideButton(title) { onReopen(workspace.company_id) }
        }
    }

    private func wideButton(_ title: String, action: @escaping @MainActor () -> Void) -> some View {
        Button(action: action) {
            Text(title).frame(maxWidth: .infinity)
        }
        .buttonStyle(.secondary)
        .disabled(!isIdle)
    }

    private func label(for invite: Invite) -> String {
        if setup.opening == invite.id { return text("shell.joining") }
        let company = invite.company_name ?? ""
        return text(
            "shell.joinCompany", ["company": company.isBlank ? text("shell.aLoonextWorkspace") : company]
        )
    }

    private func title(_ workspace: ClosedWorkspace?) -> String {
        text("shell.closedTitle", ["name": workspace?.name ?? ""])
    }

    private func day(_ iso: String) -> String {
        TimestampFormat.calendarDate(iso, locale: appLocale)
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
