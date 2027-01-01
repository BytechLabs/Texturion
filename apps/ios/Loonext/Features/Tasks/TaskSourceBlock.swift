import SwiftUI

/// The text, note or call a task was made from. Pressing it opens the conversation or the call.
struct TaskSourceBlock: View {
    let task: TaskDetail
    /// Nil where there is nowhere to go.
    let onOpen: (@MainActor (TaskSourceLink) -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if let onOpen, let link {
            Button { onOpen(link) } label: { block(link.label) }
                .buttonStyle(.plain)
        } else {
            block(nil)
        }
    }

    private var link: TaskSourceLink? {
        taskSourceLink(
            conversationId: task.conversation_id,
            messageId: task.message_id,
            source: task.source,
            call: task.source_call,
            sourceMessageDirection: task.source_message?.direction,
            contactName: task.contact?.name,
            locale: appLocale
        )
    }

    private func block(_ label: String?) -> some View {
        // "From a text" alone when the name already says what they wrote.
        let words = task.source_message.flatMap { message in
            label == nil || TaskName.saysMore(message.body, than: task.title) ? message.body : nil
        }
        let boxed = words != nil || task.source_call != nil
        return VStack(alignment: .leading, spacing: 6) {
            if let label {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(label)
                        .font(.golos(13))
                    Image(systemName: "arrow.up.right")
                        .font(.scaled(IconSize.small))
                        .accessibilityHidden(true)
                }
                .foregroundStyle(BrandColor.muted600)
            }
            if let words {
                Text(words.isBlank ? AppStrings.translate(appLocale, "contactsTasks.aPhoto") : words)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
            }
            if let call = task.source_call {
                let meta = taskCallMeta(call, locale: appLocale)
                Text(meta.visible)
                    .spokenAs(meta)
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.muted700)
                if call.has_voicemail {
                    Text(AppStrings.translate(appLocale, "contactsTasks.callVoicemailLeft"))
                        .font(.golos(14))
                        .foregroundStyle(BrandColor.muted700)
                }
            }
        }
        .multilineTextAlignment(.leading)
        .padding(boxed ? 12 : 0)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background(boxed ? BrandColor.insetDeep : .clear, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .contentShape(Rectangle())
    }
}
