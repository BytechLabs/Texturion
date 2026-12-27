import SwiftUI

/// A part of the contact page that something else can open it at.
enum ContactPlace: Hashable {
    /// The Edit form, at their time zone.
    case timezone
    case tasks, files, calls, conversations, activity
}

/// One line on the contact page that opens the list it names where it stands.
struct ContactFold<Content: View>: View {
    let title: String
    @Binding var isOpen: Bool
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            FoldRow(label: title, font: .golos(15, weight: .semibold), inset: 0, isOpen: $isOpen)
            if isOpen {
                content()
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.bottom, 12)
            }
        }
    }
}

/// The lists behind the contact page's lines. A line that would open on nothing isn't there.
struct ContactFolds: View {
    let graph: AppGraph
    let companyId: String
    let contactId: String
    let contactName: String
    let isBlocked: Bool
    let conversations: [ConversationListItem]
    @Binding var open: Set<ContactPlace>
    let onOpenConversation: (@MainActor (String) -> Void)?
    /// A list that was opened has its height.
    let onReady: @MainActor (ContactPlace) -> Void

    @State private var showsAll = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func isOpen(_ place: ContactPlace) -> Binding<Bool> {
        Binding(
            get: { open.contains(place) },
            set: { if $0 { open.insert(place) } else { open.remove(place) } }
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ContactFilesSection(
                graph: graph,
                companyId: companyId,
                contactId: contactId,
                contactName: contactName,
                isOpen: isOpen(.files),
                onReady: { onReady(.files) }
            )
            .id(ContactPlace.files)
            ContactCallsSection(
                graph: graph,
                companyId: companyId,
                contactId: contactId,
                isBlocked: isBlocked,
                isOpen: isOpen(.calls),
                onReady: { onReady(.calls) }
            )
            .id(ContactPlace.calls)
            if conversations.count > 1 {
                ContactFold(title: t("contactsTasks.tabConversations"), isOpen: isOpen(.conversations)) {
                    ForEach(cappedContactRows(conversations, showAll: showsAll), id: \.id) { row in
                        ConversationLine(row: row, onOpen: onOpenConversation)
                    }
                    if !showsAll, conversations.count > contactListCap {
                        ContactShowAll(count: conversations.count) { showsAll = true }
                    }
                }
                .id(ContactPlace.conversations)
                .onAppear { onReady(.conversations) }
            }
            ContactFold(title: t("thread.whatHappened"), isOpen: isOpen(.activity)) {
                ActivityTimelineView(
                    graph: graph,
                    companyId: companyId,
                    recordType: .contact,
                    recordId: contactId,
                    onOpenConversation: openThread,
                    onOpenTask: { AppRouter.shared.openTaskId = $0 },
                    isCompact: true,
                    onLoaded: { onReady(.activity) }
                )
            }
            .id(ContactPlace.activity)
        }
    }

    private var openThread: (@MainActor (String, String?) -> Void)? {
        guard let go = onOpenConversation else { return nil }
        return { conversationId, _ in go(conversationId) }
    }
}

struct ContactShowAll: View {
    let count: Int
    let action: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button(
            AppStrings.translate(appLocale, "contactsTasks.showAll", ["count": String(count)]), action: action
        )
        .buttonStyle(.secondary)
        .controlSize(.small)
        .frame(minHeight: 44)
    }
}
