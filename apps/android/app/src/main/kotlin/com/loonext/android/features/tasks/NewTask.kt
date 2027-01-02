package com.loonext.android.features.tasks

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.AddressProvenance
import com.loonext.android.core.model.CompanyAiSettings
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.Conversation
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskAddressInput
import com.loonext.android.core.model.TaskEnrichment
import com.loonext.android.core.model.TaskLabel
import com.loonext.android.core.model.VoicemailTaskDraft
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.net.pathSegment
import com.loonext.android.core.time.workspaceZone
import com.loonext.android.features.compose.AiOutcome
import com.loonext.android.ui.common.formatPhone
import java.time.ZoneId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/** What a New task control already knows, so the form can start from it. */
data class NewTaskStart(
    val title: String = "",
    val customer: NewTaskCustomer? = null,
    val address: String = "",
    val notes: String = "",
    /** The text or call it's made from, which also decides the customer. */
    val source: NewTaskSource? = null,
)

data class NewTaskCustomer(
    val name: String?,
    val contactId: String? = null,
    val phone: String? = null,
    val conversationId: String? = null,
)

sealed interface NewTaskSource {
    data class Text(val messageId: String, val body: String) : NewTaskSource

    /** A line in a conversation knows only the call's session. */
    data class Call(val callId: String?, val sessionId: String? = null, val hasVoicemail: Boolean = false) : NewTaskSource
}

internal fun newTaskFromText(message: Message, customer: NewTaskCustomer, locale: String?) = NewTaskStart(
    title = taskNameFromText(message.body).ifEmpty { AppStrings.translate(locale, "thread.taskTitleFallback") },
    customer = customer,
    source = NewTaskSource.Text(message.id, message.body.trim()),
)

/** [callId] or [sessionId] says which call, unless [voicemail] does. */
internal fun newTaskFromCall(
    callerName: String,
    conversationId: String,
    callId: String?,
    sessionId: String?,
    voicemail: VoicemailTaskDraft?,
    locale: String?,
) = NewTaskStart(
    title = voicemail?.title ?: AppStrings.translate(locale, "thread.callTaskTitle", mapOf("name" to callerName)),
    customer = NewTaskCustomer(callerName, conversationId = conversationId),
    notes = voicemail?.description.orEmpty(),
    source = NewTaskSource.Call(voicemail?.call_id ?: callId, sessionId, hasVoicemail = voicemail != null),
)

/** From the call that is going on. What it is about is being said now, so its name is left to be typed. */
internal fun newTaskFromThisCall(callerName: String, conversationId: String, sessionId: String) = NewTaskStart(
    customer = NewTaskCustomer(callerName, conversationId = conversationId),
    source = NewTaskSource.Call(callId = null, sessionId = sessionId),
)

/** The date and address Lou read in the text or voicemail. */
internal data class TaskSuggestion(val due: TaskDue?, val address: TaskAddressInput?) {
    val line: String get() = address?.let(::addressLine).orEmpty()
}

internal fun readSuggestion(found: TaskEnrichment, settings: CompanyAiSettings, zone: ZoneId): TaskSuggestion? {
    if (found.enrichment_disabled) return null
    return TaskSuggestion(
        due = found.due_at.takeIf { settings.enrich_task_due }?.let { dueFromInstant(it, zone) },
        address = found.address.takeIf { settings.enrich_task_address }?.let {
            TaskAddressInput(
                street = it.street,
                unit = it.unit,
                city = it.city,
                state = it.state,
                postal_code = it.postal_code,
                country = it.country,
                provenance = found.address_provenance ?: AddressProvenance.MANUAL,
            )
        },
    )
}

/** The task as it would be created now. */
internal data class NewTask(
    val title: String,
    val due: TaskDue?,
    /** Null leaves it to the server, which picks whoever is making the task. */
    val assigneeIds: List<String>?,
    val priority: String,
    val labels: List<TaskLabel>,
    val address: TaskAddressInput?,
    val notes: String,
    val repeat: RepeatDraft?,
)

/** What has been typed and picked so far. */
internal class NewTaskState(val start: NewTaskStart) {
    /** A null pick is still a choice: no due date. */
    private class Picked<T>(val value: T)

    var title by mutableStateOf(start.title)
    var customer by mutableStateOf(start.customer)
        private set
    var address by mutableStateOf(start.address)
    var notes by mutableStateOf(start.notes)
    var repeat by mutableStateOf<RepeatDraft?>(null)
        private set
    var suggestion by mutableStateOf<TaskSuggestion?>(null)
        private set

    // Null until it's picked, so the title can still fill it in.
    private var pickedDue by mutableStateOf<Picked<TaskDue?>?>(null)
    private var pickedPeople by mutableStateOf<List<String>?>(null)
    private var pickedPriority by mutableStateOf<String?>(null)

    /** The address that came with the customer, before anybody changes it. */
    private var customerAddress = start.address

    private var addedLabels by mutableStateOf<List<TaskLabel>>(emptyList())
    private var removedLabels by mutableStateOf<Set<String>>(emptySet())

    /** Somebody wrote something here that closing the form would lose. */
    val isTyped: Boolean get() = title != start.title || notes != start.notes

    /** A repeat counts from a date, so it goes when the date does. */
    fun pickDue(due: TaskDue?) {
        pickedDue = Picked(due)
        if (due == null) repeat = null
    }

    fun pickPeople(ids: List<String>) {
        pickedPeople = ids
    }

    fun pickPriority(priority: String) {
        pickedPriority = priority
    }

    /** The date it counts [from] is kept, even if the title that gave it changes. */
    fun pickRepeat(next: RepeatDraft?, from: TaskDue?) {
        repeat = next
        if (next != null && from != null) pickedDue = Picked(from)
    }

    fun addLabel(label: TaskLabel) {
        addedLabels = addedLabels + label
    }

    fun removeLabel(label: TaskLabel) {
        addedLabels = addedLabels.filterNot { it.name == label.name }
        removedLabels = removedLabels + label.name
    }

    fun pickCustomer(contact: Contact?) {
        customer = contact?.let {
            NewTaskCustomer(it.name?.ifBlank { null } ?: formatPhone(it.phone_e164), it.id, it.phone_e164)
        }
        if (address.isBlank() || address == customerAddress) address = contact?.address.orEmpty()
        customerAddress = contact?.address.orEmpty()
    }

    fun suggest(found: TaskSuggestion) {
        suggestion = found
        if (address.isBlank()) address = found.line
    }

    /** Lou's reading of the address, for as long as nobody has changed it. */
    val suggestedAddress: TaskAddressInput?
        get() = suggestion?.takeIf { it.line.isNotEmpty() && it.line == address }?.address

    /**
     * A date, a person or a tag in the title fills in its field. Words that were there
     * from the start, as from a text, are left alone.
     */
    fun read(context: QuickAddContext): NewTask {
        val isOurs = start.source == null || start.title.isEmpty()
        val parsed = parseQuickAdd(if (isOurs) title else "", context)
        val parsedDue = dueFromInstant(parsed.dueAt, workspaceZone(context.timeZone))
            ?.let { if (parsed.dueHasTime) it else it.copy(time = null) }
        val parsedLabels = parsed.labels
            .filter { label -> label.name !in removedLabels && addedLabels.none { it.id == label.id } }
            .map { TaskLabel(it.id, it.name) }
        return NewTask(
            title = (if (isOurs) parsed.title else title).trim(),
            due = pickedDue.let { if (it == null) parsedDue ?: suggestion?.due else it.value },
            // Your own id is empty until your profile loads.
            assigneeIds = pickedPeople?.map { it.ifEmpty { context.selfUserId } }?.filter(String::isNotEmpty)
                ?: parsed.assignees.map { it.userId }.ifEmpty { null }
                ?: context.selfUserId.ifEmpty { null }?.let(::listOf),
            priority = pickedPriority ?: parsed.priority ?: TaskPriority.NORMAL,
            labels = parsedLabels + addedLabels,
            address = suggestedAddress ?: readAddress(address),
            notes = notes.trim(),
            repeat = repeat,
        )
    }
}

/** What became of Lou's suggestion, for the workspace's AI record (#431). Null when there was none. */
internal fun suggestionOutcome(suggestion: TaskSuggestion?, made: NewTask, address: String): String? =
    AiOutcome.forEnrichment(
        suggestedAddress = suggestion?.address != null,
        suggestedDue = suggestion?.due != null,
        addressEdited = address.isNotBlank() && address != suggestion?.line,
        addressCleared = address.isBlank(),
        dueEdited = made.due != null && made.due != suggestion?.due,
        dueCleared = made.due == null,
    )

internal fun newTaskProblem(cause: Exception, source: NewTaskSource?, locale: String?): String {
    val refusal = (cause as? ApiException)?.takeIf { source != null }
    return when {
        refusal?.code == ApiErrorCode.CONFLICT -> AppStrings.translate(locale, "contactsTasks.alreadyATask")
        // The server says why a call can't become a task.
        source is NewTaskSource.Call && refusal?.code == ApiErrorCode.VALIDATION_FAILED -> refusal.message
        else -> AppStrings.translate(locale, "contactsTasks.newTaskFailed")
    }
}

/** GET /v1/calls/:sessionId, read only for the call's own id. */
@Serializable
private data class CallIdRef(val id: String)

/** Finds what a new task hangs off, once each. */
internal class NewTaskLinks(private val api: ApiClient, private val companyId: String) {
    private val callIds = mutableMapOf<String, String>()
    private val conversationIds = mutableMapOf<String, String?>()
    private val looking = Mutex()

    suspend fun callId(source: NewTaskSource.Call): String = source.callId ?: source.sessionId.orEmpty().let { session ->
        callIds.getOrPut(session) {
            api.get<CallIdRef>("/v1/calls/${pathSegment(session)}", companyId = companyId).id
        }
    }

    /** Null when they have no conversation yet. */
    suspend fun conversationId(customer: NewTaskCustomer): String? {
        if (customer.conversationId != null) return customer.conversationId
        val contactId = customer.contactId ?: return null
        val phone = customer.phone ?: return null
        // The form looks as it opens. A quick press on "Create task" waits for that answer.
        return looking.withLock {
            if (contactId !in conversationIds) conversationIds[contactId] = findConversation(api, companyId, contactId, phone)
            conversationIds[contactId]
        }
    }
}

internal suspend fun findConversation(api: ApiClient, companyId: String, contactId: String, phone: String): String? =
    try {
        api.get<Page<Conversation>>("/v1/conversations", query = mapOf("q" to phone, "snoozed" to "all"), companyId = companyId)
            .data.firstOrNull { it.contact_id == contactId && !it.is_spam }?.id
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        // The contact on its own still links the task to the customer.
        null
    }

/** Creates the task with everything the server knows by id. Null when it waits for a signal. */
internal suspend fun TaskMutations.createNew(
    companyId: String,
    task: NewTask,
    start: NewTaskStart,
    customer: NewTaskCustomer?,
    links: NewTaskLinks,
    zone: ZoneId,
    send: suspend (body: JsonObject, idempotencyKey: String) -> Task?,
): Task? {
    // The conversation already says who the customer is.
    val conversationId = customer.takeIf { start.source == null }?.let { links.conversationId(it) }
    return create(
        companyId = companyId,
        messageId = (start.source as? NewTaskSource.Text)?.messageId,
        sourceCallId = (start.source as? NewTaskSource.Call)?.let { links.callId(it) },
        conversationId = conversationId,
        contactId = customer?.contactId.takeIf { start.source == null && conversationId == null },
        title = task.title,
        assigneeIds = task.assigneeIds,
        dueAt = task.due?.dueAt(zone),
        dueOn = task.due?.dueOn,
        address = task.address,
        priority = task.priority.takeIf { it != TaskPriority.NORMAL },
        labelIds = task.labels.map(TaskLabel::id).filter(String::isNotEmpty),
        repeat = task.repeat?.toRepeat(task.due?.day),
        description = task.notes.ifEmpty { null },
        send = send,
    )
}
