import SwiftUI

private struct BlockedNumbers {
    let senders: [BlockedSender]
    let nameByUserId: [String: String]
}

@MainActor
struct BlockedNumbersSectionView: View {
    let scope: SettingsScope

    @State private var state: LoadState<BlockedNumbers> = .loading
    @State private var tries = 0
    @State private var target: BlockedSender?
    @State private var isUnblocking = false
    @State private var unblockError: String?

    @Environment(\.appLocale) private var appLocale

    private var messaging: MessagingRepository { MessagingRepository(api: scope.graph.api) }

    var body: some View {
        Group {
            switch state {
            case .loading:
                ListSkeleton(rows: 3, lines: 2, inset: 0)
                    .frame(height: 200)
            case .failed(let message):
                LoadError(message: message) { tries += 1 }
                    .frame(height: 200)
            case .ready(let blocked) where blocked.senders.isEmpty:
                EmptyState(
                    title: t("settingsMore.blockedNumbersEmpty"),
                    description: t("settingsMore.blockedNumbersEmptyBody"),
                    systemImage: "nosign",
                    fill: false
                )
            case .ready(let blocked):
                list(blocked)
            }
        }
        .task(id: "\(scope.companyId)|\(tries)") { await load() }
    }

    private func list(_ blocked: BlockedNumbers) -> some View {
        SettingsCard(
            title: t("settingsMore.sectionBlockedNumbers"),
            anchor: "blocked-list",
            description: t("settingsMore.blockedNumbersIntro")
        ) {
            VStack(alignment: .leading, spacing: 0) {
                CallEffectNote(scope: scope, reason: "blocked")
                ForEach(Array(blocked.senders.enumerated()), id: \.element.id) { index, sender in
                    if index > 0 { RowDivider() }
                    ItemRow(
                        title: sender.title,
                        copyValue: sender.phone_e164,
                        detail: sender.numberUnderTitle.map { TimedText(visible: $0, spoken: $0) },
                        onOpen: { target = sender }
                    )
                }
            }
        }
        .sheet(item: $target, onDismiss: { unblockError = nil }) { sender in
            ConfirmSheet(
                title: sender.title,
                message: detail(sender, blockedBy: sender.blocked_by.flatMap { blocked.nameByUserId[$0] }),
                confirmLabel: t("settingsMore.blockedNumbersUnblock"),
                pending: isUnblocking,
                error: unblockError,
                onConfirm: { unblock(sender, in: blocked) },
                onDismiss: { target = nil }
            )
        }
    }

    /// Who blocked it, when and why, under the number when the title is a name.
    private func detail(_ sender: BlockedSender, blockedBy: String?) -> String {
        let date = TimestampFormat.longDate(sender.created_at, locale: appLocale)
        let blocked = date.map { date in
            guard let blockedBy, !blockedBy.isBlank else {
                return t("settingsMore.blockedNumbersOn", ["date": date])
            }
            return t("settingsMore.blockedNumbersBy", ["name": blockedBy, "date": date])
        }
        let reason = sender.reason.map { t("settingsMore.blockedNumbersReason", ["reason": $0]) }
        return [sender.numberUnderTitle, blocked, reason].compactMap { $0 }.joined(separator: "\n")
    }

    private func unblock(_ sender: BlockedSender, in blocked: BlockedNumbers) {
        isUnblocking = true
        unblockError = nil
        Task {
            defer { isUnblocking = false }
            do {
                try await messaging.unblockSender(companyId: scope.companyId, id: sender.id)
                Haptics.confirm()
                target = nil
                state = .ready(
                    BlockedNumbers(
                        senders: blocked.senders.filter { $0.id != sender.id },
                        nameByUserId: blocked.nameByUserId
                    )
                )
                scope.showMessage(t("thread.numberUnblocked"))
            } catch {
                unblockError = error.userMessage
            }
        }
    }

    private func load() async {
        state = .loading
        let companyId = scope.companyId
        let messaging = self.messaging
        let repo = scope.repo
        do {
            async let senders = messaging.blockedSenders(companyId: companyId)
            async let members = repo.members(companyId)
            let people = try await members.data.map { ($0.user_id, $0.display_name) }
            state = .ready(
                BlockedNumbers(
                    senders: try await senders,
                    nameByUserId: Dictionary(people, uniquingKeysWith: { first, _ in first })
                )
            )
        } catch is CancellationError {
            return
        } catch {
            state = .failed(error.userMessage)
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

private extension BlockedSender {
    var title: String {
        guard let contact_name, !contact_name.isBlank else { return formatPhone(phone_e164) }
        return contact_name
    }

    var numberUnderTitle: String? {
        let number = formatPhone(phone_e164)
        return number == title ? nil : number
    }
}
