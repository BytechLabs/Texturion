package com.loonext.android.features.tasks

import com.loonext.android.core.data.taskAddressJson
import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.model.AttachmentUrl
import com.loonext.android.core.model.BulkTasksResult
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskAddressInput
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.TaskFeedItem
import com.loonext.android.core.model.TaskLabel
import com.loonext.android.core.model.TaskRepeat
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import com.loonext.android.core.model.JobPhotoLink
import com.loonext.android.core.model.JobPhotoShare
import com.loonext.android.core.net.pathSegment
import java.time.ZoneId
import java.util.UUID

/**
 * Tasks feature data access. Mutations honor the binding invariants:
 * completion is ALWAYS `PATCH /v1/messages/{message_id} {done}` (a task has
 * no done column), task PATCH is metadata-only, and attachment URLs are
 * minted per view (never cached).
 */
class TaskMutations(private val api: ApiClient) {

    /** The task last asked for, and its key, until the server answers. */
    private var unanswered: Pair<JsonObject, String>? = null

    /** Up to [pages] pages of the list, as one. Its cursor is null when that was all of it. */
    suspend fun list(
        companyId: String,
        filters: TaskListFilters,
        status: String,
        pages: Int = 1,
        cursor: String? = null,
    ): Page<Task> {
        val rows = mutableListOf<Task>()
        var next = cursor
        for (read in 1..pages) {
            val page = api.get<Page<Task>>(
                "/v1/tasks",
                query = taskQueryParams(filters, status, next),
                companyId = companyId,
            )
            rows += page.data
            next = page.next_cursor
            if (next == null) break
        }
        // A task changed between two reads can be on both pages.
        return Page(rows.distinctBy { it.id }, next)
    }

    /** The whole open list, which is grouped by day only once all of it is here. */
    suspend fun openTasks(companyId: String, filters: TaskListFilters = TaskListFilters()): Page<Task> =
        list(companyId, filters, TaskStatus.OPEN, pages = MAX_OPEN_PAGES)

    /** The tasks on the list as a spreadsheet, its headings in [locale]. */
    suspend fun exportCsv(companyId: String, filters: TaskListFilters, showDone: Boolean, locale: String): String =
        api.raw(
            "GET",
            "/v1/tasks/export.csv",
            query = taskQueryParams(filters, TaskStatus.OPEN.takeUnless { showDone }) + ("lang" to locale),
            companyId = companyId,
        )

    /** #478: one [change] to every task in [ids]. */
    suspend fun bulk(companyId: String, ids: Collection<String>, change: BulkTaskChange): BulkTasksResult = api.post(
        "/v1/tasks/bulk",
        buildJsonObject {
            put("action", change.action)
            putJsonArray("ids") { ids.forEach { add(it) } }
            change.assigneeIds?.let { people -> putJsonArray("assignee_ids") { people.forEach { add(it) } } }
            if (change.unassign) put("target_user_id", JsonNull)
            change.priority?.let { put("priority", it) }
            change.tagId?.let { put("tag_id", it) }
        },
        companyId = companyId,
    )

    /** #693: the workspace tags, the same list conversations and contacts use. */
    suspend fun tags(companyId: String): Page<Tag> =
        api.get("/v1/tags", companyId = companyId)

    suspend fun detail(companyId: String, taskId: String): TaskDetail =
        api.get("/v1/tasks/${pathSegment(taskId)}", companyId = companyId)

    suspend fun members(companyId: String): Page<Member> =
        api.get("/v1/members", companyId = companyId)

    /**
     * #294 — a link to this job's photos, for the customer.
     *
     * The plaintext token comes back exactly ONCE (D75) and is never retrievable
     * again, so whatever the caller does with the URL it does immediately.
     */
    suspend fun shareJobPhotos(companyId: String, taskId: String): JobPhotoLink =
        api.post("/v1/tasks/${pathSegment(taskId)}/photos/share", companyId = companyId)

    /** D224: texts the customer their photos. */
    suspend fun sendJobPhotos(companyId: String, taskId: String): JobPhotoShare =
        api.post("/v1/tasks/${pathSegment(taskId)}/photos/send", companyId = companyId)

    /** D224: says whether one visit's photos are before or after. Null takes the label off. */
    suspend fun labelJobPhotos(companyId: String, taskId: String, noteId: String, phase: String?) {
        val body = buildJsonObject { put("work_phase", phase) }
        api.raw("PATCH", "/v1/tasks/${pathSegment(taskId)}/photos/${pathSegment(noteId)}", body = body.toString(), companyId = companyId)
    }

    /** #294 — the customer should not be able to open it any more. */
    suspend fun revokeJobPhotos(companyId: String, taskId: String) {
        api.raw("DELETE", "/v1/tasks/${pathSegment(taskId)}/photos/share", companyId = companyId)
    }

    /**
     * Metadata-only edit. Null-bearing fields must SEND null (clear). #693: a
     * [scope] rides along on a repeating job; absent means "this one".
     */
    private suspend fun patch(
        companyId: String,
        taskId: String,
        body: JsonObject,
        scope: TaskScope? = null,
    ): Task = api.patch("/v1/tasks/${pathSegment(taskId)}", withScope(body, scope), companyId = companyId)

    suspend fun rename(
        companyId: String,
        taskId: String,
        title: String,
        scope: TaskScope? = null,
    ): Task = patch(companyId, taskId, buildJsonObject { put("title", title) }, scope)

    suspend fun describe(
        companyId: String,
        taskId: String,
        description: String,
        was: String,
        scope: TaskScope? = null,
    ): Task {
        val body = buildJsonObject {
            put("description", description)
            put("description_was", was)
        }
        return patch(companyId, taskId, body, scope)
    }

    /**
     * #689 C: replace the whole crew. An empty list unassigns everyone; the
     * server answers 422 for more than ten or for a non-member.
     */
    suspend fun setAssignees(
        companyId: String,
        taskId: String,
        userIds: List<String>,
        scope: TaskScope? = null,
    ): Task =
        patch(
            companyId,
            taskId,
            buildJsonObject { putJsonArray("assignee_ids") { userIds.forEach { add(it) } } },
            scope,
        )

    /** A null `due_at` clears either kind of date. */
    internal suspend fun setDue(
        companyId: String,
        taskId: String,
        due: TaskDue?,
        zone: ZoneId,
        scope: TaskScope? = null,
    ): Task =
        patch(
            companyId,
            taskId,
            buildJsonObject {
                val day = due?.dueOn
                if (day != null) put("due_on", day) else put("due_at", due?.dueAt(zone))
            },
            scope,
        )

    /** #693: none | low | normal | high | urgent. */
    suspend fun setPriority(
        companyId: String,
        taskId: String,
        priority: String,
        scope: TaskScope? = null,
    ): Task = patch(companyId, taskId, buildJsonObject { put("priority", priority) }, scope)

    /**
     * #693: set or change the repeat rule, or clear it with null. The server
     * always applies a repeat change to this task and the ones after it, so no
     * scope is sent. [firstDay] is the due date a schedule needs when there is none.
     */
    suspend fun setRepeat(companyId: String, taskId: String, repeat: TaskRepeat?, firstDay: String? = null): Task =
        patch(
            companyId,
            taskId,
            buildJsonObject {
                if (firstDay != null) put("due_on", firstDay)
                if (repeat == null) put("repeat", JsonNull) else put("repeat", repeatJson(repeat))
            },
        )

    /** The same work, that many months from today, and from each time it is done after that. */
    suspend fun doAgain(companyId: String, taskId: String, months: Int): Task =
        patch(companyId, taskId, buildJsonObject { put("repeat", againJson(months)) })

    /** #693: attach a workspace tag by id, or by name (created if new). */
    suspend fun addLabel(
        companyId: String,
        taskId: String,
        tagId: String? = null,
        name: String? = null,
        scope: TaskScope? = null,
    ): TaskTagAdded = api.post(
        "/v1/tasks/${pathSegment(taskId)}/tags",
        withScope(
            buildJsonObject {
                if (tagId != null) put("tag_id", tagId) else put("name", name.orEmpty())
            },
            scope,
        ),
        companyId = companyId,
    )

    suspend fun removeLabel(
        companyId: String,
        taskId: String,
        tagId: String,
        scope: TaskScope? = null,
    ) {
        api.raw(
            "DELETE",
            "/v1/tasks/${pathSegment(taskId)}/tags/${pathSegment(tagId)}",
            query = mapOf("scope" to scope?.wire),
            companyId = companyId,
        )
    }

    /**
     * #237 — stop (or restart) this job's reminders.
     *
     * Its own route rather than a field on the metadata patch: the patch
     * describes the JOB, and this decides whether we text somebody about it.
     * The server clears the queued reminders BEFORE answering, so by the time
     * this returns the thread strip is already right.
     */
    suspend fun setConfirmation(companyId: String, taskId: String, confirmed: Boolean): JsonObject =
        api.put("/v1/tasks/${pathSegment(taskId)}/confirmation", buildJsonObject { put("confirmed", confirmed) }, companyId)

    suspend fun setCustomer(companyId: String, taskId: String, contactId: String?, conversationId: String?): Task =
        api.patch("/v1/tasks/${pathSegment(taskId)}", buildJsonObject {
            if (contactId == null) put("contact_id", JsonNull) else put("contact_id", contactId)
            if (conversationId == null) put("conversation_id", JsonNull) else put("conversation_id", conversationId)
        }, companyId)

    suspend fun setReminders(companyId: String, taskId: String, off: Boolean): Task =
        api.put(
            "/v1/tasks/${pathSegment(taskId)}/reminders",
            body = buildJsonObject { put("off", off) },
            companyId = companyId,
        )

    /**
     * #214: replace the task's whole structured address block. A non-null
     * [address] sets it (provenance = the enrichment's value, or "manual" when
     * hand-edited); null CLEARS it (an explicit top-level JSON null the RPC
     * distinguishes from "leave untouched").
     */
    suspend fun setAddress(
        companyId: String,
        taskId: String,
        address: TaskAddressInput?,
        scope: TaskScope? = null,
    ): Task =
        patch(
            companyId,
            taskId,
            buildJsonObject {
                if (address == null) put("address", JsonNull)
                else put("address", taskAddressJson(address))
            },
            scope,
        )

    /**
     * D64: the done write for ANY task, branched on its source (D14/T2). A message task
     * writes its source message; a task promoted from a call has no message and owns its
     * done state, so it is written on the task itself. The API answers 422 if a message
     * task is patched there. Screens call OutboxCoordinator.setTaskDone, which keeps the
     * tick when there is no signal.
     */
    suspend fun setTaskDone(
        companyId: String,
        taskId: String?,
        messageId: String?,
        done: Boolean,
        expectedUserId: String? = null,
    ) {
        val id = requireNotNull(messageId ?: taskId)
        // The answer is a raw row; nothing here reads it, so it is not decoded as one.
        api.patch<JsonObject, JsonObject>(
            if (messageId != null) "/v1/messages/${pathSegment(id)}" else "/v1/tasks/${pathSegment(id)}",
            buildJsonObject { put("done", done) },
            companyId = companyId,
            expectedUserId = expectedUserId,
        )
    }

    /** D236: sends one change to a task's checklist. Screens call OutboxCoordinator.changeChecklist. */
    suspend fun changeChecklist(companyId: String, taskId: String, change: ChecklistChange, expectedUserId: String? = null) {
        val path = "/v1/tasks/${pathSegment(taskId)}/checklist"
        val (method, target, body) = when {
            change.remove != null -> Triple("DELETE", "$path/${pathSegment(change.remove)}", null)
            change.add != null -> Triple(
                "POST",
                path,
                buildJsonObject {
                    put("items", Json.encodeToJsonElement(change.add))
                    if (change.at != null) put("at", change.at)
                },
            )
            else -> Triple(
                "PATCH",
                "$path/${pathSegment(requireNotNull(change.id))}",
                buildJsonObject {
                    if (change.text != null) put("text", change.text)
                    if (change.done != null) put("done", change.done)
                },
            )
        }
        api.raw(method, target, body = body?.toString(), companyId = companyId, expectedUserId = expectedUserId)
    }

    /**
     * #689 D: follow or unfollow a task. Following asks for a push when it
     * changes; an unfollow is remembered by the server, so a later comment does
     * not bring it back.
     */
    suspend fun follow(companyId: String, taskId: String, follow: Boolean) {
        val path = "/v1/tasks/${pathSegment(taskId)}/subscription"
        if (follow) {
            api.raw("POST", path, body = "{}", companyId = companyId)
        } else {
            api.delete(path, companyId = companyId)
        }
    }

    /**
     * Soft-delete to the Trash; needs records.delete (403 otherwise). #693: on a
     * repeating job, "this" skips one and "future" ends the repeat. Returns the texts
     * telling customers that their visit is off.
     */
    suspend fun delete(companyId: String, taskId: String, scope: TaskScope? = null): List<TextOffer> {
        val path = "/v1/tasks/${pathSegment(taskId)}"
        val response = api.raw(
            "DELETE",
            path,
            query = mapOf("scope" to scope?.wire),
            companyId = companyId,
        )
        return response.takeUnless(String::isBlank)?.let {
            api.decodeBody<DeletedTask>(path, it).offers
        }.orEmpty()
    }

    /** One page of a task's history and comments, newest page first (#689). */
    suspend fun activity(
        companyId: String,
        taskId: String,
        cursor: String? = null,
    ): Page<TaskFeedItem> = api.get(
        "/v1/tasks/${pathSegment(taskId)}/activity",
        query = if (cursor == null) emptyMap() else mapOf("cursor" to cursor),
        companyId = companyId,
    )

    /** [commentId] is the comment's own id, so sending it twice saves it once (D226). */
    suspend fun addComment(
        companyId: String,
        taskId: String,
        body: String,
        commentId: String,
        expectedUserId: String?,
    ): TaskFeedItem = api.post(
        "/v1/tasks/${pathSegment(taskId)}/comments",
        buildJsonObject { put("body", body) },
        companyId = companyId,
        idempotencyKey = commentId,
        expectedUserId = expectedUserId,
    )

    suspend fun editComment(
        companyId: String,
        taskId: String,
        commentId: String,
        body: String,
    ): TaskFeedItem = api.patch(
        "/v1/tasks/${pathSegment(taskId)}/comments/${pathSegment(commentId)}",
        buildJsonObject { put("body", body) },
        companyId = companyId,
    )

    /** The words of a comment, or of a note from the task's conversation. */
    suspend fun changeWords(companyId: String, taskId: String, item: TaskFeedItem, words: String) {
        if (item.kind == "note") {
            api.patch<JsonElement, JsonObject>(
                "/v1/messages/${pathSegment(item.id)}", buildJsonObject { put("body", words) }, companyId = companyId,
            )
        } else {
            editComment(companyId, taskId, item.id, words)
        }
    }

    suspend fun deleteComment(companyId: String, taskId: String, commentId: String) {
        api.delete("/v1/tasks/${pathSegment(taskId)}/comments/${pathSegment(commentId)}", companyId = companyId)
    }

    /**
     * Mint a short-lived signed URL for one derived-union attachment.
     *
     * #240: the DEFAULT is the preview, because the callers that mint the most
     * of these are thread bubbles and gallery tiles, and a 25 MB original
     * behind a 176dp thumbnail was the single worst egress shape in the
     * product — on our allowance and on the tech's own mobile data (#289).
     *
     * Pass "original" to OPEN or DOWNLOAD the file: a deliberate act by a
     * caller that wants the file rather than a picture of it. A row with no
     * preview serves its original either way, so nothing uploaded before this
     * shipped changes behaviour.
     */
    suspend fun attachmentUrl(
        companyId: String,
        attachmentId: String,
        variant: String = "preview",
    ): AttachmentUrl =
        api.get(
            "/v1/attachments/${pathSegment(attachmentId)}/url",
            query = if (variant == "original") mapOf("variant" to "original") else emptyMap(),
            companyId = companyId,
        )

    suspend fun deleteAttachment(companyId: String, attachmentId: String) {
        api.delete("/v1/attachments/${pathSegment(attachmentId)}", companyId = companyId)
    }

    suspend fun sourceTasks(companyId: String, conversationId: String, messageId: String? = null, callId: String? = null): List<LinkedSourceTask> =
        api.get<Page<LinkedSourceTask>>(
            "/v1/conversations/${pathSegment(conversationId)}/tasks/source",
            query = if (messageId != null) mapOf("message_id" to messageId) else mapOf("call_id" to requireNotNull(callId)),
            companyId = companyId,
        ).data

    /**
     * Promote a message, or (D64) an answered call, to a task ("Make a task"). 409 = already a task.
     * #214: [address] carries the confirmed enriched/hand-entered job address.
     *
     * One [TaskMutations] is one open form. Creating the same task again after an answer
     * that never came keeps its key, so the server answers with the one it already made.
     *
     * [send] is OutboxCoordinator.createTask, which answers null for a task kept until there is a signal.
     */
    suspend fun create(
        companyId: String,
        messageId: String? = null,
        title: String?,
        dueAt: String? = null,
        address: TaskAddressInput? = null,
        /** #689 C: the whole crew, up to ten. An empty list means nobody, and null leaves it to the server. */
        assigneeIds: List<String>? = null,
        /** D64: an answered call to promote instead. At most one of the two. */
        sourceCallId: String? = null,
        /** #689: with neither source, a standalone task may link to these. */
        contactId: String? = null,
        conversationId: String? = null,
        /** #693: omitted leaves the server's default (normal). */
        priority: String? = null,
        labelIds: List<String> = emptyList(),
        repeat: TaskRepeat? = null,
        description: String? = null,
        dueOn: String? = null,
        send: (suspend (body: JsonObject, idempotencyKey: String) -> Task?)? = null,
    ): Task? {
        val body = buildJsonObject {
            if (messageId != null) put("message_id", messageId)
            if (sourceCallId != null) put("source_call_id", sourceCallId)
            if (messageId != null || sourceCallId != null) put("independent_source", true)
            if (title != null) put("title", title)
            if (description != null) put("description", description)
            if (assigneeIds != null) putJsonArray("assignee_ids") { assigneeIds.forEach { add(it) } }
            if (dueAt != null) put("due_at", dueAt)
            if (dueOn != null) put("due_on", dueOn)
            if (address != null) put("address", taskAddressJson(address))
            if (contactId != null) put("contact_id", contactId)
            if (conversationId != null) put("conversation_id", conversationId)
            if (priority != null) put("priority", priority)
            if (labelIds.isNotEmpty()) putJsonArray("label_ids") { labelIds.forEach { add(it) } }
            if (repeat != null) put("repeat", repeatJson(repeat))
        }
        val key = unanswered?.takeIf { it.first == body }?.second ?: UUID.randomUUID().toString()
        unanswered = body to key
        try {
            val made = if (send == null) create(companyId, body, key) else send(body, key)
            unanswered = null
            return made
        } catch (cause: ApiException) {
            // A key the server turned down would be turned down again.
            if (cause.code == ApiErrorCode.CONFLICT) unanswered = null
            throw cause
        }
    }

    suspend fun create(companyId: String, body: JsonObject, idempotencyKey: String, expectedUserId: String? = null): Task =
        api.post("/v1/tasks", body, companyId = companyId, idempotencyKey = idempotencyKey, expectedUserId = expectedUserId)
}

private const val MAX_OPEN_PAGES = 10

/** What POST /v1/tasks/bulk does to each task it is given. */
data class BulkTaskChange(
    val action: String,
    /** For `assign`: these people are added, and nobody is taken off. */
    val assigneeIds: List<String>? = null,
    /** For `assign`: takes everyone off. */
    val unassign: Boolean = false,
    val priority: String? = null,
    val tagId: String? = null,
)

@Serializable
data class LinkedSourceTask(val id: String, val title: String, val done: Boolean)

@Serializable
private data class DeletedTask(val offers: List<TextOffer> = emptyList())

/** POST /v1/tasks/:id/tags answer: the tag and the task's labels after it. */
@Serializable
data class TaskTagAdded(
    val tag: Tag? = null,
    val labels: List<TaskLabel> = emptyList(),
)

/** Adds `scope` to a patch/post body when the caller chose one. */
internal fun withScope(body: JsonObject, scope: TaskScope?): JsonObject =
    if (scope == null) body else JsonObject(body + ("scope" to JsonPrimitive(scope.wire)))
