import SwiftUI

/// Something out of the ordinary about a conversation, said by its own sign and one word.
private struct HeaderSign: Identifiable {
    let symbol: String
    let label: String
    var isAlert = false

    var id: String { symbol }
}

/// Who this conversation is with (D245): the name, Call beside the menu, and under the
/// name only what is out of the ordinary, such as that it is closed, put off until
/// Thursday or somebody else's. Assigning it, closing it and the rest are in the menu,
/// drawn from the conversation's one action list (#712).
///
/// Mirrors `apps/web/src/components/thread/thread-header.tsx`.
struct ThreadHeader: View {
    let controller: ThreadController
    let detail: ConversationDetail
    let contactName: String
    let meUserId: String
    let isCalling: Bool
    let onBack: @MainActor () -> Void
    /// What the name opens is open, so there is nowhere on for it to point.
    let isNameOpened: Bool
    /// The name was pressed: their money, tasks, notes and who they are.
    let onOpenCustomer: @MainActor () -> Void
    /// To their details, where the name is typed.
    let onAddName: @MainActor () -> Void
    /// Absent for somebody who can't call this customer (#106), and for a customer who
    /// opted out.
    let onCall: (@MainActor () -> Void)?
    let onOpenMenu: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        HStack(spacing: 0) {
            Button(action: onBack) {
                Image(systemName: "chevron.backward")
                    .font(.scaled(IconSize.large, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("common.back"))
            VStack(alignment: .leading, spacing: 0) {
                name
                underTheName
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let onCall { call(onCall) }
            Button(action: onOpenMenu) {
                Image(systemName: "ellipsis")
                    .font(.scaled(IconSize.large, weight: .medium))
                    .foregroundStyle(BrandColor.muted500)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(t("thread.more"))
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 6)
        .frame(minHeight: 60)
        .background(BrandColor.paper)
    }

    private var name: some View {
        Button(action: onOpenCustomer) {
            HStack(spacing: 4) {
                Text(contactName)
                    .font(.golos(17, weight: .bold))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(1)
                if !isNameOpened {
                    Image(systemName: "chevron.right")
                        .font(.scaled(IconSize.small, weight: .semibold))
                        .foregroundStyle(BrandColor.muted500)
                        .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 4)
            // With nothing under it, the whole height of the bar is the name's.
            .frame(minHeight: isPlain ? 44 : 28)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isHeader)
        .accessibilityHint(t("thread.openCustomer"))
    }

    // MARK: - Under the name

    private var needsName: Bool { detail.contact.name == nil }
    private var isPlain: Bool { signs.isEmpty && whose == nil && !needsName }

    private var signs: [HeaderSign] {
        var signs: [HeaderSign] = []
        // #565: an alert, on the screen its notification opens.
        if isConversationFlaggedUrgent(emergencyAt: detail.emergency_at, closedAt: detail.closed_at) {
            signs.append(HeaderSign(symbol: "exclamationmark.triangle", label: urgentBadgeLabel, isAlert: true))
        }
        if controller.blockedSender != nil {
            signs.append(HeaderSign(symbol: "nosign", label: t("thread.blockedBadge")))
        }
        if controller.threadOptedOut == true {
            signs.append(HeaderSign(symbol: "bubble.left.and.exclamationmark.bubble.right", label: t("thread.optedOut")))
        }
        if detail.is_spam {
            signs.append(HeaderSign(symbol: "xmark.bin", label: t("thread.spam")))
        }
        let status = statusLabel(detail.status, locale: appLocale)
        if detail.status == ConversationStatus.closed {
            signs.append(HeaderSign(symbol: "checkmark.circle", label: status))
        }
        if detail.status == ConversationStatus.waiting {
            signs.append(HeaderSign(symbol: "hourglass", label: status))
        }
        if detail.muted == true {
            let until = detail.muted_until.map {
                t("thread.mutedUntil", ["when": TimestampFormat.label($0, style: .clock, locale: appLocale)])
            }
            signs.append(HeaderSign(symbol: "bell.slash", label: until ?? t("thread.mutedBadge")))
        }
        if detail.followed == true {
            signs.append(HeaderSign(symbol: "bell.badge", label: t("thread.following")))
        }
        if let until = detail.snoozed_until, isSnoozed(until) {
            let lead = SnoozeLead.of(detail.snooze_kind)
            signs.append(HeaderSign(
                symbol: lead == .chase ? "bell" : "alarm",
                label: snoozeReturnLabel(until, lead: lead, locale: appLocale)
            ))
        }
        return signs
    }

    private var whose: String? {
        guard let owner = detail.assigned_user_id else { return nil }
        if owner == meUserId { return t("thread.assignedToYou") }
        let name = controller.members.first { $0.user_id == owner }?.display_name ?? ""
        return t("thread.assignedTo", ["name": name.isBlank ? t("thread.teammate") : name])
    }

    /// Only what is out of the ordinary, and whose it is. An open one of nobody's says nothing.
    @ViewBuilder
    private var underTheName: some View {
        if !isPlain {
            WrappingRows(spacing: 10, lineSpacing: 2) {
                if needsName {
                    Button(t("thread.addName"), action: onAddName)
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                }
                ForEach(signs) { sign in
                    HStack(spacing: 4) {
                        Image(systemName: sign.symbol)
                            .font(.scaled(IconSize.small, weight: .medium))
                            .accessibilityHidden(true)
                        Text(sign.label).font(.golos(13, weight: .semibold))
                    }
                    .foregroundStyle(sign.isAlert ? BrandColor.destructive : BrandColor.ink)
                    .accessibilityElement(children: .combine)
                }
                if let whose {
                    Text(whose)
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted500)
                }
            }
            .padding(.horizontal, 4)
            .padding(.bottom, 2)
        }
    }

    private func call(_ onCall: @escaping @MainActor () -> Void) -> some View {
        Button(action: onCall) {
            Group {
                if isCalling {
                    ProgressView().controlSize(.small)
                } else {
                    Image(systemName: "phone")
                        .font(.scaled(IconSize.large))
                        .foregroundStyle(BrandColor.ink)
                }
            }
            .frame(width: 44, height: 44)
            .background(BrandColor.insetDeep, in: Circle())
        }
        .buttonStyle(.plain)
        .disabled(isCalling)
        .accessibilityLabel(t("thread.callContact", ["name": contactName]))
    }
}
