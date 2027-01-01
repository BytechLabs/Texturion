package com.loonext.android.core.model

import com.loonext.android.core.i18n.AppStrings
import kotlinx.serialization.Serializable

/** #691: what POST /v1/trash/restore brings back. Mirrors the server's kinds. */
object TrashKind {
    const val MESSAGE = "message"
    const val CONVERSATION = "conversation"
    const val CALL = "call"
    const val VOICEMAIL = "voicemail"
    const val CONTACT = "contact"
    const val FILE = "file"
    const val TASK = "task"
}

/** The 200 body of every DELETE: what went to the Trash. */
@Serializable
data class DeletedRecord(
    val kind: String,
    val id: String,
    val linked_tasks: List<TrashLinkedTask> = emptyList(),
)

@Serializable
data class DeletedConversations(val deleted: List<String> = emptyList())

@Serializable
data class TrashLinkedTask(
    val id: String,
    val number: Long,
    val trashed: Boolean = false,
    /** Null from an API that only sends the number. */
    val title: String? = null,
)

@Serializable
data class TrashSourceTasks(val linked_tasks: List<TrashLinkedTask> = emptyList())

@Serializable
data class RestoredRecord(
    val scheduled_missed: Int = 0,
    /** Texts that would tell customers their visit is on again. */
    val offers: List<TextOffer> = emptyList(),
) {
    fun notice(locale: String?, fallback: String): String {
        val key = when (scheduled_missed) {
            0 -> fallback
            1 -> "trash.restoredOneMissed"
            else -> "trash.restoredManyMissed"
        }
        return AppStrings.translate(locale, key, mapOf("count" to scheduled_missed.toString()))
    }
}

/** #691: deleting is its own permission, held by owners and admins by default. */
fun canDeleteRecords(role: String?): Boolean = MemberRole.has(role, Capability.RECORDS_DELETE)

/** Deleting a file: whoever added it, or whoever may delete records. The server checks the same. */
fun canDeleteFile(role: String?, meUserId: String, uploadedByUserId: String?): Boolean =
    canDeleteRecords(role) ||
        (uploadedByUserId == meUserId && MemberRole.has(role, Capability.CONVERSATIONS_NOTE))

/**
 * A text the carrier already took. Deleting it removes it from Loonext only:
 * the customer still has it on their phone, and the confirmation must say so.
 * Queued and failed texts never reached them, notes and inbound texts are ours.
 */
val Message.customerStillHasCopy: Boolean
    get() = direction == MessageDirection.OUTBOUND &&
        (status == MessageStatus.SENT || status == MessageStatus.DELIVERED)

/**
 * #735: one row of GET /v1/trash. Exactly one detail object is
 * present, the one [kind] names; the rest are absent.
 */
@Serializable
data class TrashItem(
    val id: String,
    val kind: String,
    val deleted_at: String,
    val deleted_by_user_id: String? = null,
    /** When the nightly purge erases it for good. */
    val purge_after: String,
    val conversation: TrashConversationDetail? = null,
    val message: TrashMessageDetail? = null,
    val call: TrashCallDetail? = null,
    val voicemail: TrashVoicemailDetail? = null,
    val contact: TrashContactDetail? = null,
    val file: TrashFileDetail? = null,
    val task: TrashTaskDetail? = null,
)

@Serializable
data class TrashTaskDetail(
    val contact_name: String? = null,
    val contact_phone: String? = null,
    val title: String = "",
    /** The later ones of its repeat that were deleted with it, and come back with it. */
    val later: Int = 0,
    val scheduled_at: String? = null,
    val due_on: String? = null,
    val due_at: String? = null,
)

@Serializable
data class TrashFileDetail(
    val contact_name: String? = null,
    val contact_phone: String? = null,
    val file_name: String? = null,
    val content_type: String? = null,
)

@Serializable
data class TrashContactDetail(
    val contact_name: String? = null,
    val contact_phone: String? = null,
)

@Serializable
data class TrashConversationDetail(
    val contact_name: String? = null,
    val contact_phone: String? = null,
    val message_count: Int = 0,
)

@Serializable
data class TrashMessageDetail(
    val contact_name: String? = null,
    val contact_phone: String? = null,
    val conversation_id: String? = null,
    /** inbound, outbound or note. */
    val direction: String? = null,
    val snippet: String? = null,
    val linked_tasks: List<TrashLinkedTask> = emptyList(),
)

@Serializable
data class TrashCallDetail(
    val contact_name: String? = null,
    val contact_phone: String? = null,
    /** answered, voicemail or missed. */
    val outcome: String? = null,
    val started_at: String? = null,
    val has_voicemail: Boolean = false,
    val linked_tasks: List<TrashLinkedTask> = emptyList(),
)

@Serializable
data class TrashVoicemailDetail(
    val contact_name: String? = null,
    val contact_phone: String? = null,
    val started_at: String? = null,
    val voicemail_seconds: Int? = null,
)
