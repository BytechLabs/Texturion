package com.loonext.android.features.thread

import com.loonext.android.core.data.SavedTick
import com.loonext.android.core.model.Attachment
import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.model.ComposeResult
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.OutboundMedia
import com.loonext.android.core.model.Task
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.contacts.MultipartClient
import com.loonext.android.features.tasks.LINE_BREAK
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.ui.common.userMessage
import java.time.Instant
import java.util.Base64
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Something of [row] reached the server: its text or note, or one [file] for a note already there. */
data class OutboxDelivery(val row: QueuedSend, val message: Message? = null, val file: Attachment? = null)

class OutboxCoordinator(
    val store: Outbox,
    private val repository: MessagingRepository,
    private val tasks: TaskMutations,
    private val files: MultipartClient,
    private val activeUserId: suspend () -> String?,
    private val locale: suspend () -> String?,
    private val notice: suspend (QueuedSend) -> Unit = {},
) {
    private val delivered = MutableSharedFlow<OutboxDelivery>(extraBufferCapacity = 16)
    val deliveries = delivered.asSharedFlow()
    val rows get() = store.snapshots

    /** What came back for a row somebody is still looking at. */
    private val answers = ConcurrentHashMap<String, Any>()

    /**
     * D226: one line for each kind, so a tick or a text to a customer never waits
     * behind ten photos on a weak signal.
     */
    private val flushers = mapOf(
        QueuedKind.TEXT to flusher(agesOut = true, onBlocked = notice, send = ::sendText),
        QueuedKind.DONE to flusher(agesOut = false, onBlocked = ::tickRefused, send = ::sendTick),
        QueuedKind.NOTE to flusher(agesOut = false, onBlocked = notice, send = ::sendNote),
        QueuedKind.CHECKLIST to flusher(agesOut = false, onBlocked = ::tickRefused, send = ::sendChecklist),
        QueuedKind.FIRST_TEXT to flusher(agesOut = true, onBlocked = ::startRefused, send = ::sendFirstText),
        QueuedKind.TASK to flusher(agesOut = false, onBlocked = ::startRefused, send = ::sendTask),
    )

    /** Ticks somebody is still looking at. They are told on the screen, not by a notification. */
    private val watched = ConcurrentHashMap.newKeySet<String>()
    private val refusals = ConcurrentHashMap<String, Exception>()

    /** Rows somebody is changing. The old words must not go out meanwhile. */
    private val held = ConcurrentHashMap.newKeySet<String>()

    private fun flusher(
        agesOut: Boolean,
        onBlocked: suspend (QueuedSend) -> Unit,
        send: suspend (QueuedSend) -> SendOutcome,
    ) = OutboxFlusher(
        outbox = store,
        currentLocale = locale,
        onBlocked = onBlocked,
        agesOut = agesOut,
        send = send,
    )

    suspend fun flush(): FlushResult = coroutineScope {
        val results = QueuedKind.entries.map { kind -> async { flush(kind) } }.awaitAll()
        FlushResult(
            sent = results.flatMap { it.sent },
            blocked = results.flatMap { it.blocked },
            stillQueued = results.flatMap { it.stillQueued },
        )
    }

    private suspend fun flush(kind: QueuedKind): FlushResult {
        val userId = activeUserId() ?: return FlushResult()
        return flushers.getValue(kind).flush(isHeld = held::contains) { row ->
            row.kind == kind && (row.ownerUserId == null || row.ownerUserId == userId) && activeUserId() == userId
        }
    }

    /** False when the phone could not keep it. The person still has what they wrote. */
    suspend fun keep(row: QueuedSend, photos: List<OutboxMediaBytes>): Boolean = try {
        row.ownerUserId != null && row.ownerUserId == activeUserId() && store.enqueue(row, photos)
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        false
    }

    /** Asks again for a row that was turned down. */
    suspend fun retry(localId: String) {
        val row = store.all().firstOrNull { it.localId == localId } ?: return
        // Photos whose files are gone are dropped HERE rather than at flush, because the row
        // said so and this is the person taking it up. Leaving them on would make the next
        // flush refuse for the same reason and the button do nothing.
        val surviving = row.media.filter { store.readMedia(localId, it) != null }
        // They have been told it is old and chose to send it, so it must not stop again for that.
        val firstText = when {
            // Its time went by while there was no signal, so now it goes at once, and asks if it is night.
            row.goesAt?.isBefore(Instant.now()) == true -> row.firstText?.copy(send_at = null, quiet_hours_confirmed = null)
            // Sending it again after being told it is night there is the yes that was asked for.
            row.asksAboutNight -> row.firstText?.copy(quiet_hours_confirmed = true)
            else -> row.firstText
        }
        store.put(
            row.copy(
                blocked = false, lastError = null, media = surviving, staleAcknowledged = true,
                firstText = firstText, asksAboutNight = false,
            ),
        )
        flush(row.kind)
    }

    fun hold(localId: String) {
        held += localId
    }

    fun release(localId: String) {
        held -= localId
    }

    /** D351: other words for a first text, or another name for a new task, while it is still on this phone. */
    suspend fun changeWords(localId: String, words: String) {
        do {
            val row = store.all().firstOrNull { it.localId == localId } ?: return
            val changed = if (row.task != null) {
                val title = words.replace(LINE_BREAK, " ")
                row.copy(title = title, task = row.task.copy(body = JsonObject(row.task.body + ("title" to JsonPrimitive(title)))))
            } else {
                row.copy(
                    body = words,
                    firstText = row.firstText?.let { it.copy(body = words, template_edited = it.template_id?.let { true }) },
                )
            }
        } while (!store.replaceIfUnchanged(row, changed))
    }

    /**
     * Ticks a task, or takes the tick back. It returns once the server has it or the phone has
     * kept it for later, and throws only when the server said no.
     */
    suspend fun setTaskDone(companyId: String, taskId: String?, messageId: String?, done: Boolean, conversationId: String = "") {
        val row = QueuedSend(
            localId = UUID.randomUUID().toString(),
            companyId = companyId,
            conversationId = conversationId,
            body = "",
            createdAt = Instant.now().toString(),
            ownerUserId = activeUserId(),
            kind = QueuedKind.DONE,
            taskId = taskId,
            messageId = messageId,
            done = done,
        )
        // Only the last answer counts.
        store.all().filter { it.kind == QueuedKind.DONE && sameTask(it, row) }.forEach { store.remove(it.localId) }
        sendNow(row)
    }

    /** D236: one change to a task's checklist, kept for later the way a tick is. */
    suspend fun changeChecklist(companyId: String, taskId: String, change: ChecklistChange) = sendNow(
        QueuedSend(
            localId = UUID.randomUUID().toString(),
            companyId = companyId,
            conversationId = "",
            body = "",
            createdAt = Instant.now().toString(),
            ownerUserId = activeUserId(),
            kind = QueuedKind.CHECKLIST,
            taskId = taskId,
            checklist = change,
        ),
    )

    /**
     * D351: starts a conversation with [to]. Null when there is no signal: the phone has kept it
     * and sends it by itself. It throws when the server said no, and then nothing is kept.
     */
    suspend fun sendFirstText(
        companyId: String,
        text: ComposeBody,
        to: String,
        photos: List<OutboxMediaBytes>,
        idempotencyKey: String,
    ): ComposeResult? = startNow(
        QueuedSend(
            localId = idempotencyKey,
            companyId = companyId,
            conversationId = "",
            body = text.body,
            createdAt = Instant.now().toString(),
            ownerUserId = activeUserId(),
            kind = QueuedKind.FIRST_TEXT,
            title = to,
            firstText = text.copy(media = null),
        ),
        photos,
    )

    /** D351: makes a task, or returns null when the phone has kept it for when there is a signal. */
    suspend fun createTask(companyId: String, title: String, task: QueuedTask, idempotencyKey: String): Task? = startNow(
        QueuedSend(
            localId = idempotencyKey,
            companyId = companyId,
            conversationId = "",
            body = "",
            createdAt = Instant.now().toString(),
            ownerUserId = activeUserId(),
            kind = QueuedKind.TASK,
            title = title,
            task = task,
        ),
    )

    @Suppress("UNCHECKED_CAST")
    private suspend fun <T : Any> startNow(row: QueuedSend, photos: List<OutboxMediaBytes> = emptyList()): T? {
        sendNow(row, photos)
        return answers.remove(row.localId) as T?
    }

    private suspend fun sendNow(row: QueuedSend, photos: List<OutboxMediaBytes> = emptyList()) {
        watched += row.localId
        try {
            if (photos.isEmpty()) store.put(row) else check(store.enqueue(row, photos)) { "This phone has no room to keep it." }
            flush(row.kind)
            refusals.remove(row.localId)?.let { throw it }
        } finally {
            watched -= row.localId
        }
    }

    /** The ticks the server has not heard about, for what the app reads meanwhile. */
    suspend fun savedTicks(): List<SavedTick> {
        val userId = activeUserId() ?: return emptyList()
        return store.all()
            .filter { it.kind == QueuedKind.DONE || it.kind == QueuedKind.CHECKLIST }
            .filter { !it.blocked && it.ownerUserId == userId }
            .map { SavedTick(it.taskId, it.messageId, it.done, it.createdAt, it.checklist, by = it.ownerUserId) }
    }

    private fun sameTask(a: QueuedSend, b: QueuedSend): Boolean =
        (a.taskId != null && a.taskId == b.taskId) || (a.messageId != null && a.messageId == b.messageId)

    private suspend fun tickRefused(row: QueuedSend) {
        store.remove(row.localId)
        if (row.localId !in watched) notice(row)
    }

    /** Whoever still has the form open is told there, and keeps what they typed. */
    private suspend fun startRefused(row: QueuedSend) {
        if (row.localId in watched) store.remove(row.localId) else notice(row)
    }

    private suspend fun sendFirstText(row: QueuedSend): SendOutcome {
        val photos = photosOf(row)
        if (photos.size != row.media.size) return SendOutcome.Refused(outboxMediaLostMessage(locale()))
        var now = row
        return attempt(
            progress = { now },
            onRefused = { cause ->
                if (row.localId in watched) refusals[row.localId] = cause
                val asks = row.copy(asksAboutNight = true)
                if (isNightThere(cause) && store.replaceIfUnchanged(row, asks)) now = asks
            },
        ) {
            answerTo(row) {
                repository.compose(
                    companyId = row.companyId,
                    body = requireNotNull(row.firstText).copy(media = photos.takeIf { it.isNotEmpty() }),
                    idempotencyKey = row.localId,
                    expectedUserId = row.ownerUserId,
                )
            }
            delivered.tryEmit(OutboxDelivery(row))
        }
    }

    private suspend fun sendTask(row: QueuedSend): SendOutcome = attempt(
        onRefused = { cause -> if (row.localId in watched) refusals[row.localId] = cause },
    ) {
        val task = requireNotNull(row.task)
        val made = answerTo(row) { tasks.create(row.companyId, task.body, row.localId, row.ownerUserId) }
        // The form adds them itself while it is open, and says so when one can't be.
        for (name in if (row.localId in watched) emptyList() else task.newTags) {
            try {
                if (made != null) tasks.addLabel(row.companyId, made.id, name = name)
            } catch (cause: ApiException) {
                // The same key finds the task again, so this only tries the tag again.
                if (cause.isOutOfReach()) throw cause
            }
        }
        delivered.tryEmit(OutboxDelivery(row))
    }

    /** An answer that can't be read still means it was done. Somebody waiting for it is told. */
    private suspend fun <T : Any> answerTo(row: QueuedSend, send: suspend () -> T): T? = try {
        send().also { if (row.localId in watched) answers[row.localId] = it }
    } catch (cause: ApiDecodeException) {
        if (row.localId in watched) refusals[row.localId] = cause
        null
    }

    private suspend fun photosOf(row: QueuedSend): List<OutboundMedia> = row.media.mapNotNull { queued ->
        store.readMedia(row.localId, queued)?.let { bytes ->
            OutboundMedia(content_type = queued.contentType, base64 = Base64.getEncoder().encodeToString(bytes))
        }
    }

    private suspend fun sendText(row: QueuedSend): SendOutcome {
        val media = photosOf(row)
        if (media.size != row.media.size) return SendOutcome.Refused(outboxMediaLostMessage(locale()))

        return attempt {
            val message = repository.send(
                companyId = row.companyId,
                conversationId = row.conversationId,
                body = row.body,
                media = media.takeIf { it.isNotEmpty() },
                idempotencyKey = row.localId,
                templateId = row.templateId,
                templateEdited = row.templateEdited,
                expectedUserId = row.ownerUserId,
            )
            delivered.tryEmit(OutboxDelivery(row, message))
        }
    }

    private suspend fun sendTick(row: QueuedSend): SendOutcome = attempt(
        onRefused = { cause -> if (row.localId in watched) refusals[row.localId] = cause },
    ) {
        tasks.setTaskDone(row.companyId, row.taskId, row.messageId, row.done, expectedUserId = row.ownerUserId)
    }

    private suspend fun sendChecklist(row: QueuedSend): SendOutcome = attempt(
        onRefused = { cause -> if (row.localId in watched) refusals[row.localId] = cause },
    ) {
        tasks.changeChecklist(row.companyId, requireNotNull(row.taskId), requireNotNull(row.checklist), row.ownerUserId)
    }

    /** The note first, then its files. What is already there is crossed off, so nothing goes twice. */
    private suspend fun sendNote(row: QueuedSend): SendOutcome {
        var now = row
        suspend fun crossOff(next: QueuedSend): Boolean {
            if (!store.replaceIfUnchanged(now, next)) return false
            now = next
            return true
        }
        // A task with no conversation keeps its notes itself.
        val inThread = row.conversationId.isNotEmpty()
        return attempt(progress = { now }) {
            // It is being tried, so it no longer reads as waiting for a signal.
            if (row.lastError != null && !crossOff(row.copy(lastError = null))) return@attempt
            if (now.savedNoteId == null) {
                val noteId = if (inThread) {
                    val note = repository.createNote(
                        companyId = row.companyId,
                        conversationId = row.conversationId,
                        body = row.body,
                        taskId = row.taskId,
                        mentionUserIds = row.mentionUserIds,
                        workPhase = row.workPhase,
                        idempotencyKey = row.localId,
                        expectedUserId = row.ownerUserId,
                    )
                    delivered.tryEmit(OutboxDelivery(row, note))
                    note.id
                } else {
                    tasks.addComment(
                        row.companyId, requireNotNull(row.taskId), row.body, row.localId, row.ownerUserId,
                    ).id
                }
                if (!crossOff(now.copy(savedNoteId = noteId))) return@attempt
            }
            val noteId = requireNotNull(now.savedNoteId)
            var turnedDown: ApiException? = null
            for (file in now.media) {
                val bytes = store.readMedia(row.localId, file)
                    ?: return SendOutcome.Refused(outboxMediaLostMessage(locale()), now)
                val saved = try {
                    files.uploadNoteFile(
                        companyId = row.companyId,
                        noteId = noteId,
                        fileName = file.name ?: file.fileName,
                        contentType = file.contentType,
                        bytes = bytes,
                        ownerType = if (inThread) "note" else "task_comment",
                        expectedUserId = row.ownerUserId,
                    )
                } catch (cause: ApiException) {
                    if (cause.isOutOfReach()) throw cause
                    // One file the server won't take must not hold back the others.
                    turnedDown = cause
                    continue
                }
                if (inThread) delivered.tryEmit(OutboxDelivery(now, file = saved))
                // Taken back meanwhile: the files left stay on the phone.
                if (!crossOff(now.copy(media = now.media - file))) return@attempt
            }
            turnedDown?.let { throw it }
        }
    }

    private suspend inline fun attempt(
        progress: () -> QueuedSend? = { null },
        onRefused: (Exception) -> Unit = {},
        send: () -> Unit,
    ): SendOutcome = try {
        send()
        SendOutcome.Sent
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (cause: Exception) {
        val message = cause.userMessage(locale() ?: MessageLocale.EN)
        if ((cause as? ApiException)?.isOutOfReach() == true) {
            SendOutcome.Unreachable(message, progress())
        } else {
            onRefused(cause)
            SendOutcome.Refused(message, progress())
        }
    }
}

private fun isNightThere(cause: Exception): Boolean =
    (cause as? ApiException)?.code == ApiErrorCode.QUIET_HOURS_CONFIRMATION_REQUIRED

/** Nobody answered, or the person has to sign in first. Either way it is worth asking again later. */
private fun ApiException.isOutOfReach(): Boolean =
    code == ApiErrorCode.NETWORK || code == ApiErrorCode.UNAUTHORIZED || code == ApiErrorCode.MFA_REQUIRED
