package com.loonext.android.features.tasks

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.NotificationAdd
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.data.RecordDeletionRepository
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.model.TaskFeedItem
import com.loonext.android.core.model.addressProvenanceLabel
import com.loonext.android.core.model.canDeleteFile
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.core.model.doneToggleAllowed
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.features.calls.CallsRepository
import com.loonext.android.features.calls.VoicemailPlayerRow
import com.loonext.android.features.thread.FileHoldHost
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.PAYMENT_UPDATED
import com.loonext.android.features.thread.PaymentPrefill
import com.loonext.android.features.thread.QueuedKind
import com.loonext.android.features.thread.asWaitingNote
import com.loonext.android.features.thread.joinNames
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.RecordHeader
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.RecordSign
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.ui.common.TaskActionId
import com.loonext.android.ui.common.TaskActionsInput
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.taskActions
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.valueOrNull
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive

/** One task: what is known about it as a short list, each part changed where it's shown. */
@Composable
internal fun TaskDetailScreen(
    graph: AppGraph,
    mutations: TaskMutations,
    companyId: String,
    me: Me,
    taskId: String,
    onBack: () -> Unit,
    onOpenConversation: ((conversationId: String, messageId: String?) -> Unit)?,
    modifier: Modifier = Modifier,
    /** Opens the conversation with the form filled in for this quote (D338). */
    onAskForPayment: ((conversationId: String, about: PaymentPrefill) -> Unit)? = null,
    /** #690: a chip or a link in the task opens another task. */
    onOpenTask: ((taskId: String) -> Unit)? = null,
    /** #690: a customer chip opens the customer. */
    onOpenContact: ((contactId: String) -> Unit)? = null,
    onOpenCall: ((sessionId: String) -> Unit)? = null,
) {
    BackHandler(onBack = onBack)

    val locale = LocalAppLocale.current
    val zone = LocalWorkspaceZone.current
    val editor = remember(taskId) { TaskEditor(graph, mutations, companyId, taskId, locale, zone) }
    SideEffect {
        editor.locale = locale
        editor.zone = zone
        editor.onDeleted = onBack
    }
    DisposableEffect(editor) { onDispose(editor::close) }

    // #176: a task opened before is drawn from the cache at once and read again behind it.
    // Not rememberCacheFirst, because a task somebody deleted must leave the screen.
    val stored = remember(companyId, taskId) { graph.storeCache.flowOf<TaskDetail>(CacheKeys.task(companyId, taskId)) }
    val task by stored.collectAsState()
    var failure by remember(taskId) { mutableStateOf<LoadState.Failed?>(null) }
    LaunchedEffect(editor, editor.reads) {
        try {
            stored.value = mutations.detail(companyId, taskId)
            failure = null
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            val code = (cause as? ApiException)?.code
            val gone = code == ApiErrorCode.NOT_FOUND
            if (gone) stored.value = null
            failure = LoadState.Failed(
                if (gone) AppStrings.translate(locale, "contactsTasks.taskGone") else cause.userMessage(locale),
                code,
            )
        }
    }
    // Payloads carry only ids, so a match reads the task again.
    LaunchedEffect(editor) {
        graph.realtime.events.collect { event ->
            fun id(key: String) = (event.payload[key] as? JsonPrimitive)?.content
            val shown = stored.value
            when (event.event) {
                "task.changed" -> {
                    val conversation = id("conversation_id")
                    if (conversation == null || shown?.conversation_id == null || conversation == shown.conversation_id) editor.refresh()
                }
                // Who is driving there, and when they arrive, is read from our texts (D296).
                "message.created" -> {
                    val conversation = shown?.conversation_id ?: shown?.customer_conversation_id
                    if (id("direction") == MessageDirection.OUTBOUND && id("conversation_id") == conversation) editor.refresh()
                }
                "contact.changed" -> if (event.changesContact(shown?.contact_id)) editor.refresh()
                // What is left to ask for on finished work.
                "quote.updated", PAYMENT_UPDATED ->
                    if (shown?.done == true && id("conversation_id") == shown.conversation_id) editor.refresh()
                // One that failed may be what the customer was told about the visit.
                "message.status" -> if (shown == null || id("message_id") == shown.message_id || id("status") == MessageStatus.FAILED) editor.refresh()
            }
        }
    }
    // #215: a frame missed while the channel or the app was away.
    LaunchedEffect(editor) { graph.realtime.reconnected.collect { editor.refresh() } }
    ResyncOnResume(taskId) { editor.refresh() }

    // These start beside the task rather than after it, so the screen fills in once.
    val members = rememberCacheFirst(graph.storeCache, CacheKeys.inboxMembers(companyId)) {
        mutations.members(companyId).data
    }.valueOrNull()
    var writes by remember(taskId) { mutableIntStateOf(0) }
    val freshness = writes + editor.reads + task?.updated_at.hashCode()
    val notes = remember(taskId) { TaskNotes(mutations, companyId, taskId) }
    LaunchedEffect(notes, freshness) { notes.load() }
    val references = rememberReferenceSource(graph, companyId) { target ->
        when (target) {
            is ReferenceTarget.Task -> onOpenTask?.invoke(target.id)
            is ReferenceTarget.Contact -> onOpenContact?.invoke(target.id)
            is ReferenceTarget.Conversation -> onOpenConversation?.invoke(target.id, null)
        }
    }
    val links by produceState(emptyList<TaskLink>(), taskId, freshness) {
        runCatching { references.repo.links(companyId, taskId) }.onSuccess { value = it }
    }

    val shown = task
    if (shown == null) {
        Column(modifier.fillMaxSize()) {
            DetailTopBar(t("contactsTasks.taskHeading"), onBack)
            val problem = failure
            when {
                problem == null -> TaskDetailSkeleton()
                // Reading it again would only say the same.
                problem.code == ApiErrorCode.NOT_FOUND -> Text(
                    problem.message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(24.dp),
                )
                else -> LoadError(
                    problem.message,
                    onRetry = {
                        failure = null
                        editor.refresh()
                    },
                )
            }
        }
        return
    }
    val repo = remember(graph) { MessagingRepository(graph.api) }
    FileHoldHost(repo, companyId, me) {
        TaskDetailContent(
            graph, mutations, companyId, me, shown, editor, members, notes, links, references, freshness,
            onChanged = { writes++ },
            onBack = onBack,
            onOpenConversation = onOpenConversation,
            onAskForPayment = onAskForPayment,
            onOpenTask = onOpenTask,
            onOpenContact = onOpenContact,
            onOpenCall = onOpenCall,
            modifier = modifier,
        )
    }
}

/** The visit whose form is open. Null in it books another, like the last one when there is one. */
private class OpenBooking(val visit: VisitAhead?, val after: VisitAhead?)

@Composable
private fun TaskDetailContent(
    graph: AppGraph,
    mutations: TaskMutations,
    companyId: String,
    me: Me,
    task: TaskDetail,
    editor: TaskEditor,
    members: List<Member>?,
    notes: TaskNotes,
    links: List<TaskLink>,
    references: ReferenceSource,
    /** Moves on when the task, or anything written about it, changes. */
    freshness: Int,
    /** Something that is not on the task itself was written: a note, a comment or a link. */
    onChanged: () -> Unit,
    onBack: () -> Unit,
    onOpenConversation: ((conversationId: String, messageId: String?) -> Unit)?,
    onAskForPayment: ((conversationId: String, about: PaymentPrefill) -> Unit)?,
    onOpenTask: ((taskId: String) -> Unit)?,
    onOpenContact: ((contactId: String) -> Unit)?,
    onOpenCall: ((sessionId: String) -> Unit)?,
    modifier: Modifier,
) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    // #107: the task came from a number this person can't see. The server leaves out the
    // message, files and notes, and refuses a new note.
    val noAccess = task.viewer_level == "none"
    val nameOf: (String?) -> String? = { id -> members?.firstOrNull { it.user_id == id }?.display_name?.ifBlank { null } }

    var isLate by remember { mutableStateOf(false) }
    if (isLate) {
        val monday = mondayOf(workspaceNow().toLocalDate())
        val planner = remember(companyId) { PlannerApi(graph.api, companyId) }
        RunningLateSheet(
            people = listOf(me.user_id),
            meUserId = me.user_id,
            nameOf = nameOf,
            busy = false,
            load = planner::late,
            onDismiss = { isLate = false },
            onMove = { change, message ->
                isLate = false
                graph.finish {
                    try {
                        graph.saveVisits(planner, companyId, monday, change, message, locale, editor::refresh)
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (cause: Exception) {
                        graph.taskNotices.tryEmit(TaskNotice(cause.userMessage(locale)))
                    }
                }
            },
        )
    }
    var booking by remember { mutableStateOf<OpenBooking?>(null) }
    booking?.let { chosen ->
        BookTaskSheet(
            graph = graph,
            companyId = companyId,
            taskId = task.id,
            title = task.title,
            visit = chosen.visit,
            after = chosen.after,
            timezone = me.company?.timezone,
            onClose = { booking = null },
            onOpenTask = null,
            onChanged = editor::refresh,
            onOffered = { news ->
                editor.refresh()
                graph.taskNotices.tryEmit(TaskNotice(news))
            },
        )
    }
    val offers = rememberCacheFirst(
        graph.storeCache,
        CacheKeys.visitOffers(companyId, task.id),
        refreshKey = editor.reads,
        enabled = !noAccess && !task.done && visitsAhead(task, workspaceNow()).isEmpty(),
    ) { VisitOffersApi(graph.api, companyId).ofTask(task.id) }.valueOrNull()
    var linking by remember { mutableStateOf<String?>(null) }
    fun changeLinks(send: suspend () -> Unit) {
        editor.report(null)
        // It's saved even if you leave right away.
        graph.appScope.launch(Dispatchers.Main.immediate) {
            try {
                send()
                onChanged()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                editor.report(linkErrorMessage(cause, locale))
            }
        }
    }
    fun unlink(link: TaskLink) =
        changeLinks { references.repo.removeLink(companyId, task.id, link.task_id, link.relation) }
    val canWrite = MemberRole.has(role, Capability.CONVERSATIONS_NOTE)
    suspend fun deleteWords(item: TaskFeedItem) {
        if (item.kind != "note") {
            mutations.deleteComment(companyId, task.id, item.id)
            return
        }
        val deletion = RecordDeletionRepository(graph.api)
        deletion.deleteMessage(companyId, item.id)
        graph.taskNotices.tryEmit(
            TaskNotice(AppStrings.translate(locale, "thread.noteDeleted")) {
                try {
                    deletion.restoreMessage(companyId, item.id)
                    onChanged()
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    editor.report(AppStrings.translate(locale, "thread.restoreFailed"))
                }
            },
        )
    }
    linking?.let { relation ->
        TaskPickerSheet(
            repo = references.repo,
            companyId = companyId,
            excludeTaskId = task.id,
            onPick = { other ->
                linking = null
                changeLinks { references.repo.addLink(companyId, task.id, relation, other.id) }
            },
            onDismiss = { linking = null },
        )
    }
    var asksWhichToDelete by remember { mutableStateOf(false) }
    fun delete(reach: TaskScope?) {
        haptics.reject()
        editor.delete(reach)
    }
    if (asksWhichToDelete) {
        DeleteScopeDialog(
            onPick = {
                asksWhichToDelete = false
                delete(it)
            },
            onDismiss = { asksWhichToDelete = false },
        )
    }
    editor.scopeAsk?.let { answer ->
        ScopeDialog(
            title = t("contactsTasks.scopeTitle"),
            thisLabel = t("contactsTasks.scopeThis"),
            futureLabel = t("contactsTasks.scopeFuture"),
            question = t("contactsTasks.scopeBody"),
            onPick = { answer.complete(it) },
            onDismiss = { answer.complete(null) },
        )
    }

    fun toggleDone() {
        if (task.done) haptics.tap() else haptics.confirm()
        editor.toggleDone(me.user_id)
    }

    val calls = remember(graph) { CallsRepository(graph.api) }
    val queued by remember(graph) { graph.outbox.rows }.collectAsState(initial = null)
    val waitingNotes = remember(queued, task.id) {
        queued.orEmpty().filter { it.kind == QueuedKind.NOTE && it.taskId == task.id && it.ownerUserId == me.user_id }
    }
    // One of them, or a file of one, has reached the server.
    val stillWaiting = waitingNotes.sumOf { it.media.size + if (it.savedNoteId == null) 1 else 0 }
    var wasWaiting by remember(task.id) { mutableIntStateOf(stillWaiting) }
    LaunchedEffect(stillWaiting) {
        if (stillWaiting < wasWaiting) {
            onChanged()
            editor.refresh()
        }
        wasWaiting = stillWaiting
    }
    // The first line is being written.
    var startsChecklist by remember { mutableStateOf(false) }
    val hasChecklist = startsChecklist || task.checklist.isNotEmpty()
    val newestNote = remember { BringIntoViewRequester() }
    var showNewest by remember { mutableStateOf(false) }
    LaunchedEffect(notes.items, waitingNotes.size) {
        if (!showNewest) return@LaunchedEffect
        showNewest = false
        // The new note has no height until the next frame.
        withFrameNanos {}
        newestNote.bringIntoView()
    }
    Column(modifier.fillMaxSize()) {
        DetailTopBar(
            title = task.number?.let(::taskNumberLabel) ?: t("contactsTasks.taskHeading"),
            onBack = onBack,
            spokenTitle = task.number?.let { t("taskLinks.numberLabel", "number" to "$it") },
        ) {
            TaskDetailMenu(
                task = task,
                noAccess = noAccess,
                canWrite = canWrite,
                canDelete = canDeleteRecords(role),
                editor = editor,
                onLink = { linking = it },
                onDelete = { if (needsScopeChoice(task.repeat)) asksWhichToDelete = true else delete(null) },
            )
        }
        editor.error?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(horizontal = TASK_SIDE, vertical = 6.dp).announcesChanges(),
            )
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(bottom = 12.dp)) {
            // Giving up on a change puts back what is saved.
            key(editor.undone) {
                TaskTitle(task, noAccess, canWrite, me.user_id, editor, onToggleDone = ::toggleDone)
                if (noAccess) {
                    Text(
                        t("contactsTasks.taskNoAccess"),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = TASK_SIDE, vertical = 6.dp),
                    )
                }
                TaskDetailFields(
                    task = task,
                    noAccess = noAccess,
                    canWrite = canWrite,
                    offer = offers?.firstOrNull(),
                    blockers = { if (!noAccess) TaskBlockers(links, onOpenTask, onRemove = ::unlink.takeIf { canWrite }) },
                    editor = editor,
                    choices = TaskChoices(
                        people = members?.filter { it.deactivated_at == null },
                        meUserId = me.user_id,
                        profiles = task.assignees.ifEmpty { listOfNotNull(task.assignee) },
                        loadTags = { mutations.tags(companyId).data },
                        searchCustomers = { graph.contactsRepo.contacts(companyId, q = it.ifEmpty { null }).data },
                    ),
                    references = references,
                    onBook = if (canWrite) ({ visit, after -> booking = OpenBooking(visit, after) }) else null,
                    onLate = { isLate = true },
                    onOpenContact = onOpenContact,
                    onOpenConversation = onOpenConversation,
                    money = { TaskMoney(graph, companyId, task, editor::refresh, onAskForPayment) },
                    billing = task.ask_in?.takeIf { task.done && onAskForPayment != null }?.let { thread ->
                        { AskForWork(graph, companyId) { onAskForPayment?.invoke(thread, PaymentPrefill(task.title, taskId = task.id)) } }
                    },
                    onOpenTask = onOpenTask,
                    onAddChecklist = { startsChecklist = true }.takeUnless { noAccess || hasChecklist },
                )
            }
            if (!noAccess) {
                TaskLinksSection(
                    links = links,
                    onOpenTask = onOpenTask,
                    onRemove = ::unlink.takeIf { canWrite },
                    modifier = Modifier.padding(start = TASK_SIDE, end = TASK_SIDE, top = 20.dp),
                )
            }
            if (hasChecklist) {
                TaskChecklist(task.checklist, readOnly = noAccess || !canWrite, editor = editor, modifier = Modifier.padding(top = 20.dp, bottom = 8.dp))
            }
            if (!noAccess) {
                Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
                    val taskFileIds = remember(task.attachments) { task.attachments.map { it.id }.toSet() }
                    TaskNotesSection(
                        notes = notes,
                        waiting = waitingNotes,
                        waitingNote = { row ->
                            WaitingTaskNote(
                                nameOf(me.user_id) ?: me.display_name.ifBlank { t("contactsTasks.you") },
                                me.user_id,
                                row.asWaitingNote(),
                                onRetry = { graph.appScope.launch { graph.outbox.retry(row.localId) } },
                                onDelete = { graph.appScope.launch { graph.outbox.store.remove(row.localId) } },
                            )
                        },
                        newest = newestNote,
                    ) { note ->
                        val mine = note.author?.user_id == me.user_id
                        TaskNote(
                            item = note,
                            author = note.author?.display_name?.ifBlank { null }
                                ?: nameOf(note.author?.user_id)
                                ?: t("contactsTasks.teammate"),
                            canEdit = canWrite && mine,
                            canDelete = canWrite && (mine || MemberRole.atLeast(role, MemberRole.ADMIN)),
                            mutations = mutations,
                            saves = graph.appScope,
                            companyId = companyId,
                            taskId = task.id,
                            onDelete = { deleteWords(note) },
                            onChanged = onChanged,
                            onError = editor::report,
                            references = references,
                            taskFileIds = taskFileIds,
                        )
                    }
                    TaskSourceBlock(
                        task,
                        Modifier.padding(horizontal = TASK_SIDE),
                        onOpenConversation = onOpenConversation,
                        onOpenCall = onOpenCall,
                    ) { sessionId ->
                        VoicemailPlayerRow(calls, companyId, sessionId, seconds = 0, transcriptShown = false)
                    }
                    TaskFiles(
                        task = task,
                        editor = editor,
                        mutations = mutations,
                        companyId = companyId,
                        nameOf = nameOf,
                        canWrite = canWrite,
                        onDeleted = {
                            onChanged()
                            editor.refresh()
                        },
                        canDeleteFile = { canDeleteFile(role, me.user_id, it.uploaded_by_user_id) },
                    )
                    TaskLog(
                        graph = graph,
                        companyId = companyId,
                        taskId = task.id,
                        reloadKey = freshness,
                        nameOf = nameOf,
                        onOpenConversation = onOpenConversation,
                        onOpenTask = onOpenTask,
                        onOpenContact = onOpenContact,
                    )
                }
            }
        }
        if (!noAccess && canWrite) {
            TaskNoteComposer(
                graph = graph,
                companyId = companyId,
                taskId = task.id,
                // A task made from a text keeps its notes in that thread.
                conversationId = task.conversation_id.takeIf { task.message_id != null },
                references = references,
                meUserId = me.user_id,
                onKept = { showNewest = true },
            )
        }
    }
}

@Composable
private fun DetailTopBar(
    title: String,
    onBack: () -> Unit,
    spokenTitle: String? = null,
    menu: @Composable () -> Unit = { Spacer(Modifier.size(44.dp)) },
) {
    Row(
        Modifier.fillMaxWidth().padding(start = TASK_SIDE, end = TASK_SIDE, top = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PaperIconButton(
            icon = Icons.AutoMirrored.Outlined.ArrowBack,
            contentDescription = t("contactsTasks.backToTasks"),
            onClick = onBack,
        )
        Text(
            title,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.weight(1f).semantics {
                heading()
                if (spokenTitle != null) contentDescription = spokenTitle
            },
        )
        menu()
    }
}

/** #712: what is rarely done to a task. */
@Composable
private fun TaskDetailMenu(
    task: TaskDetail,
    noAccess: Boolean,
    canWrite: Boolean,
    canDelete: Boolean,
    editor: TaskEditor,
    onLink: (relation: String) -> Unit,
    onDelete: () -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val hasDate = task.scheduled_at != null || task.due_at != null || task.due_on != null
    val canChange = !noAccess && canWrite
    val canConfirm = canChange && (task.confirmed_at != null || (!task.done && hasDate))
    val actions = taskActions(
        TaskActionsInput(
            done = task.done,
            hasAccess = !noAccess,
            canDelete = canDelete,
            canOpen = false,
            canCopyLink = false,
            allowedActions = task.allowed_actions,
            canMoveDue = false,
            confirmed = if (canConfirm) task.confirmed_at != null else null,
            following = if (noAccess) null else task.subscribed,
            canLink = canChange,
            canRemoveCustomer = canChange && task.contact != null && !task.isFromSource(),
        ),
        // Its circle is beside this menu.
    ).filter { it.id != TaskActionId.DONE }
    Box {
        PaperIconButton(
            icon = Icons.Outlined.MoreHoriz,
            contentDescription = t("contactsTasks.taskActions"),
            onClick = { open = true },
        )
        RecordMenu(
            expanded = open,
            onDismiss = { open = false },
            actions = actions,
            onSelect = { action, choice ->
                when (action) {
                    TaskActionId.CONFIRMED -> editor.toggleConfirmed()
                    TaskActionId.LINK -> choice?.let(onLink)
                    TaskActionId.REMOVE_CUSTOMER -> editor.removeCustomer()
                    TaskActionId.FOLLOWING -> editor.toggleFollowing()
                    TaskActionId.DELETE -> onDelete()
                }
            },
        )
    }
}

@Composable
private fun TaskTitle(
    task: TaskDetail,
    noAccess: Boolean,
    canWrite: Boolean,
    meUserId: String,
    editor: TaskEditor,
    onToggleDone: () -> Unit,
) {
    val alerts = if (noAccess) null else alertSign(task, meUserId)
    val showsCircle = !noAccess && (canWrite || task.done)
    val style = MaterialTheme.typography.titleLarge.copy(
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.onSurface,
    )
    RecordHeader(
        // Its circle and words line up with the icons and values under it.
        modifier = Modifier.padding(start = if (showsCircle) TASK_ROW_START + 12.dp else TASK_SIDE, end = TASK_SIDE, top = 6.dp),
        leading = if (!showsCircle) {
            null
        } else {
            {
                Box(Modifier.size(24.dp, TASK_TOUCH), contentAlignment = Alignment.Center) {
                    DoneCircle(
                        done = task.done,
                        onToggle = { onToggleDone() },
                        touch = TASK_TOUCH,
                        enabled = canWrite && task.doneToggleAllowed(),
                        modifier = Modifier.requiredSize(TASK_TOUCH),
                    )
                }
            }
        },
        title = {
            if (!canWrite) Text(task.title, style = style, modifier = Modifier.padding(vertical = fieldLinePadding(style))) else FieldText(
                value = task.title,
                onSave = { title, _ -> editor.rename(title) },
                label = t("contactsTasks.taskTitlePlaceholder"),
                maxLength = TASK_TITLE_MAX,
                style = style,
                required = true,
                saveFailures = editor.saveFailures,
            )
        },
        meta = {
            when (alerts) {
                AlertSign.FOLLOWING -> RecordSign(Icons.Outlined.NotificationAdd, t("contactsTasks.following"))
                AlertSign.MUTED -> RecordSign(Icons.Outlined.NotificationsOff, t("thread.mutedBadge"))
                null -> Unit
            }
        },
    )
}

/** "Done Dec 24, 1:10 PM by Sam Rivera". Working alone, there is no need to say who. */
@Composable
private fun DoneLine(task: TaskDetail, by: String?, now: ZonedDateTime) {
    val time = doneWhen(task.done_at, now) ?: return
    val day = "when" to formatWhen(time, now, LocalAppLocale.current)
    FieldRow(Icons.Outlined.CalendarToday) {
        FieldButton(
            text = if (by == null) t("contactsTasks.doneWhen", day) else t("contactsTasks.doneWhenBy", day, "name" to by),
            onClick = null,
        )
    }
}

/** Who finished it, when that says something. */
@Composable
private fun TaskChoices.finisherOf(task: TaskDetail): String? {
    val id = task.done_by_user_id?.takeIf { hasCrew && task.done } ?: return null
    return if (id == meUserId) t("thread.you") else people?.firstOrNull { it.user_id == id }?.display_name?.ifBlank { null }
}

/** The text or call it was made from decides who the customer is. */
private fun TaskDetail.isFromSource() = message_id != null || source_call != null || source != null

@Composable
private fun TaskDetailFields(
    task: TaskDetail,
    noAccess: Boolean,
    canWrite: Boolean,
    /** The times its customer was texted. */
    offer: VisitOffer?,
    blockers: @Composable () -> Unit,
    editor: TaskEditor,
    choices: TaskChoices,
    references: ReferenceSource,
    /** Null for somebody who can only read. */
    onBook: ((visit: VisitAhead?, after: VisitAhead?) -> Unit)?,
    onLate: () -> Unit,
    onOpenContact: ((contactId: String) -> Unit)?,
    onOpenConversation: ((conversationId: String, messageId: String?) -> Unit)?,
    money: @Composable () -> Unit,
    billing: (@Composable () -> Unit)?,
    onOpenTask: ((taskId: String) -> Unit)?,
    onAddChecklist: (() -> Unit)?,
) {
    val locale = LocalAppLocale.current
    val now = workspaceNow()
    val due = taskDue(task, now.zone)
    val bookedAt = parseInstant(task.scheduled_at)
    val visits = visitsAhead(task, now)
    val you = t("thread.you")
    val teammate = t("contactsTasks.teammate")
    val nobody = t("contactsTasks.planNobody").replaceFirstChar(Char::lowercase)
    val crewText: ((List<String>) -> String)? =
        if (choices.hasCrew && crewsDiffer(task.assigneeIdList, visits)) {
            { ids -> joinNames(peopleNames(ids, choices, you, teammate), locale) ?: nobody }
        } else {
            null
        }
    val marks: (@Composable () -> Unit)? = if (task.calendar_hold || task.confirmed_at != null) {
        {
            Row(
                Modifier.heightIn(min = TASK_TOUCH).padding(end = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                VisitMarks(task.calendar_hold, confirmed = task.confirmed_at != null)
            }
        }
    } else {
        null
    }
    @Composable
    fun otherOne(id: String, day: TaskWhen, icon: ImageVector, words: String) =
        OtherTaskRow(icon, t(words, "when" to formatWhen(day, now, locale)), onOpenTask?.let { open -> { open(id) } })
    val next = task.next_task?.takeIf { task.done }?.let { it.id to taskWhen(it.scheduled_at, it.due_on, it.due_at, now) }
    val last = task.last_task?.takeUnless { task.done }?.let { one ->
        parseInstant(one.done_at)?.let { one.id to TaskWhen(it.atZone(now.zone).toLocalDate(), at = null, booked = false) }
    }
    // What was read on another day says nothing about this one.
    val today = task.on_my_way?.takeIf { visits.any { visit -> visit.at.toLocalDate() == now.toLocalDate() } }
    val finisher = choices.finisherOf(task)
    TaskFields(
        values = TaskFieldValues(
            due = due,
            assigneeIds = task.assigneeIdList,
            customer = taskCustomerName(task.contact, task.source_call, locale),
            address = taskAddressLine(task),
            addressSource = task.addr_provenance.takeIf { task.addr_street != null }
                ?.let { addressProvenanceLabel(it, locale) },
            notes = task.description,
            priority = task.priority,
            labels = task.labels,
            repeat = task.repeat?.takeUnless { it.stopped }?.let(RepeatDraft::from),
        ),
        edits = TaskFieldEdits(
            onDue = editor::setDue,
            onAssignees = editor::setAssignees,
            onCustomer = if (noAccess || !canWrite || task.contact != null || task.isFromSource()) null else ({ it?.let(editor::setCustomer) }),
            onAddress = editor::setAddress,
            onNotes = editor::setNotes,
            onPriority = editor::setPriority,
            onAddLabel = editor::addLabel,
            onRemoveLabel = editor::removeLabel,
            onRepeat = editor::setRepeat,
        ),
        choices = choices,
        now = now,
        saved = true,
        readOnly = !canWrite,
        finished = if (!task.done) null else ({
            DoneLine(task, finisher, now)
            money()
        }),
        onAddChecklist = onAddChecklist,
        onBook = onBook?.takeUnless { noAccess || task.done || (bookedAt != null && visits.isEmpty()) }?.let { { it(null, visits.lastOrNull()) } },
        blockers = blockers,
        booking = if (noAccess) null else ({
            if (bookedAt != null) TaskVisits(task, visits, now, marks, crewText, onBook?.let { book -> { book(it, null) } })
            if (offer != null && visits.isEmpty() && !task.done) {
                TaskOffer(
                    offer, now, editor.bookingPicked,
                    onBook = onBook?.let { { editor.bookPicked(offer.id) } },
                    onStop = onBook?.let { { editor.stopWaiting(offer.id) } },
                )
            }
        }),
        peopleAreNamed = (crewText != null && crewsNameEverybody(task.assigneeIdList, visits)) ||
            (finisher != null && task.assigneeIdList == listOf(task.done_by_user_id)),
        bookedDay = bookedAt?.atZone(now.zone)?.toLocalDate(),
        dueMarks = marks.takeIf { bookedAt == null },
        onOpenCustomer = task.contact?.let { contact -> onOpenContact?.let { open -> { open(contact.id) } } },
        onOpenConversation = (task.conversation_id ?: task.customer_conversation_id)?.takeUnless { noAccess }
            ?.let { id -> onOpenConversation?.let { open -> { open(id, null) } } },
        onMyWay = today?.takeIf { canWrite && (it.late || it.choices.isNotEmpty()) }?.let { offer -> { OnMyWayButton(offer, onLate) { editor.sayOnMyWay(offer, it) } } },
        told = today?.let { said -> { OnMyWayLine(said, now, choices) } },
        // They have just heard that somebody is coming.
        reminder = if (!canWrite || (whoIsComing(today, now) ?: today?.expected) != null) null else ({ CustomerReminder(task, due, now, onChange = editor::setReminders) }),
        references = references.takeUnless { noAccess },
        textingCustomer = task.contact?.name.orEmpty().takeIf { task.conversation_id != null },
        billing = billing,
        onAgain = editor::doAgain.takeIf { onBook != null && !noAccess },
        nextOne = next?.second?.let { day -> { otherOne(next.first, day, Icons.Outlined.Repeat, "contactsTasks.nextOne") } },
        lastOne = last?.let { (id, day) -> { otherOne(id, day, Icons.Outlined.History, "contactsTasks.lastDone") } },
        saveFailures = editor.saveFailures,
    )
}

/** Only where a text can go out: someone to text, a date to come, and reminders turned on for the workspace. */
@Composable
private fun CustomerReminder(task: TaskDetail, due: TaskDue?, now: ZonedDateTime, onChange: (Boolean) -> Unit) {
    val reminders = task.reminders
    val canRemind = task.viewer_level != "none" && !task.done && !task.calendar_hold && task.conversation_id != null &&
        due != null && !due.isPast(now.toLocalDateTime()) &&
        reminders?.state != "no_customer_thread" && reminders?.state != "none_configured"
    if (!canRemind) return
    val locale = LocalAppLocale.current
    val on = !task.reminders_off
    val news = if (!on) {
        null
    } else {
        when (reminders?.state) {
            "sent" -> t("contactsTasks.remindSent")
            "held" -> t("contactsTasks.remindHeld")
            "none_queued" -> t("contactsTasks.remindNoneQueued")
            "queued" -> reminders.next_send_at?.let {
                t("contactsTasks.remindQueued", "when" to TimestampFormat.label(it, TimestampFormat.Style.LONG, locale))
            }
            else -> null
        }
    }
    FieldRow(
        Icons.Outlined.Notifications,
        Modifier.toggleable(on, role = Role.Switch, onValueChange = onChange),
        action = { Switch(checked = on, onCheckedChange = null, modifier = Modifier.padding(top = 8.dp, end = 12.dp)) },
    ) {
        val style = MaterialTheme.typography.bodyLarge
        Text(
            t("contactsTasks.remindCustomer"),
            style = style,
            modifier = Modifier.padding(top = fieldLinePadding(style), bottom = if (news == null) fieldLinePadding(style) else 0.dp),
        )
        if (news != null) {
            Text(
                news,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(bottom = 10.dp),
            )
        }
    }
}

/** The screen's own shape while a task loads for the first time. */
@Composable
private fun TaskDetailSkeleton() {
    Column(Modifier.fillMaxWidth().padding(start = TASK_ROW_START, top = 6.dp)) {
        @Composable
        fun Line(icon: Dp, width: Dp, height: Dp) {
            Row(Modifier.height(TASK_TOUCH), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.width(TASK_TOUCH), contentAlignment = Alignment.Center) {
                    SkeletonBlock(icon, icon, shape = CircleShape)
                }
                SkeletonBlock(width, height)
            }
        }
        Line(TASK_CIRCLE, width = 220.dp, height = 20.dp)
        listOf(120.dp, 150.dp, 90.dp, 160.dp, 210.dp, 110.dp).forEach { Line(IconSize.Large, it, 14.dp) }
    }
}
