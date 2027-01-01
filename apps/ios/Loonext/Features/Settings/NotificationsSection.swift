import SwiftUI

/// LEAD_CHASE_WIDEN_MINUTES in packages/shared/src/lead-chase.ts, which Swift cannot import.
private let widenMinutes = 5

/// Settings > Notifications: how we reach this person, when push arrives, and for owners
/// and admins, what applies to the whole crew.
@MainActor
struct NotificationsSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    var body: some View {
        EmailReachabilityCardView(scope: scope)
        NotificationPrefsCards(scope: scope)
        if SettingsRoleGate.canEditWorkspace(scope.role) {
            TeamNotificationsCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        }
    }
}

/// The two notification settings that apply to the whole crew. They sit in a card of
/// their own, away from the personal ones. For somebody who works alone it is only the
/// lock screen.
@MainActor
private struct TeamNotificationsCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var saving = false
    @State private var error: String?
    @State private var members: [Member] = []

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsCard(
            title: members.hasTeammates ? AppStrings.translate(appLocale, "settingsMore.notifTeamTitle") : nil,
            anchor: "team-notifications"
        ) {
            VStack(alignment: .leading, spacing: 8) {
                if members.hasTeammates {
                    LabeledToggleRow(
                        label: AppStrings.translate(
                            appLocale,
                            "settingsMore.leadChaseLabel",
                            ["minutes": String(widenMinutes)]
                        ),
                        supporting: AppStrings.translate(appLocale, "settingsMore.leadChaseSupporting"),
                        isOn: company.lead_chase_crew_enabled,
                        enabled: !saving
                    ) { save("lead_chase_crew_enabled", $0) }
                    Divider()
                }
                LabeledToggleRow(
                    label: AppStrings.translate(appLocale, "settingsMore.pushContentLabel"),
                    supporting: AppStrings.translate(appLocale, "settingsMore.pushContentSupporting"),
                    isOn: company.push_include_content,
                    enabled: !saving
                ) { save("push_include_content", $0) }
                InlineError(error)
            }
        }
        .task(id: scope.companyId) {
            let api = scope.graph.tasksApi
            if let kept: Page<Member> = await api.api.cachedGet("/v1/members", companyId: scope.companyId) {
                members = kept.data
            }
            if let page = try? await api.members(companyId: scope.companyId) { members = page.data }
        }
    }

    private func save(_ setting: String, _ on: Bool) {
        error = nil
        saving = true
        Task {
            do {
                onCompanyUpdated(
                    try await scope.repo.updateCompany(
                        scope.companyId, patch: .object([setting: .bool(on)])
                    )
                )
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

/// #386 — "we can't reach this address."
///
/// A hard-bounced address is otherwise completely invisible to the person it
/// belongs to: their notifications simply stop, which is indistinguishable
/// from a quiet week. The point of this surface is that the failure becomes
/// FIXABLE rather than merely broken.
///
/// Renders nothing when email is working. A false "we can't reach you" is
/// worse than none — it sends somebody to fix an address that was never
/// broken.
///
/// Same words as web and Android, deliberately: this one explains why a person
/// is not hearing from us, and three wordings would be three different stories.
@MainActor
private struct EmailReachabilityCardView: View {
    let scope: SettingsScope

    @State private var cleared = false
    @State private var retrying = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        // Driven by the `me` loaded when settings opened, so after a
        // successful retry it hides itself rather than waiting for a refetch
        // this screen has no trigger for. The server has already cleared it.
        if let state = scope.me.email_state, !cleared {
            SettingsCard(
                title: AppStrings.translate(
                    appLocale,
                    "settingsMore.emailUnreachableTitle",
                    ["email": state.email]
                )
            ) {
                if state.fixable {
                    Text(AppStrings.translate(appLocale, "settingsMore.emailBouncingBody"))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)

                    InlineError(error)

                    Button(
                        AppStrings.translate(
                            appLocale,
                            retrying
                                ? "settingsMore.emailRetrying"
                                : "settingsMore.emailRetryAction"
                        )
                    ) { retry() }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .disabled(retrying)
                        .padding(.top, 10)
                } else {
                    // No button, on purpose. The address reported us as spam,
                    // and one tap in our own app is not that person's consent
                    // to start again.
                    Text(AppStrings.translate(appLocale, "settingsMore.emailComplainedBody"))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                }
            }
        }
    }

    private func retry() {
        error = nil
        retrying = true
        Task {
            do {
                _ = try await scope.repo.retryOwnEmail()
                cleared = true
                scope.showMessage(
                    AppStrings.translate(appLocale, "settingsMore.emailRetryQueued")
                )
            } catch {
                self.error = error.userMessage
            }
            retrying = false
        }
    }
}
