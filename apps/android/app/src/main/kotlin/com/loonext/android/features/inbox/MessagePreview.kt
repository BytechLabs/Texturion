package com.loonext.android.features.inbox

import androidx.compose.runtime.Composable
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ConversationSnippet
import com.loonext.android.features.compose.attachmentLabel
import com.loonext.android.features.compose.mmsKindFromName

/** What a conversation last said, as a list row shows it. Empty when there is nothing to show. */
@Composable
internal fun messagePreview(last: ConversationSnippet?): String {
    if (last == null) return ""
    // Name what arrived: a voice message is not a "Photo".
    val body = if (last.body.isBlank() && last.has_attachments) {
        attachmentLabel(mmsKindFromName(last.attachment_kind), last.attachment_count ?: 1, LocalAppLocale.current)
    } else {
        last.body
    }
    return when (last.direction) {
        "note" -> t("inbox.rowPreviewNote", "body" to body)
        // Whose turn it is, at a glance: without this a row you already answered
        // looks exactly like one still waiting.
        "outbound" -> when {
            last.automated -> t("inbox.rowPreviewAutomatic", "body" to body)
            last.sent_by_name == null -> t("inbox.rowPreviewYou", "body" to body)
            else -> {
                // The first name alone, so what was said keeps its room.
                val first = last.sent_by_name.trim().substringBefore(' ').ifEmpty { t("inbox.teammateFallback") }
                t("inbox.rowPreviewColleague", "name" to first, "body" to body)
            }
        }
        else -> body
    }
}
