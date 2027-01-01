import SwiftUI

/// Where somebody's open work goes. Nil is nobody: then the crew sees it.
struct HandOver: Sendable {
    let to: String?
}

extension MemberHoldings {
    var any: Bool { conversations + tasks > 0 }
}

/// "Who takes over 1 conversation and 3 tasks?" Nothing for somebody without open work.
struct TakesOver: View {
    let holdings: MemberHoldings?
    /// Everybody else still on the team.
    let teammates: [Member]
    let meUserId: String
    let enabled: Bool
    @Binding var selected: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if !work.isEmpty {
            let question = t("settingsMore.takesOver", ["work": listed(work, locale: appLocale)])
            VStack(alignment: .leading, spacing: 6) {
                Text(question)
                    .font(.golos(14, weight: .medium))
                SelectField(options: choices, selected: selected, label: question, enabled: enabled) { selected = $0 }
            }
            .padding(.top, 16)
        }
    }

    /// Everybody who can do the work, then nobody.
    private var choices: [SelectOption<String?>] {
        var choices: [SelectOption<String?>] = teammates.workers().map { mate in
            let name = mate.display_name.isBlank ? t("settingsMore.teammate") : mate.display_name
            return SelectOption(mate.user_id, title: mate.user_id == meUserId ? t("settingsMore.nameYou", ["name": name]) : name)
        }
        choices.append(SelectOption(nil, title: t("settingsMore.nobodyYet")))
        return choices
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

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

/// A role that asks something before it changes.
struct RoleChange {
    let member: Member
    let name: String
    let isSelf: Bool
    let role: String

    /// #538: a lesser role for yourself is one you can't take back.
    var givesUp: Bool { isSelf && SelfDowngrade.isDowngrade(from: member.role, to: role) }

    /// From now on they can't answer customers, so somebody else takes their open work (D348).
    var stopsAnswering: Bool {
        MemberRole.has(member.role, Capability.conversationsSend) && !MemberRole.has(role, Capability.conversationsSend)
    }
}

struct RoleChangeSheet: View {
    let change: RoleChange
    /// Nil until it is known.
    let holdings: MemberHoldings?
    let loading: Bool
    let teammates: [Member]
    let meUserId: String
    let pending: Bool
    let error: String?
    @Binding var takesOver: String?
    let onConfirm: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let role = roleLabel(change.role, appLocale)
        ConfirmSheet(
            title: change.givesUp
                ? t("settingsMore.giveUpAccessTitle")
                : t("settingsMore.changeRoleTitle", ["name": change.name, "role": role]),
            // From the shared rule, so the phone, the laptop and the server agree about what a role costs.
            message: change.givesUp
                ? SelfDowngrade.warning(from: change.member.role, to: change.role, locale: appLocale) : nil,
            confirmLabel: change.givesUp
                ? t("settingsMore.changeToRole", ["role": role]) : t("settingsMore.changeRole"),
            destructive: change.givesUp,
            pending: pending,
            error: error,
            confirmEnabled: !(change.stopsAnswering && loading),
            dismissLabel: change.givesUp ? t("settingsMore.keepMyAccess") : nil,
            onConfirm: onConfirm,
            onDismiss: onDismiss
        ) {
            if change.stopsAnswering {
                TakesOver(
                    holdings: holdings, teammates: teammates, meUserId: meUserId,
                    enabled: !pending, selected: $takesOver
                )
            }
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
