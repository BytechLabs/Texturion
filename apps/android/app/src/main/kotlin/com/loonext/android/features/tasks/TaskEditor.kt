package com.loonext.android.features.tasks

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.model.ChecklistLine
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.JobPhotoShare
import com.loonext.android.core.model.OnMyWayChoice
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskContact
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.model.TaskLabel
import com.loonext.android.core.model.TaskOnMyWay
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.userMessage
import java.time.Instant
import java.time.ZoneId
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

internal enum class PhotosWait { Sending, Linking, Stopping }

/**
 * Every change a task's own screen makes. Leaving the screen is one of the ways text
 * is saved, so a save runs in the app's scope and outlives it.
 */
@Stable
internal class TaskEditor(
    private val graph: AppGraph,
    private val mutations: TaskMutations,
    private val companyId: String,
    private val taskId: String,
    var locale: String,
    /** The business's: what is typed as a time is on its clock. */
    var zone: ZoneId,
) {
    private val task = graph.storeCache.flowOf<TaskDetail>(CacheKeys.task(companyId, taskId))

    /** One change at a time, so an older answer never replaces a newer one. */
    private val turn = Mutex()
    private var open = true
    private var deleted = false

    var onDeleted: () -> Unit = {}

    /** Moves on when the task should be read again. */
    var reads by mutableIntStateOf(0)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    /** Failed saves. What was typed stays in its field to be tried again. */
    var saveFailures by mutableIntStateOf(0)
        private set

    /** Changes given up on, so the fields go back to what is saved. */
    var undone by mutableIntStateOf(0)
        private set

    /** A repeating task's change waits here for which ones it reaches. Null gives it up. */
    var scopeAsk by mutableStateOf<CompletableDeferred<TaskScope?>?>(null)
        private set
    /** The time their customer picked is being booked. */
    var bookingPicked by mutableStateOf(false)
        private set
    private var deleting = false
    private var checklistChanges = 0

    /** Notes that did not save, and the saved ones each was written over. */
    private val unsavedNotes = mutableMapOf<String, String>()

    /** What the customer's photos are waiting on. */
    var photosWait by mutableStateOf<PhotosWait?>(null)
        private set

    fun refresh() {
        reads++
    }

    /** Somebody was asked about a text. One that goes now is as good as told, before the task is read again. */
    fun textAnswered(isSent: Boolean) {
        if (isSent) task.value = task.value?.let { it.copy(on_my_way = it.on_my_way?.copy(sending = true)) }
        refresh()
    }

    fun close() {
        open = false
        scopeAsk?.complete(TaskScope.This)
    }

    fun report(message: String?) {
        if (message != null && !open) notice(message) else error = message
    }

    fun rename(title: String) = save { mutations.rename(companyId, taskId, title, it) }

    /** [was] is the text the notes were written over, so the server keeps what a colleague added meanwhile. */
    fun setNotes(notes: String, was: String) = save { scope ->
        val base = unsavedNotes[was] ?: was
        unsavedNotes[notes] = base
        mutations.describe(companyId, taskId, notes, base, scope).also { unsavedNotes -= notes }
    }

    fun setAddress(line: String) = save { mutations.setAddress(companyId, taskId, readAddress(line), it) }

    fun setDue(due: TaskDue?) = save(shown = { it.copy(due_on = due?.dueOn, due_at = due?.dueAt(zone)) }) {
        mutations.setDue(companyId, taskId, due, zone, it)
    }

    fun setAssignees(ids: List<String>) =
        save(shown = { it.copy(assignee_ids = ids, assigned_user_id = ids.firstOrNull()) }) {
            mutations.setAssignees(companyId, taskId, ids, it)
        }

    fun setPriority(priority: String) = save(shown = { it.copy(priority = priority) }) {
        mutations.setPriority(companyId, taskId, priority, it)
    }

    fun addLabel(label: TaskLabel) = change(shown = { it.copy(labels = it.labels + label) }, scoped = true) { _, scope ->
        // A new tag has only its name until the server makes it.
        val added = if (label.id.isEmpty()) {
            mutations.addLabel(companyId, taskId, name = label.name, scope = scope)
        } else {
            mutations.addLabel(companyId, taskId, tagId = label.id, scope = scope)
        }
        task.value = task.value?.copy(labels = added.labels)
    }

    fun removeLabel(label: TaskLabel) =
        change(shown = { it.copy(labels = it.labels.filterNot { kept -> kept.name == label.name }) }, scoped = true) { before, scope ->
            val id = before.labels.firstOrNull { it.name == label.name }?.id ?: return@change
            mutations.removeLabel(companyId, taskId, id, scope)
        }

    /** It always reaches this task and the ones after it, so it never asks which. */
    fun setRepeat(repeat: RepeatDraft?, firstDue: TaskDue?) = change { before, _ ->
        val from = firstDue ?: taskDue(before, zone)
        apply(before, mutations.setRepeat(companyId, taskId, repeat?.toRepeat(from?.day), firstDay = firstDue?.dueOn))
    }

    fun doAgain(months: Int) = change { before, _ ->
        apply(before, mutations.doAgain(companyId, taskId, months))
        refresh()
        graph.taskNotices.tryEmit(
            TaskNotice(AppStrings.translate(locale, "contactsTasks.againSet")) {
                change { again, _ ->
                    apply(again, mutations.setRepeat(companyId, taskId, null))
                    refresh()
                }
            },
        )
    }

    fun setCustomer(customer: Contact) = change(
        shown = {
            it.copy(contact_id = customer.id, contact = TaskContact(customer.id, customer.name), conversation_id = null, customer_conversation_id = null)
        },
    ) { _, _ ->
        val conversationId = findConversation(graph.api, companyId, customer.id, customer.phone_e164)
        mutations.setCustomer(companyId, taskId, customer.id, conversationId)
        refresh()
    }

    fun removeCustomer() = change(
        shown = { it.copy(contact_id = null, contact = null, conversation_id = null, customer_conversation_id = null) },
    ) { before, _ ->
        mutations.setCustomer(companyId, taskId, contactId = null, conversationId = null)
        refresh()
        graph.taskNotices.tryEmit(
            TaskNotice(AppStrings.translate(locale, "contactsTasks.customerRemoved")) {
                change(
                    shown = {
                        it.copy(contact_id = before.contact_id, contact = before.contact, conversation_id = before.conversation_id)
                    },
                ) { _, _ ->
                    mutations.setCustomer(companyId, taskId, before.contact?.id, before.conversation_id)
                    refresh()
                }
            },
        )
    }

    /** The words of the last try and its key, because the answer may be lost after the text went out. */
    private var told: Pair<String, String>? = null

    /**
     * D296: tells the customer somebody is driving there. It goes now or not at all: a text
     * about twenty minutes isn't kept on the phone until there is signal again.
     */
    fun sayOnMyWay(offer: TaskOnMyWay, choice: OnMyWayChoice) = change(
        shown = { it.copy(on_my_way = offer.copy(failed = false, choices = emptyList())) },
    ) { _, _ ->
        // The same words again never send a second text.
        val key = told?.takeIf { it.first == choice.text }?.second ?: UUID.randomUUID().toString()
        told = choice.text to key
        MessagingRepository(graph.api).send(companyId, offer.conversation_id, choice.text, media = null, idempotencyKey = key)
        told = null
        refresh()
    }

    fun toggleDone(meUserId: String) = change(
        shown = {
            val isDone = !it.done
            it.copy(
                done = isDone,
                done_at = Instant.now().toString().takeIf { isDone },
                done_by_user_id = meUserId.takeIf { isDone },
            )
        },
    ) { before, _ ->
        // A task made from a text is done when its message is.
        graph.outbox.setTaskDone(companyId, taskId, before.message_id, !before.done)
        refresh()
    }

    /**
     * D236: shows at once and doesn't wait for the change before it, so a list can be ticked
     * off as fast as somebody presses. The phone keeps the order.
     */
    fun changeChecklist(change: ChecklistChange) {
        if (deleted) return
        val shown = task.value ?: return
        // A line removed while its words were being typed is not reworded as well.
        if (change.id != null && shown.checklist.none { it.id == change.id }) return
        error = null
        task.value = shown.copy(checklist = change.applyTo(shown.checklist))
        checklistChanges++
        graph.appScope.launch(Dispatchers.Main.immediate) {
            try {
                graph.outbox.changeChecklist(companyId, taskId, change)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                failed(cause.userMessage(locale))
            }
            // Reading it between two of them would take the second one off the screen.
            checklistChanges--
            if (checklistChanges == 0) refresh()
        }
    }

    fun removeLine(line: ChecklistLine) {
        val at = task.value?.checklist?.indexOf(line)?.takeIf { it >= 0 } ?: return
        changeChecklist(ChecklistChange(remove = line.id))
        graph.taskNotices.tryEmit(
            TaskNotice(AppStrings.translate(locale, "contactsTasks.checklistRemoved")) {
                changeChecklist(ChecklistChange(add = listOf(line), at = at))
            },
        )
    }

    /** D277: the time the customer answered with, when that couldn't be booked by itself. */
    fun bookPicked(offerId: String) {
        if (bookingPicked) return
        bookingPicked = true
        change { _, _ ->
            try {
                val offers = VisitOffersApi(graph.api, companyId).book(offerId).offers
                graph.askToText(companyId, locale, listOf(taskId), offers)
                if (offers.isEmpty()) notice(AppStrings.translate(locale, "contactsTasks.offerBooked"))
            } finally {
                bookingPicked = false
                refresh()
            }
        }
    }

    suspend fun stopWaiting(offerId: String) {
        try {
            VisitOffersApi(graph.api, companyId).end(offerId)
        } finally {
            refresh()
        }
    }

    fun toggleConfirmed() = change(
        shown = { it.copy(confirmed_at = if (it.confirmed_at == null) Instant.now().toString() else null) },
    ) { before, _ ->
        mutations.setConfirmation(companyId, taskId, before.confirmed_at == null)
        refresh()
    }

    fun toggleFollowing() = change(shown = { it.copy(subscribed = !it.subscribed) }) { before, _ ->
        mutations.follow(companyId, taskId, !before.subscribed)
    }

    fun setReminders(on: Boolean) = change(shown = { it.copy(reminders_off = !on) }) { _, _ ->
        mutations.setReminders(companyId, taskId, off = !on)
        refresh()
    }

    /** D224: says whether one visit's photos are before or after. Null takes the label off. */
    fun labelPhotos(noteId: String, phase: String?) = change(
        shown = {
            it.copy(
                attachments = it.attachments.map { file ->
                    if (file.note_id == noteId) file.copy(work_phase = phase) else file
                },
            )
        },
    ) { _, _ -> mutations.labelJobPhotos(companyId, taskId, noteId, phase) }

    fun sendPhotos() = withPhotos(PhotosWait.Sending) {
        val share = mutations.sendJobPhotos(companyId, taskId)
        task.value = task.value?.copy(photo_share = share.copy(text = "sent"))
        notice(AppStrings.translate(locale, "contactsTasks.jobPhotosSent"))
    }

    /** [share] opens the phone's own share sheet, unless the screen has closed. */
    fun linkPhotos(share: (String) -> Unit) = withPhotos(PhotosWait.Linking) {
        val link = mutations.shareJobPhotos(companyId, taskId)
        task.value = task.value?.copy(photo_share = JobPhotoShare(link.expires_at, task.value?.photo_share?.text))
        if (open) share(link.url)
    }

    fun stopSharingPhotos() = withPhotos(PhotosWait.Stopping) {
        mutations.revokeJobPhotos(companyId, taskId)
        task.value = task.value?.copy(photo_share = null)
        notice(AppStrings.translate(locale, "contactsTasks.jobPhotosOff"))
    }

    private fun withPhotos(step: PhotosWait, work: suspend () -> Unit) {
        if (photosWait != null) return
        photosWait = step
        change { _, _ ->
            try {
                work()
            } catch (cause: ApiException) {
                // A text the carrier turned away keeps its link, for the retry in the conversation.
                refresh()
                throw cause
            } finally {
                photosWait = null
            }
        }
    }

    fun delete(scope: TaskScope?) {
        if (deleting || deleted) return
        deleting = true
        error = null
        graph.appScope.launch(Dispatchers.Main.immediate) {
            try {
                val offers = turn.withLock { mutations.delete(companyId, taskId, scope) }
                deleted = true
                graph.sayDeleted(companyId, listOf(taskId), offers, AppStrings.translate(locale, "contactsTasks.taskDeleted"), locale)
                if (open) onDeleted()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                val refused = (cause as? ApiException)?.code == ApiErrorCode.FORBIDDEN
                failed(if (refused) AppStrings.translate(locale, "contactsTasks.deleteForbidden") else cause.userMessage(locale))
            } finally {
                deleting = false
            }
        }
    }

    private fun save(shown: ((TaskDetail) -> TaskDetail)? = null, send: suspend (TaskScope?) -> Task) =
        change(shown, scoped = true) { before, scope -> apply(before, send(scope)) }

    /** [shown] puts the change on screen at once. It goes back if the save fails. */
    private fun change(
        shown: ((TaskDetail) -> TaskDetail)? = null,
        scoped: Boolean = false,
        send: suspend (before: TaskDetail, scope: TaskScope?) -> Unit,
    ) {
        if (deleted) return
        error = null
        graph.appScope.launch(Dispatchers.Main.immediate) {
            turn.withLock {
                val before = task.value ?: return@withLock
                val asks = scoped && needsScopeChoice(before.repeat)
                val scope = if (asks) chooseScope() else null
                if (asks && scope == null) {
                    undone++
                    return@withLock
                }
                if (shown != null) task.value = shown(before)
                try {
                    send(before, scope)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (cause: Exception) {
                    if (shown != null) task.value = before
                    failed(cause.userMessage(locale))
                }
            }
        }
    }

    private suspend fun chooseScope(): TaskScope? {
        if (!open) return TaskScope.This
        val answer = CompletableDeferred<TaskScope?>()
        scopeAsk = answer
        return try {
            answer.await()
        } finally {
            scopeAsk = null
        }
    }

    private fun apply(before: TaskDetail, saved: Task) {
        task.value = task.value?.copy(
            title = saved.title,
            description = saved.description,
            assigned_user_id = saved.assigned_user_id,
            assignee_ids = saved.assignee_ids,
            assignees = saved.assignees,
            due_at = saved.due_at,
            due_on = saved.due_on,
            updated_at = saved.updated_at,
            addr_street = saved.addr_street,
            addr_unit = saved.addr_unit,
            addr_city = saved.addr_city,
            addr_state = saved.addr_state,
            addr_postal_code = saved.addr_postal_code,
            addr_country = saved.addr_country,
            addr_provenance = saved.addr_provenance,
            priority = saved.priority,
            labels = saved.labels,
            series_id = saved.series_id,
            occurrence_no = saved.occurrence_no,
            repeat = saved.repeat,
        )
        val isMoved = saved.due_at != before.due_at || saved.due_on != before.due_on
        // Other changes say nothing about when it is, so a text about that is still asked about.
        if (isMoved || saved.offers.isNotEmpty()) graph.askToText(companyId, locale, listOf(taskId), saved.offers)
        // A new date changes which reminders are waiting.
        if (isMoved) refresh()
    }

    private fun failed(message: String) {
        if (open) {
            error = message
            saveFailures++
        } else {
            notice(message)
        }
    }

    private fun notice(message: String) {
        graph.taskNotices.tryEmit(TaskNotice(message))
    }
}
