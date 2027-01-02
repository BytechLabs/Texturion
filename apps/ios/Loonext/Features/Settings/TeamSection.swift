import SwiftUI

/// Everything the team screen shows, loaded together.
private struct TeamData {
    let members: [Member]
    /// nil when the caller is a plain member (the invites list is admin+).
    let invites: [Invite]?
    /// #332: who owns it, and any handover in flight. Everyone sees this.
    let ownership: Ownership
}

/// #315: every role names itself. The `default: "Member"` this replaced was a
/// catch-all, so a view-only teammate rendered as "Member" — the app telling
/// the owner the opposite of what they had set. An unknown role from a newer
/// server now reads as itself rather than as a role it is not.
///
/// #228: `locale` is the reader's, defaulted to nil — the English table — the
/// rule this app uses for copy that lives outside a View. The unknown-role
/// fallback is deliberately NOT translated: it is the server's own word tidied
/// up, and inventing French for a role this build has never heard of would be
/// making something up about a permission.
func roleLabel(_ role: String, _ locale: String? = nil) -> String {
    switch role {
    case MemberRole.owner: AppStrings.translate(locale, "settingsMore.roleOwner")
    case MemberRole.admin: AppStrings.translate(locale, "settingsMore.roleAdmin")
    case MemberRole.member: AppStrings.translate(locale, "settingsMore.roleMember")
    case MemberRole.readOnly: AppStrings.translate(locale, "settingsMore.roleReadOnly")
    case MemberRole.bookkeeper: AppStrings.translate(locale, "settingsMore.roleBookkeeper")
    default: role.replacingOccurrences(of: "_", with: " ").capitalized
    }
}

/// What each assignable role is FOR, in the words an owner picking one uses.
private func roleBlurb(_ role: String, _ locale: String? = nil) -> String {
    switch role {
    case MemberRole.admin:
        AppStrings.translate(locale, "settingsMore.roleAdminBlurb")
    case MemberRole.readOnly:
        AppStrings.translate(locale, "settingsMore.roleReadOnlyBlurb")
    case MemberRole.bookkeeper:
        AppStrings.translate(locale, "settingsMore.roleBookkeeperBlurb")
    default: AppStrings.translate(locale, "settingsMore.roleMemberBlurb")
    }
}

let assignableRoles = [
    MemberRole.member, MemberRole.admin, MemberRole.readOnly, MemberRole.bookkeeper,
]

/// A link is passed around, so it never makes an admin.
let linkRoles = assignableRoles.filter { $0 != MemberRole.admin }

/// #746: the one role control. The closed field shows the role's name; its description is in the open list.
struct RoleField: View {
    let role: String
    let enabled: Bool
    var roles = assignableRoles
    let onSelect: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            FieldLabel(AppStrings.translate(appLocale, "settingsMore.roleLabel"))
                .accessibilityHidden(true)
            SelectField(
                options: roles.map {
                    SelectOption($0, title: roleLabel($0, appLocale), detail: roleBlurb($0, appLocale))
                },
                selected: role,
                label: AppStrings.translate(appLocale, "settingsMore.roleLabel"),
                enabled: enabled,
                showsDetail: false,
                onSelect: onSelect
            )
        }
    }
}

/// Team (#163): who can see and answer your customers' texts. One list of people, whoever hasn't
/// joined yet included. Pressing somebody opens what can be changed about them.
@MainActor
struct TeamSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onRefreshCompany: @MainActor () -> Void
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    let onOpenPlans: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var state: LoadState<TeamData> = .loading
    @State private var refreshKey = 0

    private var canManage: Bool { SettingsRoleGate.canManageTeam(scope.role) }

    var body: some View {
        Group {
            switch state {
            case .loading:
                ListSkeleton(rows: 3, avatar: true, lines: 2, inset: 0)
                    .frame(height: 200)
            case .failed(let message):
                LoadError(message: message) { refreshKey += 1 }
                    .frame(height: 200)
            case .ready(let data):
                let isChangingHands = data.ownership.pending != nil
                if isChangingHands { ownershipCard(data) }
                PeopleCard(
                    scope: scope,
                    company: company,
                    members: data.members,
                    invites: data.invites,
                    onChanged: { refreshKey += 1 },
                    onOpenPlans: onOpenPlans
                )
                if !isChangingHands { ownershipCard(data) }
                if scope.role == MemberRole.owner, !isOnOwn(data) || company.response_stats_per_member {
                    CompanySwitchCard(
                        anchor: "team-results",
                        scope: scope,
                        settingKey: "response_stats_per_member",
                        saved: company.response_stats_per_member,
                        onByDefault: false,
                        label: AppStrings.translate(appLocale, "settingsMore.teamResultsTitle"),
                        supporting: AppStrings.translate(appLocale, "settingsMore.teamResultsBody"),
                        onCompanyUpdated: onCompanyUpdated,
                        content: { _ in EmptyView() }
                    )
                }
                if scope.role == MemberRole.owner {
                    RequireTwoFactorCard(scope: scope, company: company, onChanged: onRefreshCompany)
                }
            }
        }
        .task(id: "\(scope.companyId)|\(refreshKey)") { await load() }
    }

    private func load() async {
        if case .ready = state {} else { state = .loading }
        let repo = scope.repo
        let companyId = scope.companyId
        let isManaging = canManage
        async let members = repo.members(companyId)
        async let invites: Page<Invite>? = try await isManaging ? repo.invites(companyId) : nil
        async let ownership = repo.ownership(companyId)
        do {
            state = .ready(
                TeamData(
                    members: try await members.data,
                    invites: try await invites?.data,
                    ownership: try await ownership
                )
            )
        } catch is CancellationError {
            return
        } catch {
            if case .ready = state {
                scope.showMessage(error.userMessage)
            } else {
                state = .failed(error.userMessage)
            }
        }
    }

    /// D377: a crew of one has nobody to compare.
    private func isOnOwn(_ data: TeamData) -> Bool {
        data.members.count { $0.deactivated_at == nil } < 2
    }

    /// Shown to everybody, a plain member included: a colleague is often the first to
    /// notice a handover that is wrong (#332).
    private func ownershipCard(_ data: TeamData) -> some View {
        OwnershipCard(scope: scope, state: data.ownership, members: data.members) { refreshKey += 1 }
    }
}

/// Everybody on the team, whoever hasn't joined yet, and the one button that invites.
@MainActor
private struct PeopleCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let members: [Member]
    /// Nil when the reader can't manage the team.
    let invites: [Invite]?
    let onChanged: @MainActor () -> Void
    let onOpenPlans: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var active: [Member] { members.filter { $0.deactivated_at == nil } }
    private var removed: [Member] { members.filter { $0.deactivated_at != nil } }

    private var waiting: [Invite] {
        (invites ?? []).filter { $0.accepted_at == nil && $0.revoked_at == nil }
    }

    var body: some View {
        SettingsCard(anchor: "team-members") {
            ForEach(Array(active.enumerated()), id: \.element.id) { index, member in
                if index > 0 { RowDivider() }
                MemberRow(
                    scope: scope,
                    member: member,
                    teammates: active.filter { $0.id != member.id },
                    onChanged: onChanged
                )
            }
            ForEach(waiting, id: \.id) { invite in
                RowDivider()
                InviteRow(scope: scope, companyName: company.name, invite: invite, onChanged: onChanged)
            }
            inviting
                .padding(.top, 16)
            if !removed.isEmpty { RemovedMembers(members: removed) }
        }
    }

    @ViewBuilder
    private var inviting: some View {
        if let invites {
            let seat = seatUsage(
                activeMembers: countActiveMembers(members),
                pendingInvites: pendingInviteCount(invites),
                plan: company.plan,
                // #392: the server's number wins, or an owner told they have room is then refused.
                servedLimit: company.seat_limit
            )
            SettingsRowAnchor(anchor: "team-invites") {
                if seat.full {
                    SeatsFull(seat: seat, onOpenPlans: onOpenPlans)
                } else {
                    InviteTeammate(scope: scope, companyName: company.name, onChanged: onChanged)
                }
            }
        } else {
            ReadOnlyLine(AppStrings.translate(appLocale, "settingsMore.onlyAdminsInvite"))
        }
    }
}

private struct SeatsFull: View {
    let seat: SeatUsage
    let onOpenPlans: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(
                AppStrings.translate(
                    appLocale,
                    seat.canUpgrade ? "settingsMore.seatsFull" : "settingsMore.seatsFullTopPlan",
                    ["limit": String(seat.limit)]
                )
            )
            .font(.golos(15))
            .fixedSize(horizontal: false, vertical: true)
            if seat.canUpgrade {
                Button(AppStrings.translate(appLocale, "settingsMore.seePlans")) { onOpenPlans() }
                    .buttonStyle(.secondary)
            }
        }
    }
}

/// People who left. Kept for the record and folded away: nothing can be done to them.
private struct RemovedMembers: View {
    let members: [Member]

    @State private var isOpen = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        FoldButton(label: t("settingsMore.removedCount", ["count": String(members.count)]), isOpen: $isOpen)
            .controlSize(.small)
            .padding(.top, 16)
        if isOpen {
            ForEach(Array(members.enumerated()), id: \.element.id) { index, member in
                if index > 0 { RowDivider() }
                row(member)
            }
        }
    }

    private func row(_ member: Member) -> some View {
        let name = member.display_name.isBlank ? t("settingsMore.teammate") : member.display_name
        return ItemRow(
            title: name,
            detail: timedText(locale: appLocale) { time in
                t("settingsMore.removedAgo", ["ago": time(member.deactivated_at)])
            },
            leading: { InitialsAvatar(name: name, size: 36) },
            sign: { EmptyView() }
        )
    }
}
