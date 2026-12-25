import SwiftUI

/// Everything the team screen shows, loaded together.
private struct TeamData {
    let members: [Member]
    /// nil when the caller is a plain member (the invites list is admin+).
    let invites: [Invite]?
    /// #332: who owns it, and any handover in flight. Everyone sees this.
    let ownership: Ownership
}

private func isExpired(_ invite: Invite, now: Date = Date()) -> Bool {
    guard let expires = parseWireTimestamp(invite.expires_at) else { return true }
    return expires < now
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

private let assignableRoles = [
    MemberRole.member, MemberRole.admin, MemberRole.readOnly, MemberRole.bookkeeper,
]

/// A link is passed around, so it never makes an admin.
private let linkRoles = assignableRoles.filter { $0 != MemberRole.admin }

/// An invite link on its way to the phone's share sheet.
private struct InviteToShare: Identifiable {
    let text: String

    var id: String { text }

    init(company: String, link: String, locale: String?) {
        text = AppStrings.translate(locale, "settingsMore.inviteShareText", ["company": company, "link": link])
    }
}

/// #746: the one role control, in the members list and in the invite form. The closed
/// field shows the role's name; its description is in the open list.
private struct RoleField: View {
    let role: String
    let enabled: Bool
    var roles = assignableRoles
    let onSelect: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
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

/// Team (#163): who can see and answer your customers' texts. Members list
/// with inline role change + removal (admin+), the invite form gated by
/// the seat formula, and the pending-invite list with the Copy-link fallback.
/// #538: a role awaiting confirmation, wrapped so `.sheet(item:)` can key on it.
///
/// A bare `String?` is not `Identifiable`, and extending the standard library's
/// String to make it so would put an `id` on every string in the target for the
/// sake of one sheet.
private struct PendingRole: Identifiable {
    let id: String
}

@MainActor
struct TeamSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onRefreshCompany: @MainActor () -> Void
    let onOpenPlans: @MainActor () -> Void

    @State private var state: LoadState<TeamData> = .loading
    @State private var refreshKey = 0

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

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
                MembersCard(scope: scope, members: data.members) { refreshKey += 1 }
                if canManage, let invites = data.invites {
                    InvitesCard(
                        scope: scope,
                        company: company,
                        members: data.members,
                        invites: invites,
                        onChanged: { refreshKey += 1 },
                        onOpenPlans: onOpenPlans
                    )
                } else {
                    ReadOnlyLine(t("settingsMore.onlyAdminsInvite"))
                        .padding(.horizontal, 32)
                        .padding(.vertical, 6)
                }
                if !isChangingHands { ownershipCard(data) }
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

    /// Shown to everybody, a plain member included: a colleague is often the first to
    /// notice a handover that is wrong (#332).
    private func ownershipCard(_ data: TeamData) -> some View {
        OwnershipCard(scope: scope, state: data.ownership, members: data.members) { refreshKey += 1 }
    }
}

// MARK: - Members

private struct MembersCard: View {
    let scope: SettingsScope
    let members: [Member]
    let onChanged: @MainActor () -> Void

    @State private var showsRemoved = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsCard(title: t("settingsMore.members"), anchor: "team-members") {
            let active = members.filter { $0.deactivated_at == nil }
            let removed = members.filter { $0.deactivated_at != nil }
            ForEach(Array(active.enumerated()), id: \.element.id) { index, member in
                if index > 0 { Divider() }
                MemberRow(scope: scope, member: member, active: active, onChanged: onChanged)
            }
            if !removed.isEmpty {
                FoldButton(label: t("settingsMore.removedHeading"), isOpen: $showsRemoved)
                    .controlSize(.small)
                    .padding(.top, 8)
                if showsRemoved {
                    ForEach(removed, id: \.id) { RemovedMemberRow(member: $0) }
                }
            }
        }
    }
}

/// Somebody who left. Nothing can be done to them from here.
private struct RemovedMemberRow: View {
    let member: Member

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        let name = member.display_name.isBlank ? t("settingsMore.teammate") : member.display_name
        HStack(spacing: 12) {
            InitialsAvatar(name: name, size: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(name)
                    .font(.golos(16))
                if let deactivatedAt = member.deactivated_at {
                    let removed = timedText(locale: appLocale) { time in
                        t("settingsMore.removedAgo", ["ago": time(deactivatedAt)])
                    }
                    Text(removed.visible)
                        .spokenAs(removed)
                        .font(.golos(13))
                        .foregroundStyle(.secondary)
                }
            }
        }
        .padding(.vertical, 10)
    }
}

private struct MemberRow: View {
    let scope: SettingsScope
    let member: Member
    let active: [Member]
    let onChanged: @MainActor () -> Void

    @State private var busy = false
    @State private var removing = false
    // #348: what this person actually reaches, on demand.
    @State private var showingAccess = false
    /// #538: the role this person has asked to give themselves, held until they
    /// confirm. Nil the rest of the time, which is almost always.
    @State private var givingUp: PendingRole?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var isSelf: Bool { member.user_id == scope.me.user_id }
    private var name: String {
        member.display_name.isBlank ? t("settingsMore.teammate") : member.display_name
    }
    private var canChangeRole: Bool { SettingsRoleGate.canChangeRoleOf(actorRole: scope.role, target: member) }
    private var canRemove: Bool {
        SettingsRoleGate.canRemove(actorRole: scope.role, target: member, selfUserId: scope.me.user_id)
    }

    var body: some View {
        // The role goes under the name: side by side on a phone, the name was squeezed
        // to one letter per line.
        HStack(spacing: 12) {
            InitialsAvatar(name: name, size: 36)
            VStack(alignment: .leading, spacing: 4) {
                Text(isSelf ? t("settingsMore.nameYou", ["name": name]) : name)
                    .font(.golos(16))
                if canChangeRole {
                    RoleField(role: member.role, enabled: !busy) { changeRole($0) }
                        .fixedSize()
                } else {
                    Text(roleLabel(member.role, appLocale))
                        .font(.golos(13))
                        .foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 8)
            // The server tells only owners and admins who reaches which number.
            if SettingsRoleGate.canManageTeam(scope.role) {
                RowMenu(
                    name: name,
                    actions: [
                        RecordAction(id: "numbers", labelKey: "settingsMore.numbersLink", group: .primary),
                        RecordAction(
                            id: "remove-member",
                            labelKey: "settingsMore.removeFromTeam",
                            group: .danger,
                            allowed: canRemove,
                            destructive: true
                        ),
                    ],
                    onSelect: { action in
                        if action == "remove-member" { removing = true } else { showingAccess = true }
                    }
                )
                .disabled(busy)
            }
        }
        .padding(.vertical, 10)
        .sheet(isPresented: $removing) {
            RemoveMemberSheet(
                scope: scope,
                member: member,
                name: name,
                teammates: active.filter { $0.id != member.id },
                onDismiss: { removing = false },
                onRemoved: {
                    removing = false
                    scope.showMessage(t("settingsMore.memberRemoved", ["name": name]))
                    onChanged()
                }
            )
        }
        .sheet(isPresented: $showingAccess) {
            MemberAccessSheet(scope: scope, member: member, name: name)
        }
        // #538: before you take powers off yourself.
        //
        // Ethical friction, and only here: this is the one role change the person
        // making it cannot reverse. Not a typed confirmation — nothing is destroyed
        // and an owner restores a role in a tap, so making somebody type their
        // workspace name would be theatre, and theatre is what teaches people to
        // dismiss the dialogs that matter.
        .sheet(item: $givingUp) { pending in
            ConfirmSheet(
                title: t("settingsMore.giveUpAccessTitle"),
                // The sentence comes from the shared rule, so the phone, the laptop
                // and the server agree about what a role costs.
                message: SelfDowngrade.warning(
                    from: member.role, to: pending.id, locale: appLocale
                ) ?? "",
                // Says what happens rather than "OK", so somebody skimming the
                // buttons still reads the decision.
                confirmLabel: t(
                    "settingsMore.makeMeRole",
                    ["role": roleLabel(pending.id, appLocale).lowercased()]
                ),
                destructive: true,
                pending: busy,
                onConfirm: {
                    let role = pending.id
                    givingUp = nil
                    changeRole(role, acknowledged: true)
                },
                onDismiss: { givingUp = nil }
            )
        }
    }

    private func changeRole(_ role: String, acknowledged: Bool = false) {
        guard role != member.role else { return }
        // #538: TAKING POWERS OFF YOURSELF STOPS AND ASKS.
        //
        // Picking a lesser role for your own row loses the ability to change roles
        // in the same tap — the ability that would let you change it back. The menu
        // gave no sign of that, so an afternoon of chasing the owner started with
        // two taps.
        //
        // Only for this person's own row, and only when it takes something away: a
        // confirmation that fires on everything is one people learn to dismiss.
        if !acknowledged, isSelf, SelfDowngrade.isDowngrade(from: member.role, to: role) {
            givingUp = PendingRole(id: role)
            return
        }
        busy = true
        Task {
            do {
                _ = try await scope.repo.setMemberRole(
                    scope.companyId,
                    memberId: member.id,
                    role: role,
                    confirmLosingAccess: acknowledged
                )
                scope.showMessage(
                    t(
                        "settingsMore.roleChanged",
                        ["name": name, "role": roleLabel(role, appLocale).lowercased()]
                    )
                )
                onChanged()
            } catch {
                scope.showMessage(error.userMessage)
            }
            busy = false
        }
    }
}

// MARK: - Invites

/// Mirrors the invite note's column check and the route's zod max: a couple of
/// sentences to a new teammate, not a policy document.
let inviteNoteMax = 500

/// How close to the cap the remaining count starts speaking.
///
/// Silent for the two sentences almost everybody writes. A counter that runs
/// from the first keystroke turns a friendly note into a form field, and the
/// number only becomes information near the end.
let inviteNoteCountdownFrom = 50

/// The length the SERVER will measure, which is not the one `String.count`
/// reports.
///
/// `count` is grapheme clusters: a flag or a family emoji is one. The route's
/// zod `.max(500)` counts UTF-16 code units and the column's `char_length`
/// counts code points, and a single cluster can be many of either. Counting
/// clusters therefore lets a note through that the route refuses, which is the
/// exact outcome this cap exists to prevent. UTF-16 is never fewer than either
/// server measure, so a note that fits here fits there.
func inviteNoteLength(_ text: String) -> Int {
    text.utf16.count
}

/// As much of `text` as fits the cap.
///
/// Truncating rather than refusing. A `Binding` setter that drops an over-long
/// value leaves the state untouched, so a pasted paragraph puts NOTHING in the
/// field and says nothing about why; unchanged state is also no re-render,
/// which is how a `TextField` and the value behind it start disagreeing.
///
/// Cut on whole characters, re-measuring each one, so the cut cannot land
/// inside an emoji or a combining sequence and leave half of it behind.
func truncatedInviteNote(_ text: String) -> String {
    guard inviteNoteLength(text) > inviteNoteMax else { return text }
    var kept = ""
    var length = 0
    for character in text {
        let next = length + String(character).utf16.count
        if next > inviteNoteMax { break }
        kept.append(character)
        length = next
    }
    return kept
}

private struct InvitesCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let members: [Member]
    let invites: [Invite]
    let onChanged: @MainActor () -> Void
    let onOpenPlans: @MainActor () -> Void

    @State private var email = ""
    @State private var role = MemberRole.member
    @State private var isAddingNote = false
    @State private var note = ""
    @State private var sending = false
    @State private var formError: String?
    @State private var sharing: InviteToShare?
    @FocusState private var isNoteFocused: Bool

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var seat: SeatUsage {
        seatUsage(
            activeMembers: countActiveMembers(members),
            pendingInvites: pendingInviteCount(invites),
            plan: company.plan,
            // #392: the server's number wins. A client copy higher than the
            // API's tells an owner they have room and then the invite is
            // refused.
            servedLimit: company.seat_limit
        )
    }

    private var pending: [Invite] {
        invites.filter { $0.accepted_at == nil && $0.revoked_at == nil }
    }

    /// Room left in the note, in the units the server counts.
    private var noteLeft: Int {
        max(inviteNoteMax - inviteNoteLength(note), 0)
    }

    var body: some View {
        SettingsCard(title: t("settingsMore.inviteTeammate"), anchor: "team-invites") {
            VStack(alignment: .leading, spacing: 12) {
                if seat.full {
                    seatsFull
                } else {
                    form
                }
                if !pending.isEmpty {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(t("settingsMore.pendingInvites"))
                            .font(.golos(12, weight: .medium))
                            .foregroundStyle(.secondary)
                        ForEach(Array(pending.enumerated()), id: \.element.id) { index, invite in
                            if index > 0 { Divider() }
                            PendingInviteRow(
                                scope: scope, companyName: company.name, invite: invite, onChanged: onChanged
                            )
                        }
                    }
                    .padding(.top, 8)
                }
            }
            .sheet(item: $sharing, onDismiss: onChanged) { invite in
                ShareSheet(item: invite.text) { _ in sharing = nil }
            }
        }
    }

    @ViewBuilder
    private var seatsFull: some View {
        Text(
            t(
                seat.canUpgrade ? "settingsMore.seatsFull" : "settingsMore.seatsFullTopPlan",
                ["limit": String(seat.limit)]
            )
        )
        .font(.golos(15))
        .fixedSize(horizontal: false, vertical: true)
        if seat.canUpgrade {
            Button(t("settingsMore.seePlans")) { onOpenPlans() }
                .buttonStyle(.secondary)
        }
    }

    @ViewBuilder
    private var form: some View {
        VStack(alignment: .leading, spacing: 4) {
            TextField(t("settingsMore.email"), text: $email, prompt: Text(verbatim: ""))
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .disabled(sending)
                .fieldBox(t("settingsMore.email"))
            Text(t("settingsMore.emailOrLink"))
                .font(.golos(12))
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        VStack(alignment: .leading, spacing: 4) {
            Text(t("settingsMore.roleLabel"))
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted600)
                .accessibilityHidden(true)
            RoleField(role: role, enabled: !sending) { role = $0 }
        }
        if isAddingNote { noteField }
        HStack(spacing: 8) {
            Spacer(minLength: 0)
            if !isAddingNote {
                Button(t("settingsMore.inviteAddNote")) {
                    isAddingNote = true
                    isNoteFocused = true
                }
                .buttonStyle(.secondary)
                .disabled(sending)
            }
            Button(t(inviteLabelKey)) { invite() }
                .buttonStyle(.filled)
                .disabled(sending)
        }
        InlineError(formError)
    }

    private var inviteLabelKey: String {
        if sending { return "settingsMore.inviting" }
        return email.isBlank ? "settingsMore.shareInviteLink" : "settingsMore.invite"
    }

    private var noteField: some View {
        VStack(alignment: .leading, spacing: 4) {
            TextField(
                t("settingsMore.inviteNoteLabel"),
                text: Binding(
                    get: { note },
                    // Capped where the server caps it, so an over-long note stops
                    // taking characters rather than coming back refused.
                    set: { note = truncatedInviteNote($0) }
                ),
                prompt: Text(verbatim: ""),
                axis: .vertical
            )
            .lineLimit(2 ... 4)
            .focused($isNoteFocused)
            .disabled(sending)
            .fieldBox(t("settingsMore.inviteNoteLabel"))
            VStack(alignment: .leading, spacing: 2) {
                Text(t("settingsMore.inviteNoteOneShot"))
                    .fixedSize(horizontal: false, vertical: true)
                if noteLeft <= inviteNoteCountdownFrom {
                    // The singular is its own key so French agrees with it.
                    Text(
                        noteLeft == 1
                            ? t("settingsMore.oneCharacterLeft")
                            : t("settingsMore.charactersLeft", ["count": String(noteLeft)])
                    )
                    .monospacedDigit()
                }
            }
            .font(.golos(12))
            .foregroundStyle(.secondary)
        }
    }

    private func invite() {
        let trimmed = email.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty {
            guard role != MemberRole.admin else {
                formError = t("settingsMore.adminNeedsEmail")
                return
            }
        } else if !trimmed.contains("@") || trimmed.count < 3 {
            formError = t("settingsMore.enterTeammateEmail")
            return
        }
        // Trimmed here as well as server-side so "typed a space" and "left it
        // blank" reach the same place: nothing is sent, and the invite is the
        // ordinary one.
        let trimmedNote = note.trimmingCharacters(in: .whitespacesAndNewlines)
        sending = true
        formError = nil
        Task {
            do {
                let invite = try await scope.repo.createInvite(
                    scope.companyId,
                    email: trimmed.isEmpty ? nil : trimmed,
                    role: role,
                    note: trimmedNote.isEmpty ? nil : trimmedNote
                )
                email = ""
                note = ""
                isAddingNote = false
                if let link = invite.link {
                    // The list is read again once the share sheet closes.
                    sharing = InviteToShare(company: company.name, link: link, locale: appLocale)
                } else {
                    let notEmailed = invite.email_sent == false
                    if notEmailed { copyToClipboard(inviteLink(invite.id)) }
                    scope.showMessage(
                        t(
                            notEmailed ? "settingsMore.inviteEmailFailed" : "settingsMore.inviteSentTo",
                            ["email": trimmed]
                        )
                    )
                    onChanged()
                }
            } catch {
                formError = error.userMessage
            }
            sending = false
        }
    }
}

private struct PendingInviteRow: View {
    let scope: SettingsScope
    let companyName: String
    let invite: Invite
    let onChanged: @MainActor () -> Void

    @State private var busy = false
    @State private var sharing: InviteToShare?

    @Environment(\.appLocale) private var appLocale

    private var name: String { invite.isLink ? t("settingsMore.inviteLinkClipLabel") : invite.email }
    private var resendKey: String { invite.isLink ? "settingsMore.newInviteLink" : "settingsMore.resendInvite" }
    private var canResend: Bool { invite.allowed_actions?.contains("resend") == true }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        let expired = isExpired(invite)
        HStack(alignment: .top, spacing: 8) {
            VStack(alignment: .leading, spacing: 4) {
                WrappingRows(spacing: 8, lineSpacing: 2) {
                    Text(name)
                        .font(.golos(15))
                    if expired {
                        StatusPill(label: t("settingsMore.inviteExpired"), tone: .neutral)
                    }
                }
                RoleField(
                    role: invite.role,
                    enabled: !busy,
                    roles: invite.isLink ? linkRoles : assignableRoles,
                    onSelect: changeRole
                )
                // #521: a note cannot be changed once it is sent, so this is the only
                // place the person who wrote it can read it again.
                if let note = invite.note, !note.isBlank {
                    Text(note)
                        .font(.golos(14))
                        .foregroundStyle(BrandColor.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 4)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if expired, canResend {
                Button(t(resendKey)) { resend() }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(busy)
            }
            RowMenu(
                name: name,
                actions: [
                    RecordAction(
                        id: "copy-link",
                        labelKey: "settingsMore.copyLink",
                        group: .primary,
                        allowed: !expired && !invite.isLink
                    ),
                    RecordAction(
                        id: "resend",
                        labelKey: resendKey,
                        group: .primary,
                        allowed: canResend && !expired
                    ),
                    // #722: no cancelling where the server will not take it.
                    RecordAction(
                        id: "cancel",
                        labelKey: "settingsMore.revoke",
                        group: .danger,
                        allowed: invite.allowed_actions.allows("revoke"),
                        destructive: true
                    ),
                ],
                onSelect: { action in
                    switch action {
                    case "copy-link":
                        copyToClipboard(inviteLink(invite.id))
                        scope.showMessage(t("settingsMore.inviteLinkCopied"))
                    case "resend": resend()
                    default: cancel()
                    }
                }
            )
            .padding(.vertical, -7)
            .disabled(busy)
        }
        .padding(.vertical, 8)
        .sheet(item: $sharing) { invite in
            ShareSheet(item: invite.text) { _ in sharing = nil }
        }
    }

    private func resend() {
        change {
            guard let link = try await scope.repo.resendInvite(scope.companyId, inviteId: invite.id).link else {
                return "settingsMore.inviteResent"
            }
            sharing = InviteToShare(company: companyName, link: link, locale: appLocale)
            return nil
        }
    }

    private func changeRole(_ role: String) {
        guard role != invite.role else { return }
        change {
            try await scope.repo.changeInviteRole(scope.companyId, inviteId: invite.id, role: role)
            return nil
        }
    }

    private func cancel() {
        change {
            try await scope.repo.revokeInvite(scope.companyId, inviteId: invite.id)
            return "settingsMore.inviteRevoked"
        }
    }

    /// `work` answers with what to say, or nil when the screen already shows it.
    private func change(_ work: @MainActor @escaping () async throws -> String?) {
        busy = true
        Task {
            do {
                if let doneKey = try await work() { scope.showMessage(t(doneKey)) }
                onChanged()
            } catch {
                scope.showMessage(error.userMessage)
            }
            busy = false
        }
    }
}

/// The "⋯" at the end of a person's or an invite's row.
private struct RowMenu: View {
    let name: String
    let actions: [RecordAction]
    let onSelect: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if actions.contains(where: \.allowed) {
            Menu {
                RecordMenuContent(actions: actions, onSelect: { action, _ in onSelect(action) })
            } label: {
                Image(systemName: "ellipsis")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted600)
                    .frame(width: 44, height: 44, alignment: .trailing)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(AppStrings.translate(appLocale, "recordMenu.moreActionsFor", ["name": name]))
        }
    }
}

/// #348 — what this person reaches on every number, and why.
///
/// A SHEET, not a section on the team list. Most workspaces have one to three
/// numbers and several people; inlining this would put a paragraph under every
/// row to answer a question an owner asks about one person, occasionally.
///
/// RESTRICTED ROWS FIRST. Somebody opening this is checking a suspicion, not
/// reading a report, and a list that opens with unrestricted rows buries the one
/// that answers them.
///
/// The reason line is the feature rather than decoration: PORTAL-UX §3.1 asks a
/// card to name the signal that placed it, and here the signal is the whole
/// screen. It also has to tell apart two states that read alike and are not —
/// nobody has restricted this number, versus somebody did and left this person
/// out.
@MainActor
private struct MemberAccessSheet: View {
    let scope: SettingsScope
    let member: Member
    let name: String

    @State private var rows: [NumberAccessExplanation]?
    @State private var failed = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(t("settingsMore.memberNumbersDesc"))
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted500)
                    PaperCard {
                        if failed {
                            quiet(t("settingsMore.memberAccessFailed"))
                        } else if let rows {
                            if rows.isEmpty {
                                quiet(t("settingsMore.noNumbersInWorkspace"))
                            } else {
                                ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                                    if index > 0 { RowDivider() }
                                    accessRow(row)
                                }
                            }
                        } else {
                            quiet(t("settingsMore.checking"))
                        }
                    }
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 12)
                .contentMaxWidth()
            }
            .background(BrandColor.canvas)
            .navigationTitle(t("settingsMore.memberNumbersTitle", ["name": name]))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction(placement: .confirmationAction) {
                    Button(t("settingsMore.done")) { dismiss() }
                }
            }
        }
        .task {
            do {
                let answer = try await scope.repo.memberNumberAccess(
                    scope.companyId,
                    userId: member.user_id
                )
                rows = answer.numbers.sortedForOwner()
            } catch {
                failed = true
            }
        }
    }

    private func quiet(_ text: String) -> some View {
        Text(text)
            .font(.golos(12.5))
            .foregroundStyle(BrandColor.muted500)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 15)
            .padding(.vertical, 13)
    }

    private func accessRow(_ row: NumberAccessExplanation) -> some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 1) {
                CopyablePhoneNumber(
                    number: row.number_e164,
                    label: row.number_e164 ?? t("settingsMore.aNumber")
                )
                    .font(.golos(13.5))
                    .foregroundStyle(BrandColor.ink)
                Text(numberAccessReason(row.decided_by, row.principal, locale: appLocale))
                    .font(.golos(11.5))
                    .foregroundStyle(BrandColor.muted500)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            // Muted rather than red for a restriction: this is a settings
            // readout, not an alarm, and most restrictions are somebody's
            // deliberate choice.
            StatusPill(
                label: numberAccessLevelLabel(row.level, locale: appLocale),
                tone: numberAccessIsRestricted(row.level) ? .neutral : .positive
            )
        }
        .padding(.horizontal, 15)
        .padding(.vertical, 11)
    }
}
