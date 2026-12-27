import SwiftUI

// #716: pins as one row, and Lou's catch-up as one line above the composer.
// Neither stacks chrome above the first message.

// MARK: - Rules

/// Pins newest-pin-first, as the web stack lists them.
func pinsNewestFirst(_ messages: [Message]) -> [Message] {
    messages
        .filter { $0.pinned_at != nil }
        .sorted { ($0.pinned_at ?? "") > ($1.pinned_at ?? "") }
}

/// The newest customer-visible message somebody else sent. The hint comes back
/// when this changes: the member's own reply is not news they need a recap of.
func newestMessageIdFromOthers(_ messages: [Message], meUserId: String) -> String? {
    let others = messages.filter {
        ($0.direction == MessageDirection.inbound || $0.direction == MessageDirection.outbound)
            && $0.sent_by_user_id != meUserId
    }
    let newest = others.max { lhs, rhs in
        let l = parseWireTimestamp(lhs.created_at) ?? Date.distantPast
        let r = parseWireTimestamp(rhs.created_at) ?? Date.distantPast
        return l == r ? lhs.id < rhs.id : l < r
    }
    return newest?.id
}

/// Whether the one-line offer shows: the shared offer rule says so, nothing is
/// being asked or already answered on screen, and the newest message from
/// someone else is one the reader has not already waved the offer off for.
func catchUpHintShown(
    offered: Bool,
    recapOpen: Bool,
    newestFromOthersId: String?,
    answeredId: String?
) -> Bool {
    offered && !recapOpen && newestFromOthersId != nil && answeredId != newestFromOthersId
}

// MARK: - Remembered per conversation

/// Whether each conversation was left with its pins open on this device.
enum PinsOpenStore {
    static func key(_ conversationId: String) -> String {
        "loonext.thread-pins-open.\(conversationId)"
    }

    static func read(_ conversationId: String, defaults: UserDefaults = .standard) -> Bool {
        defaults.bool(forKey: key(conversationId))
    }

    static func write(_ open: Bool, conversationId: String, defaults: UserDefaults = .standard) {
        defaults.set(open, forKey: key(conversationId))
    }
}

/// The message each conversation's catch-up hint was last answered for.
enum CatchUpAnswerStore {
    static func key(_ conversationId: String) -> String {
        "loonext.catch-up-answered.\(conversationId)"
    }

    static func read(_ conversationId: String, defaults: UserDefaults = .standard) -> String? {
        defaults.string(forKey: key(conversationId))
    }

    static func write(_ messageId: String, conversationId: String, defaults: UserDefaults = .standard) {
        defaults.set(messageId, forKey: key(conversationId))
    }
}

// MARK: - Pinned stack

/// What somebody pinned, said in full words on one line (D245): an address, a gate
/// code. Pressing it goes to the message. With several, the newest shows and the rest
/// open under it, which each conversation remembers.
@MainActor
struct PinnedStack: View {
    let conversationId: String
    let pinned: [Message]
    let onJump: @MainActor (String) -> Void

    @State private var isOpen: Bool
    @Environment(\.appLocale) private var appLocale

    init(
        conversationId: String,
        pinned: [Message],
        onJump: @escaping @MainActor (String) -> Void
    ) {
        self.conversationId = conversationId
        self.pinned = pinned
        self.onJump = onJump
        _isOpen = State(initialValue: PinsOpenStore.read(conversationId))
    }

    private var hasSeveral: Bool { pinned.count > 1 }

    var body: some View {
        if let newest = pinned.first {
            VStack(spacing: 0) {
                row(newest)
                if hasSeveral && isOpen {
                    ScrollView {
                        VStack(spacing: 0) {
                            ForEach(pinned.dropFirst(), id: \.id) { row($0) }
                        }
                    }
                    .frame(maxHeight: 144)
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
            .background(BrandColor.paper)
        }
    }

    private func row(_ message: Message) -> some View {
        HStack(spacing: 0) {
            Button { onJump(message.id) } label: {
                HStack(spacing: 10) {
                    Image(systemName: "pin")
                        .font(.scaled(IconSize.small))
                        .foregroundStyle(BrandColor.muted500)
                        .accessibilityHidden(true)
                    Text(noteSnippet(message, locale: appLocale))
                        .font(.golos(15))
                        .foregroundStyle(BrandColor.ink)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if !hasSeveral {
                        Image(systemName: "chevron.right")
                            .font(.scaled(IconSize.small, weight: .medium))
                            .foregroundStyle(BrandColor.muted500)
                            .accessibilityHidden(true)
                    }
                }
                .padding(.leading, 16)
                .padding(.trailing, hasSeveral ? 0 : 16)
                .frame(minHeight: 48)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(AppStrings.translate(appLocale, "thread.pinnedJump"))
            if hasSeveral && message.id == pinned.first?.id { fold }
        }
    }

    private var fold: some View {
        Button {
            withAnimation { isOpen.toggle() }
            PinsOpenStore.write(isOpen, conversationId: conversationId)
        } label: {
            Image(systemName: isOpen ? "chevron.up" : "chevron.down")
                .font(.scaled(IconSize.small, weight: .medium, inside: 48))
                .foregroundStyle(BrandColor.muted500)
                .frame(width: 48, height: 48)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(
            isOpen
                ? AppStrings.translate(appLocale, "thread.collapsePinned")
                : AppStrings.translate(appLocale, "thread.pinnedCount", ["count": String(pinned.count)])
        )
    }
}

// MARK: - Catch-up hint

/// Lou offering a catch-up, as one line above the composer. It asks for nothing
/// by itself: pressing it is what spends a call, and putting it away is never a
/// dead end, because the conversation sheet keeps the same words.
@MainActor
struct CatchUpHint: View {
    let onRecap: @MainActor () -> Void
    let onNotNow: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(spacing: 0) {
            Button(action: onRecap) {
                HStack(spacing: 8) {
                    AiOrb(state: .idle, size: 14)
                    Text(AppStrings.translate(appLocale, "recordMenu.catchUp"))
                        .font(.golos(13.5, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                }
                .padding(.leading, 16)
                .padding(.trailing, 4)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Button(action: onNotNow) {
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small, weight: .medium, inside: 44))
                    .foregroundStyle(BrandColor.muted600)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(AppStrings.translate(appLocale, "thread.notNow"))
        }
        .background(BrandColor.paper, in: Capsule())
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 18)
        .padding(.vertical, 3)
    }
}

extension ThreadCatchUpState {
    /// Nothing has been asked, or the answer was put away.
    var isIdle: Bool {
        if case .idle = self { return true }
        return false
    }
}
