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
                    if index > 0 { Divider() }
                    BlockedNumberRow(
                        scope: scope,
                        messaging: messaging,
                        sender: sender,
                        blockedBy: sender.blocked_by.flatMap { blocked.nameByUserId[$0] }
                    )
                }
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

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

/// Stays after unblocking, with Block in its place, so a wrong tap can be put back.
@MainActor
private struct BlockedNumberRow: View {
    let scope: SettingsScope
    let messaging: MessagingRepository
    let sender: BlockedSender
    let blockedBy: String?

    @State private var blockId: String?
    @State private var busy = false

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        messaging: MessagingRepository,
        sender: BlockedSender,
        blockedBy: String?
    ) {
        self.scope = scope
        self.messaging = messaging
        self.sender = sender
        self.blockedBy = blockedBy
        _blockId = State(initialValue: sender.id)
    }

    private var name: String? {
        guard let name = sender.contact_name, !name.isBlank else { return nil }
        return name
    }

    private var blockedLine: String? {
        guard blockId != nil,
              let date = TimestampFormat.longDate(sender.created_at, locale: appLocale)
        else { return nil }
        guard let blockedBy, !blockedBy.isBlank else {
            return t("settingsMore.blockedNumbersOn", ["date": date])
        }
        return t("settingsMore.blockedNumbersBy", ["name": blockedBy, "date": date])
    }

    var body: some View {
        let action = t(blockId == nil ? "settingsMore.blockedNumbersBlock" : "settingsMore.blockedNumbersUnblock")
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                if let name {
                    Text(name)
                        .font(.golos(15))
                        .foregroundStyle(BrandColor.ink)
                }
                CopyablePhoneNumber(number: sender.phone_e164)
                    .font(.golos(name == nil ? 15 : 13))
                    .foregroundStyle(BrandColor.ink)
                if let blockedLine { detail(blockedLine) }
                if let reason = sender.reason {
                    detail(t("settingsMore.blockedNumbersReason", ["reason": reason]))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(action) { toggle() }
                .font(.golos(14, weight: .semibold))
                .foregroundStyle(BrandColor.olive)
                .buttonStyle(.plain)
                .frame(minWidth: 44, minHeight: 44)
                .disabled(busy)
                .accessibilityLabel("\(action) \(formatPhone(sender.phone_e164))")
        }
        .padding(.vertical, 8)
    }

    private func detail(_ text: String) -> some View {
        Text(text)
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
    }

    private func toggle() {
        busy = true
        Task {
            do {
                if let blocked = blockId {
                    try await messaging.unblockSender(companyId: scope.companyId, id: blocked)
                    blockId = nil
                } else {
                    blockId = try await messaging.blockSender(
                        companyId: scope.companyId, phoneE164: sender.phone_e164
                    ).id
                }
                Haptics.confirm()
            } catch {
                scope.showMessage(error.userMessage)
            }
            busy = false
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
