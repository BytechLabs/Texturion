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
        /// #538: a lesser role somebody asked to give themselves, which they can't take back.
        case givingUp(String)
    }

    let scope: SettingsScope
    let member: Member
    let name: String
    let teammates: [Member]
    let onChanged: @MainActor () -> Void

    @State private var page = Page.person
    @State private var busy = false
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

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
        case .givingUp(let role):
            ConfirmSheet(
                title: t("settingsMore.giveUpAccessTitle"),
                // From the shared rule, so the phone, the laptop and the server agree about what a role costs.
                message: SelfDowngrade.warning(from: member.role, to: role, locale: appLocale) ?? "",
                confirmLabel: t("settingsMore.makeMeRole", ["role": roleLabel(role, appLocale).lowercased()]),
                destructive: true,
                pending: busy,
                error: failure,
                dismissLabel: t("settingsMore.keepMyAccess"),
                onConfirm: { change(to: role, acknowledged: true) },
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
                if isSelf, SelfDowngrade.isDowngrade(from: member.role, to: role) {
                    page = .givingUp(role)
                } else {
                    change(to: role)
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
    }

    private func change(to role: String, acknowledged: Bool = false) {
        guard role != member.role else { return }
        Haptics.tap()
        busy = true
        failure = nil
        Task {
            do {
                _ = try await scope.repo.setMemberRole(
                    scope.companyId, memberId: member.id, role: role, confirmLosingAccess: acknowledged
                )
                let said = ["name": name, "role": roleLabel(role, appLocale).lowercased()]
                scope.showMessage(t("settingsMore.roleChanged", said))
                if acknowledged { dismiss() }
                onChanged()
            } catch {
                failure = error.userMessage
            }
            busy = false
        }
    }
}
