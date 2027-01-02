import Foundation

/// What a conversation last said, as a list row shows it. Empty when there is
/// nothing to show.
func messagePreview(_ last: ConversationSnippet?, locale: String?) -> String {
    guard let last else { return "" }
    // Name what arrived: a voice message is not a "Photo".
    let body: String
    if last.body.isBlank && last.has_attachments {
        body = attachmentLabel(
            kind: last.attachment_kind.map { MediaKind(rawValue: $0) ?? .file },
            count: last.attachment_count ?? 1,
            locale: locale
        )
    } else {
        body = last.body
    }
    switch last.direction {
    case "note":
        return AppStrings.translate(locale, "inbox.rowPreviewNote", ["body": body])
    // Whose turn it is, at a glance: without this a row you already answered
    // looks exactly like one still waiting.
    case "outbound":
        if last.automated == true { return AppStrings.translate(locale, "inbox.rowPreviewAutomatic", ["body": body]) }
        guard let sender = last.sent_by_name else { return AppStrings.translate(locale, "inbox.rowPreviewYou", ["body": body]) }
        // The first name alone, so what was said keeps its room.
        let first = sender.split(separator: " ").first.map(String.init) ?? AppStrings.translate(locale, "inbox.teammateFallback")
        return AppStrings.translate(locale, "inbox.rowPreviewColleague", ["name": first, "body": body])
    default:
        return body
    }
}
