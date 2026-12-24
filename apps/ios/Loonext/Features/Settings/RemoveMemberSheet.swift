import SwiftUI

/// Removes somebody, and asks who takes over when they have open work.
struct RemoveMemberSheet: View {
    let scope: SettingsScope
    let member: Member
    let name: String
    /// Everybody else still on the team.
    let teammates: [Member]
    let onDismiss: @MainActor () -> Void
    let onRemoved: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var holdings: MemberHoldings?
    @State private var loading = true
    @State private var takesOver: String?
    @State private var removing = false
    @State private var error: String?

    init(
        scope: SettingsScope,
        member: Member,
        name: String,
        teammates: [Member],
        onDismiss: @escaping @MainActor () -> Void,
        onRemoved: @escaping @MainActor () -> Void
    ) {
        self.scope = scope
        self.member = member
        self.name = name
        self.teammates = teammates
        self.onDismiss = onDismiss
        self.onRemoved = onRemoved
        _takesOver = State(initialValue: scope.me.user_id)
    }

    var body: some View {
        ConfirmSheet(
            title: t("settingsMore.removeTitle", ["name": name]),
            message: t("settingsMore.removeBody"),
            confirmLabel: t("settingsMore.remove"),
            destructive: true,
            pending: removing,
            error: error,
            confirmEnabled: !loading,
            onConfirm: { remove() },
            onDismiss: onDismiss
        ) {
            if !work.isEmpty { takesOverField }
        }
        .task {
            // Not knowing what they hold doesn't stop the removal: the work still goes to `takesOver`.
            holdings = try? await scope.repo.memberHoldings(scope.companyId, memberId: member.id)
            loading = false
        }
    }

    private var takesOverField: some View {
        let list = ListFormatter()
        list.locale = Locale(identifier: appLocale)
        let question = t("settingsMore.takesOver", ["work": list.string(from: work) ?? ""])
        return VStack(alignment: .leading, spacing: 6) {
            Text(question)
                .font(.subheadline.weight(.medium))
            SelectField(
                options: choices,
                selected: takesOver,
                label: question,
                enabled: !removing
            ) { takesOver = $0 }
            if takesOver == nil, let owner, let holdings, holdings.bookings > 0 {
                Text(t("settingsMore.bookingsToOwner", ["name": nameOf(owner)]))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.top, 16)
    }

    /// Everybody who can do the work, then nobody.
    private var choices: [SelectOption<String?>] {
        let workers = teammates.filter { MemberRole.has($0.role, Capability.conversationsNote) }
        var choices: [SelectOption<String?>] = workers.map { mate in
            let isMe = mate.user_id == scope.me.user_id
            return SelectOption(mate.user_id, title: isMe ? t("settingsMore.nameYou", ["name": nameOf(mate)]) : nameOf(mate))
        }
        choices.append(SelectOption(nil, title: t("settingsMore.nobodyYet")))
        return choices
    }

    private var owner: Member? {
        teammates.first { $0.role == MemberRole.owner }
    }

    private var work: [String] {
        guard let holdings else { return [] }
        var parts: [String] = []
        if holdings.conversations > 0 {
            parts.append(t(
                holdings.conversations == 1 ? "domain.contactConversationOne" : "domain.contactConversationMany",
                ["count": String(holdings.conversations)]
            ))
        }
        if holdings.tasks > 0 {
            parts.append(t(
                holdings.tasks == 1 ? "settingsMore.taskOne" : "settingsMore.taskMany",
                ["count": String(holdings.tasks)]
            ))
        }
        return parts
    }

    private func nameOf(_ mate: Member) -> String {
        mate.display_name.isBlank ? t("settingsMore.teammate") : mate.display_name
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func remove() {
        removing = true
        error = nil
        Task {
            do {
                try await scope.repo.removeMember(scope.companyId, memberId: member.id, takesOver: takesOver)
                onRemoved()
            } catch let failure {
                error = failure.userMessage
            }
            removing = false
        }
    }
}
