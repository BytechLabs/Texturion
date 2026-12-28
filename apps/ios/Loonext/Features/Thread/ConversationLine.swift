import SwiftUI

/// One of a customer's conversations: how it ended, how it stands and when it last moved.
struct ConversationLine: View {
    let row: ConversationListItem
    /// Nil where there is no way to it, and then the row is only words.
    let onOpen: (@MainActor (String) -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if let onOpen {
            Button { onOpen(row.id) } label: { words }
                .buttonStyle(.plain)
        } else {
            words
        }
    }

    private var words: some View {
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 1) {
                Text(snippet)
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(1)
                Text(statusLabel(row.status, locale: appLocale))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted500)
            }
            Spacer(minLength: 0)
            Text(relativeTime(row.last_message_at))
                .exactTime(row.last_message_at)
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted500)
            if onOpen != nil { RowChevron() }
        }
        .padding(.vertical, 8)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }

    private var snippet: String {
        guard let body = row.last_message?.body, !body.isBlank else {
            return AppStrings.translate(appLocale, "thread.conversationFallback")
        }
        return body
    }
}
