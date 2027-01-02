package com.loonext.android.features.tasks

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.AiRepository
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskLabel
import com.loonext.android.core.model.addressProvenanceLabel
import com.loonext.android.core.model.workers
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.features.compose.AiOutcome
import com.loonext.android.features.thread.QueuedTask
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.valueOrNull
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

private const val QUOTE_LINES = 4

/** The one New task form, from the Tasks tab, a customer, a text or a call. */
@Composable
fun NewTaskSheet(
    graph: AppGraph,
    companyId: String,
    start: NewTaskStart,
    onDismiss: () -> Unit,
    onOpenTask: ((taskId: String) -> Unit)? = null,
    /** Null when it was created but the answer couldn't be read. */
    onCreated: (Task?) -> Unit = {},
) {
    val locale = LocalAppLocale.current
    val state = remember { NewTaskState(start) }
    val mutations = remember { TaskMutations(graph.api) }
    val links = remember { NewTaskLinks(graph.api, companyId) }
    val now = workspaceNow()

    val people = rememberCacheFirst(graph.storeCache, CacheKeys.inboxMembers(companyId)) {
        mutations.members(companyId).data
    }.valueOrNull()?.workers()
    val tags = rememberCacheFirst(graph.storeCache, CacheKeys.inboxTags(companyId)) {
        mutations.tags(companyId).data
    }.valueOrNull().orEmpty()
    val meUserId by produceState("") {
        value = graph.sessionStore.current()?.userId.orEmpty()
    }

    val madeAlready by produceState(emptyList<LinkedSourceTask>(), start) {
        val conversationId = start.customer?.conversationId ?: return@produceState
        value = attempt {
            when (val source = start.source) {
                null -> null
                is NewTaskSource.Text -> mutations.sourceTasks(companyId, conversationId, messageId = source.messageId)
                is NewTaskSource.Call -> mutations.sourceTasks(companyId, conversationId, callId = links.callId(source))
            }
        }.orEmpty()
    }
    LaunchedEffect(start) {
        attempt { suggestFrom(graph.aiRepo, companyId, start, now.zone) }?.let(state::suggest)
    }
    // A customer who can be texted can be reminded of each visit.
    val customer = state.customer
    val conversationId by produceState(customer?.conversationId, customer) {
        value = customer?.let { links.conversationId(it) }
    }

    val task = state.read(
        QuickAddContext(
            now = now.toInstant(),
            timeZone = now.zone.id,
            selfUserId = meUserId,
            members = people.orEmpty().map { QuickAddMember(it.user_id, it.display_name) },
            labels = tags.map { QuickAddLabel(it.id, it.name) },
        ),
    )
    var creating by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var open by remember { mutableStateOf(true) }
    DisposableEffect(Unit) { onDispose { open = false } }

    fun create() {
        if (creating) return
        if (task.title.isEmpty()) {
            problem = AppStrings.translate(locale, "contactsTasks.newTaskTitleRequired")
            return
        }
        creating = true
        problem = null
        // Closing the sheet doesn't take back a task that's on its way.
        graph.appScope.launch(Dispatchers.Main.immediate) {
            fun created(task: Task?, isKept: Boolean = false) {
                val said = if (isKept) "thread.keptTask" else "contactsTasks.newTaskCreated"
                graph.taskNotices.tryEmit(TaskNotice(AppStrings.translate(locale, said), openTaskId = task?.id))
                onCreated(task)
                if (open) onDismiss()
            }
            try {
                // The server gives a customer's task to nobody unless told, and the form says "You".
                val assigneeIds = task.assigneeIds ?: listOfNotNull(graph.sessionStore.current()?.userId)
                val newTags = task.labels.filter { it.id.isEmpty() }.map(TaskLabel::name)
                val made = mutations.createNew(
                    companyId, task.copy(assigneeIds = assigneeIds), start, state.customer, links, now.zone,
                ) { body, key ->
                    graph.outbox.createTask(companyId, task.title, QueuedTask(body, newTags), key)
                }
                created(made, isKept = made == null)
                if (made == null) return@launch
                suggestionOutcome(state.suggestion, task, state.address)?.let {
                    graph.aiRepo.reportAiOutcome(companyId, AiOutcome.FEATURE_ENRICH, it)
                }
                // A tag typed by name can only be added once the task exists.
                val failed = newTags.count { attempt { mutations.addLabel(companyId, made.id, name = it) } == null }
                if (failed > 0) {
                    graph.taskNotices.tryEmit(TaskNotice(AppStrings.translate(locale, "contactsTasks.labelAddFailed")))
                }
            } catch (_: ApiDecodeException) {
                created(null)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                val message = newTaskProblem(cause, start.source, locale)
                creating = false
                problem = message
                if (!open) graph.taskNotices.tryEmit(TaskNotice(message))
            }
        }
    }

    AppSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        closesOnTouch = !state.isTyped,
    ) {
        NewTaskForm(
            state = state,
            task = task,
            choices = TaskChoices(
                people = people,
                meUserId = meUserId,
                loadTags = { mutations.tags(companyId).data },
                searchCustomers = { graph.contactsRepo.contacts(companyId, q = it.ifEmpty { null }).data },
            ),
            now = now,
            madeAlready = madeAlready,
            onOpenTask = onOpenTask?.let { openTask ->
                { id ->
                    onDismiss()
                    openTask(id)
                }
            },
            textingCustomer = conversationId?.let { customer?.name.orEmpty() },
            creating = creating,
            problem = problem,
            onCreate = ::create,
        )
    }
}

@Composable
internal fun NewTaskForm(
    state: NewTaskState,
    task: NewTask,
    choices: TaskChoices,
    now: ZonedDateTime,
    creating: Boolean,
    problem: String?,
    onCreate: () -> Unit,
    madeAlready: List<LinkedSourceTask> = emptyList(),
    onOpenTask: ((taskId: String) -> Unit)? = null,
    textingCustomer: String? = null,
) {
    val locale = LocalAppLocale.current
    val fromSource = state.start.source != null
    val customer = state.customer
    val quote = remember(state) {
        (state.start.source as? NewTaskSource.Text)?.body?.takeIf { it.isNotEmpty() && textSaysMore(it, state.start.title) }
    }

    Column(Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
            Text(
                t("thread.newTask"),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = TASK_SIDE, vertical = 4.dp).asHeading(),
            )
            if (madeAlready.isNotEmpty()) MadeAlready(madeAlready, onOpenTask)
            TitleField(state.title, onChange = { state.title = it }, onDone = onCreate)
            if (quote != null) {
                Text(
                    quote,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = QUOTE_LINES,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(start = TASK_SIDE, end = TASK_SIDE, bottom = 8.dp),
                )
            }
            TaskFields(
                values = TaskFieldValues(
                    due = task.due,
                    assigneeIds = task.assigneeIds ?: listOf(choices.meUserId),
                    customer = customer?.let { it.name ?: t("contactsTasks.newTaskInThisConversation") },
                    address = state.address,
                    addressSource = addressProvenanceLabel(state.suggestedAddress?.provenance, locale),
                    notes = state.notes,
                    priority = task.priority,
                    labels = task.labels,
                    repeat = task.repeat,
                ),
                edits = TaskFieldEdits(
                    onDue = state::pickDue,
                    onAssignees = state::pickPeople,
                    onCustomer = if (fromSource) null else state::pickCustomer,
                    onAddress = { state.address = it },
                    onNotes = { notes, _ -> state.notes = notes },
                    onPriority = state::pickPriority,
                    onAddLabel = state::addLabel,
                    onRemoveLabel = state::removeLabel,
                    onRepeat = { repeat, firstDue -> state.pickRepeat(repeat, firstDue ?: task.due) },
                ),
                choices = choices,
                now = now,
                textingCustomer = textingCustomer,
            )
        }
        Column(Modifier.padding(horizontal = TASK_SIDE).padding(top = 4.dp, bottom = 12.dp)) {
            InlineError(problem, Modifier.announcesChanges().padding(bottom = 6.dp))
            Button(
                onClick = onCreate,
                enabled = !creating,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text(t(if (creating) "contactsTasks.newTaskCreating" else "contactsTasks.newTaskCreate")) }
        }
    }
}

@Composable
private fun MadeAlready(tasks: List<LinkedSourceTask>, onOpenTask: ((taskId: String) -> Unit)?) {
    Column(Modifier.padding(horizontal = TASK_SIDE)) {
        Text(
            t("contactsTasks.alreadyMade"),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        tasks.forEach { task ->
            Text(
                task.title,
                style = MaterialTheme.typography.bodyLarge,
                textDecoration = if (onOpenTask == null) null else TextDecoration.Underline,
                modifier = Modifier
                    .fillMaxWidth()
                    .then(if (onOpenTask == null) Modifier else Modifier.clickable(role = Role.Button) { onOpenTask(task.id) })
                    .heightIn(min = TASK_TOUCH)
                    .padding(vertical = 12.dp),
            )
        }
    }
}

@Composable
private fun TitleField(value: String, onChange: (String) -> Unit, onDone: () -> Unit) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    val label = t("contactsTasks.newTaskTitleLabel")
    val style = MaterialTheme.typography.titleLarge
    BasicTextField(
        value = value,
        onValueChange = { onChange(it.replace(LINE_BREAK, " ").take(TASK_TITLE_MAX)) },
        textStyle = style.copy(color = MaterialTheme.colorScheme.onSurface),
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        decorationBox = { inner ->
            Box(Modifier.heightIn(min = TASK_TOUCH).padding(horizontal = TASK_SIDE, vertical = 10.dp)) {
                if (value.isEmpty()) {
                    Text(
                        t("contactsTasks.newTaskTitlePlaceholder"),
                        style = style,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                inner()
            }
        },
        modifier = Modifier
            .fillMaxWidth()
            .focusRequester(focus)
            .onPreviewKeyEvent { event ->
                if (event.key == Key.Enter && event.type == KeyEventType.KeyUp) onDone()
                event.key == Key.Enter
            }
            .semantics { contentDescription = label },
    )
}

/** Null when there is nothing to read, or the workspace has it off. */
private suspend fun suggestFrom(ai: AiRepository, companyId: String, start: NewTaskStart, zone: ZoneId): TaskSuggestion? {
    val source = start.source ?: return null
    val settings = ai.getAiSettings(companyId)
    val found = when (source) {
        is NewTaskSource.Call -> source.callId
            ?.takeIf { source.hasVoicemail && settings.enrich_task_address }
            ?.let { ai.enrichVoicemailTask(companyId, it) }

        is NewTaskSource.Text -> source.body
            .takeIf { it.isNotEmpty() && (settings.enrich_task_address || settings.enrich_task_due) }
            ?.let { ai.enrichTask(companyId, it, source.messageId, start.customer?.conversationId) }
    } ?: return null
    return readSuggestion(found, settings, zone)
}

/** For what the form does better with and can do without. */
private suspend fun <T> attempt(load: suspend () -> T): T? = try {
    load()
} catch (cancelled: CancellationException) {
    throw cancelled
} catch (_: Exception) {
    null
}
