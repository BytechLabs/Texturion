package com.loonext.android.core.data

import com.loonext.android.core.model.DeletedConversations
import com.loonext.android.core.model.DeletedRecord
import com.loonext.android.core.model.RestoredRecord
import com.loonext.android.core.model.TrashKind
import com.loonext.android.core.model.TrashLinkedTask
import com.loonext.android.core.model.TrashSourceTasks
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.pathSegment
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** The most conversations the server deletes in one request. */
private const val DELETE_LIMIT = 100

/**
 * #691: delete to the Trash, and restore from it (which is what Undo calls).
 *
 * Every delete needs `records.delete` (403 otherwise) and answers 404 for a
 * record that is gone or a number the member cannot see. Trash management is
 * web-only; this client only deletes and undoes.
 */
class RecordDeletionRepository(private val api: ApiClient) {
    suspend fun deleteMessage(companyId: String, messageId: String, includeTasks: Boolean = false): DeletedRecord =
        deleteSource(companyId, "/v1/messages/${pathSegment(messageId)}", includeTasks)

    suspend fun deleteConversation(companyId: String, conversationId: String): DeletedRecord =
        api.deleteReturning("/v1/conversations/${pathSegment(conversationId)}", companyId = companyId)

    /** The ids that went: one on a hidden number, or already gone, is left out. */
    suspend fun deleteConversations(companyId: String, ids: List<String>): List<String> =
        ids.chunked(DELETE_LIMIT).flatMap { chunk ->
            api.post<DeletedConversations, JsonObject>(
                "/v1/conversations/delete",
                buildJsonObject { putJsonArray("ids") { chunk.forEach { add(it) } } },
                companyId = companyId,
            ).deleted
        }

    /** [callId] is the call LIST row's `id`, not its `call_session_id`. */
    suspend fun deleteCall(companyId: String, callId: String, includeTasks: Boolean = false): DeletedRecord =
        deleteSource(companyId, "/v1/calls/${pathSegment(callId)}", includeTasks)

    suspend fun sourceTasks(companyId: String, kind: String, id: String): List<TrashLinkedTask> =
        api.get<TrashSourceTasks>("/v1/trash/source-tasks/${pathSegment(kind)}/${pathSegment(id)}", companyId = companyId).linked_tasks

    private suspend fun deleteSource(companyId: String, path: String, includeTasks: Boolean): DeletedRecord =
        api.deleteReturning(
            path,
            companyId = companyId,
            query = if (includeTasks) mapOf("include_tasks" to "true") else emptyMap(),
        )

    /** The recording and transcript only; the call row stays in the log. */
    suspend fun deleteVoicemail(companyId: String, callId: String): DeletedRecord =
        api.deleteReturning("/v1/calls/${pathSegment(callId)}/voicemail", companyId = companyId)

    /** 409 when the record's conversation is itself still in the Trash. */
    suspend fun restore(companyId: String, kind: String, id: String): RestoredRecord =
        api.post<RestoredRecord, JsonObject>(
            "/v1/trash/restore",
            buildJsonObject {
                put("kind", kind)
                put("id", id)
            },
            companyId = companyId,
        )

    suspend fun restoreMessage(companyId: String, id: String) =
        restore(companyId, TrashKind.MESSAGE, id)

    suspend fun restoreConversation(companyId: String, id: String) =
        restore(companyId, TrashKind.CONVERSATION, id)

    suspend fun restoreCall(companyId: String, id: String) =
        restore(companyId, TrashKind.CALL, id)

    suspend fun restoreVoicemail(companyId: String, id: String) =
        restore(companyId, TrashKind.VOICEMAIL, id)
}
