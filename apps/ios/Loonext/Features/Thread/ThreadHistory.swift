import SwiftUI

/// What happened in a conversation that nobody said (D241): who took it, closed it,
/// quoted it or got paid, newest first. It used to sit between the texts.
///
/// Mirrors `apps/web/src/components/thread/history.tsx`.
struct ThreadHistory: View {
    let controller: ThreadController
    let memberNames: [String: String]
    let contactName: String
    /// Every task of the conversation, to say which one a line is about.
    let tasks: [WorkTask]
    let onOpenTask: @MainActor (_ taskId: String) -> Void
    let onOpenMessage: @MainActor (_ messageId: String) -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        let rows = whatHappened(controller.events)
        VStack(alignment: .leading, spacing: 0) {
            Text(t("thread.whatHappened"))
                .font(.golos(15, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .padding(.horizontal, 16)
                .padding(.top, 16)
                .padding(.bottom, 4)
                .accessibilityAddTraits(.isHeader)
            if rows.isEmpty {
                Text(t("thread.nothingHappened"))
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.muted500)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
            }
            ForEach(rows, id: \.id) { row($0) }
            if !controller.eventsExhausted {
                Button(t(controller.loadingEvents ? "activity.loadingMore" : "activity.showEarlier")) {
                    controller.loadOlderEvents()
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(controller.loadingEvents)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func row(_ event: ConversationEvent) -> some View {
        switch eventTarget(of: event) {
        case .openTask(let taskId):
            // A line about a task doesn't say which one, so the task's name leads it.
            let title = tasks.first { $0.id == taskId }?.task.title
            Button { onOpenTask(taskId) } label: { words(event, leading: title) }
                .buttonStyle(.plain)
        case .jumpToMessage(let messageId):
            Button { onOpenMessage(messageId) } label: { words(event, leading: nil) }
                .buttonStyle(.plain)
        case nil:
            words(event, leading: nil).accessibilityElement(children: .combine)
        }
    }

    private func words(_ event: ConversationEvent, leading title: String?) -> some View {
        let sentence = eventLine(
            event,
            memberNames: memberNames,
            contactName: contactName,
            locale: appLocale,
            bodyOf: { id in controller.messages.first { $0.id == id }?.body }
        )
        let time = TimestampFormat.label(event.created_at, style: .long, locale: appLocale)
        return VStack(alignment: .leading, spacing: 1) {
            Text(title ?? sentence)
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
            Text(title == nil ? time : "\(sentence), \(time)")
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted500)
        }
        .multilineTextAlignment(.leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
        .contentShape(Rectangle())
    }
}
