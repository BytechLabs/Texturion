import SwiftUI

/// One person on the team. Pressing them opens their role, their numbers and removing them.
@MainActor
struct MemberRow: View {
    let scope: SettingsScope
    let member: Member
    let teammates: [Member]
    let onChanged: @MainActor () -> Void

    @State private var isOpen = false

    @Environment(\.appLocale) private var appLocale

    private var name: String {
        member.display_name.isBlank
            ? AppStrings.translate(appLocale, "settingsMore.teammate") : member.display_name
    }

    private var title: String {
        guard member.user_id == scope.me.user_id else { return name }
        return AppStrings.translate(appLocale, "settingsMore.nameYou", ["name": name])
    }

    /// The owner has every number, and the role moves only by handing the workspace over.
    private var open: (@MainActor () -> Void)? {
        guard SettingsRoleGate.canChangeRoleOf(actorRole: scope.role, target: member) else { return nil }
        return { isOpen = true }
    }

    var body: some View {
        ItemRow(
            title: title,
            detail: plainText(roleLabel(member.role, appLocale)),
            onOpen: open,
            leading: { InitialsAvatar(name: name, size: 36) },
            sign: { EmptyView() }
        )
        .sheet(isPresented: $isOpen) {
            PersonSheet(scope: scope, member: member, name: name, teammates: teammates, onChanged: onChanged)
        }
    }
}

/// One sheet whose content changes, because SwiftUI can drop a second sheet shown as the first closes.
@MainActor
struct PersonSheet: View {
    private enum Page {
        case person
        case removing
        /// A role that asks something first.
        case newRole(RoleChange)
    }

    let scope: SettingsScope
    let member: Member
    let name: String
    let teammates: [Member]
    let onChanged: @MainActor () -> Void

    @State private var page = Page.person
    @State private var busy = false
    @State private var failure: String?
    @State private var holdings: MemberHoldings?
    @State private var loading = true
    /// Whoever changes the role, as when removing somebody. Nobody takes over from themselves.
    @State private var takesOver: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        scope: SettingsScope, member: Member, name: String, teammates: [Member],
        onChanged: @escaping @MainActor () -> Void
    ) {
        self.scope = scope
        self.member = member
        self.name = name
        self.teammates = teammates
        self.onChanged = onChanged
        _takesOver = State(initialValue: member.user_id == scope.me.user_id ? nil : scope.me.user_id)
    }

    private var isSelf: Bool { member.user_id == scope.me.user_id }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        switch page {
        case .person:
            person
        case .removing:
            RemoveMemberSheet(
                scope: scope,
                member: member,
                name: name,
                teammates: teammates,
                onDismiss: { dismiss() },
                onRemoved: {
                    dismiss()
                    scope.showMessage(t("settingsMore.memberRemoved", ["name": name]))
                    onChanged()
                }
            )
        case .newRole(let change):
            RoleChangeSheet(
                change: change, holdings: holdings, loading: loading, teammates: teammates,
                meUserId: scope.me.user_id, pending: busy, error: failure, takesOver: $takesOver,
                onConfirm: { save(change) },
                onDismiss: {
                    failure = nil
                    page = .person
                }
            )
        }
    }

    private var person: some View {
        SettingSheet(title: name) {
            RoleField(role: member.role, enabled: !busy) { role in
                let change = RoleChange(member: member, name: name, isSelf: isSelf, role: role)
                if change.givesUp || (change.stopsAnswering && (loading || holdings?.any == true)) {
                    failure = nil
                    page = .newRole(change)
                } else {
                    save(change)
                }
            }
            InlineError(failure)
            MemberNumbers(scope: scope, member: member)
                .padding(.top, 20)
            if SettingsRoleGate.canRemove(actorRole: scope.role, target: member, selfUserId: scope.me.user_id) {
                Button(t("settingsMore.removeFromTeam")) { page = .removing }
                    .buttonStyle(.secondary(BrandColor.destructive))
                    .padding(.top, 20)
            }
        }
        .task {
            // Not knowing what they hold stops nothing: the work still goes to `takesOver`.
            holdings = try? await scope.repo.memberHoldings(scope.companyId, memberId: member.id)
            loading = false
        }
    }

    private func save(_ change: RoleChange) {
        let role = change.role
        guard role != member.role else { return }
        Haptics.tap()
        busy = true
        failure = nil
        Task {
            do {
                _ = try await scope.repo.setMemberRole(
                    scope.companyId, memberId: member.id, role: role, confirmLosingAccess: change.givesUp,
                    handOver: change.stopsAnswering ? HandOver(to: takesOver) : nil
                )
                let said = ["name": name, "role": roleLabel(role, appLocale).lowercased()]
                scope.showMessage(t("settingsMore.roleChanged", said))
                if case .newRole = page { dismiss() }
                onChanged()
            } catch {
                failure = error.userMessage
            }
            busy = false
        }
    }
}
