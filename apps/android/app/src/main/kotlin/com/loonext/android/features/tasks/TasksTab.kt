package com.loonext.android.features.tasks

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddTask
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.features.shell.LocalShellPageActive
import com.loonext.android.features.thread.QueuedKind
import com.loonext.android.features.thread.WaitingStarts
import com.loonext.android.features.thread.rememberWaitingStarts
import com.loonext.android.ui.common.AppSnackbarHost
import com.loonext.android.ui.common.DropdownMenu
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.MainActionButton
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.RefreshBox
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.ScreenTitle
import com.loonext.android.ui.common.cappedAtLargeText
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberCsvSave
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.showUndo
import com.loonext.android.ui.common.stepsAside
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.valueOrNull
import java.time.Instant
import java.time.LocalDate
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

private const val SEARCH_DELAY_MS = 250L

/** What changes a list of tasks. A row names its customer too. */
internal val TASK_LIST_EVENTS = setOf("task.changed", "message.status", "contact.changed")

/** The refresh is silent, so the indicator holds for a beat of its own. */
private const val PULL_INDICATOR_MS = 650L

/** What the Tasks tab opens with. */
sealed interface TasksStart {
    data class Of(val assignee: String) : TasksStart
    data class Planner(val day: LocalDate? = null) : TasksStart
}

/** Every open task in one list, by the day it falls on. A row opens the task above the shell. */
@Composable
fun TasksTab(
    graph: AppGraph,
    companyId: String,
    me: Me,
    modifier: Modifier = Modifier,
    onOpenTask: (taskId: String) -> Unit,
    /** What to land on, for somebody sent here from a shorter list or a notice. */
    startWith: TasksStart? = null,
    onStarted: () -> Unit = {},
    /** The Planner covers the app, so it closes when this changes and another link is opened. */
    linksOpened: Int = 0,
) {
    val cache = graph.storeCache
    val mutations = remember(companyId) { TaskMutations(graph.api) }
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val snackbar = remember { SnackbarHostState() }
    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    val canDelete = canDeleteRecords(role)
    val canWrite = MemberRole.has(role, Capability.CONVERSATIONS_NOTE)

    var filters by rememberSaveable(companyId, stateSaver = TaskListFiltersSaver) { mutableStateOf(TaskListFilters()) }
    var search by rememberSaveable(companyId) { mutableStateOf("") }
    var searching by rememberSaveable(companyId) { mutableStateOf(false) }
    var showDone by rememberSaveable(companyId) { mutableStateOf(false) }
    var selection by remember(companyId) { mutableStateOf<Set<String>?>(null) }
    var refreshKey by remember(companyId) { mutableIntStateOf(0) }
    var pulling by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }
    var savingBulk by remember { mutableStateOf(false) }
    var newTaskOpen by remember { mutableStateOf(false) }
    var planner by remember(linksOpened) { mutableStateOf<TasksStart.Planner?>(null) }
    var assigning by remember { mutableStateOf<Task?>(null) }
    var asksWhichToDelete by remember { mutableStateOf<Task?>(null) }

    val members = rememberCacheFirst(cache, CacheKeys.inboxMembers(companyId), refreshKey) {
        mutations.members(companyId).data
    }.valueOrNull()
    val tags = rememberCacheFirst(cache, CacheKeys.inboxTags(companyId), refreshKey) {
        mutations.tags(companyId).data
    }.valueOrNull().orEmpty()
    val people = members.orEmpty().filter { it.deactivated_at == null }
    // Unknown counts as a crew, so a crew's list does not move once the names arrive.
    val showPeople = members == null || people.size > 1

    val open = rememberCacheFirst(cache, taskListKey(companyId, filters, TaskStatus.OPEN), refreshKey) {
        mutations.openTasks(companyId, filters)
    }
    val doneKey = taskListKey(companyId, filters, TaskStatus.DONE)
    val done = rememberCacheFirst(cache, doneKey, refreshKey, enabled = showDone) {
        val loaded = cache.flowOf<Page<Task>>(doneKey).value?.data?.size ?: 0
        mutations.list(companyId, filters, TaskStatus.DONE, pages = maxOf(1, (loaded + TASK_PAGE_SIZE - 1) / TASK_PAGE_SIZE))
    }
    val openTasks = rememberLastLoaded(open, companyId)?.data

    LaunchedEffect(startWith) {
        when (startWith) {
            null -> return@LaunchedEffect
            is TasksStart.Planner -> planner = startWith
            is TasksStart.Of -> {
                search = ""
                filters = TaskListFilters(assignee = startWith.assignee)
            }
        }
        onStarted()
    }
    LaunchedEffect(search) {
        val q = search.trim()
        if (q == filters.q) return@LaunchedEffect
        delay(SEARCH_DELAY_MS)
        filters = filters.copy(q = q)
    }
    LaunchedEffect(companyId) {
        graph.realtime.events.collect { event ->
            if (event.event in TASK_LIST_EVENTS) refreshKey++
        }
    }
    LaunchedEffect(companyId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    ResyncOnResume(companyId) { refreshKey++ }
    LaunchedEffect(pulling) {
        if (!pulling) return@LaunchedEffect
        delay(PULL_INDICATOR_MS)
        pulling = false
    }
    BackHandler(enabled = selection != null && LocalShellPageActive.current) { selection = null }

    fun say(message: String) {
        if (!scope.isActive) {
            graph.taskNotices.tryEmit(TaskNotice(message))
            return
        }
        scope.launch {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showSnackbar(message)
        }
    }

    fun translate(key: String) = AppStrings.translate(locale, key)

    fun memberName(id: String?): String? = when (id) {
        null -> null
        me.user_id -> me.display_name.ifBlank { translate("contactsTasks.you") }
        else -> members?.firstOrNull { it.user_id == id }?.display_name?.ifBlank { null }
    }

    /** Changes what is on screen now. The refresh after the save brings the server's own answer. */
    fun show(status: String, change: (List<Task>) -> List<Task>) {
        val key = taskListKey(companyId, filters, status)
        val page = cache.flowOf<Page<Task>>(key).value ?: return
        cache.put(key, page.copy(data = change(page.data)))
    }

    suspend fun save(write: suspend () -> Unit): Boolean = try {
        write()
        true
    } catch (cause: CancellationException) {
        throw cause
    } catch (cause: Exception) {
        say(cause.userMessage(locale))
        false
    } finally {
        refreshKey++
    }

    suspend fun setDone(task: Task, isDone: Boolean): Boolean {
        val moved = listOf(
            task.copy(done = isDone, done_at = Instant.now().toString().takeIf { isDone }, done_by_user_id = me.user_id.takeIf { isDone }),
        )
        show(TaskStatus.OPEN) { rows -> rows.filterNot { it.id == task.id } + moved.filterNot { isDone } }
        show(TaskStatus.DONE) { rows -> moved.filter { isDone } + rows.filterNot { it.id == task.id } }
        return save { graph.outbox.setTaskDone(companyId, task.id, task.message_id, isDone) }
    }

    fun toggleDone(task: Task, isDone: Boolean) {
        if (isDone) haptics.confirm() else haptics.tap()
        graph.finish {
            if (!setDone(task, isDone) || !isDone) return@finish
            scope.launch {
                snackbar.currentSnackbarData?.dismiss()
                snackbar.showUndo(translate("contactsTasks.markedDone"), translate("thread.undo")) {
                    graph.finish { setDone(task, false) }
                }
            }
        }
    }

    fun assign(task: Task, ids: List<String>) {
        val changed = task.copy(assignee_ids = ids, assigned_user_id = ids.firstOrNull())
        for (status in listOf(TaskStatus.OPEN, TaskStatus.DONE)) {
            show(status) { rows -> rows.map { if (it.id == task.id) changed else it } }
        }
        graph.finish { save { mutations.setAssignees(companyId, task.id, ids) } }
    }

    fun sayDeleted(ids: List<String>, offers: List<TextOffer>, message: String) =
        graph.sayDeleted(companyId, ids, offers, message, locale, onRestored = { refreshKey++ })

    fun delete(task: Task, reach: TaskScope?) {
        haptics.reject()
        graph.finish {
            var offers = emptyList<TextOffer>()
            if (save { offers = mutations.delete(companyId, task.id, reach) }) {
                sayDeleted(listOf(task.id), offers, translate("contactsTasks.taskDeleted"))
            }
        }
    }
    asksWhichToDelete?.let { task ->
        DeleteScopeDialog(
            onPick = {
                asksWhichToDelete = null
                delete(task, it)
            },
            onDismiss = { asksWhichToDelete = null },
        )
    }

    fun changePicked(picked: List<Task>, change: BulkTaskChange) {
        savingBulk = true
        graph.finish {
            try {
                val result = mutations.bulk(companyId, picked.map { it.id }, change)
                selection = null
                val message = bulkTaskMessage(change, result, locale)
                val deleted = if (change.action == "delete") result.applied.map { it.id } else emptyList()
                if (deleted.isEmpty()) say(message) else sayDeleted(deleted, result.offers, message)
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                say(translate("contactsTasks.bulkFailed"))
            } finally {
                savingBulk = false
                refreshKey++
            }
        }
    }

    val zone = LocalWorkspaceZone.current
    val csv = rememberCsvSave(load = { mutations.exportCsv(companyId, filters, showDone, locale) }) { cause ->
        say(
            when (cause) {
                null -> translate("contactsTasks.tasksExported")
                is ApiException -> cause.userMessage(locale)
                else -> translate("contactsTasks.exportFailed")
            },
        )
    }

    fun loadMoreDone(page: Page<Task>) {
        loadingMore = true
        scope.launch {
            try {
                val next = mutations.list(companyId, filters, TaskStatus.DONE, cursor = page.next_cursor)
                cache.put(doneKey, Page((page.data + next.data).distinctBy { it.id }, next.next_cursor))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                say(cause.userMessage(locale))
            } finally {
                loadingMore = false
            }
        }
    }

    val kept = rememberWaitingStarts(graph, companyId, me.user_id, QueuedKind.TASK, onSent = { refreshKey++ })
    val waiting: (@Composable () -> Unit)? =
        if (kept.isEmpty()) null else ({ WaitingStarts(graph, kept, QueuedKind.TASK) })
    var barHeight by remember { mutableStateOf(0.dp) }
    Box(modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Column(
                Modifier.cappedAtLargeText().padding(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 4.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                val narrowing: @Composable () -> Unit = {
                    if (!searching && search.isEmpty()) {
                        PaperIconButton(Icons.Outlined.Search, t("contactsTasks.searchTasks"), onClick = { searching = true })
                    }
                    TaskFilterMenu(filters, onChange = { filters = it }, tags)
                }
                TasksHeader(
                    isPicking = selection != null,
                    canWrite = canWrite,
                    onPlanner = { planner = TasksStart.Planner() },
                    onSelect = { selection = emptySet() }.takeIf { canWrite && selection == null && !openTasks.isNullOrEmpty() },
                    onExport = { csv.start("tasks.csv") }.takeIf { MemberRole.has(role, Capability.CONTACTS_BULK) },
                    isExporting = csv.isSaving,
                    // With nobody to pick, there is no second row for these to end.
                    leading = narrowing.takeUnless { showPeople },
                )
                if (showPeople) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.weight(1f)) {
                            TaskOwnerPicker(filters, onChange = { filters = it }, teammates = people.filter { it.user_id != me.user_id })
                        }
                        narrowing()
                    }
                }
                if (searching || search.isNotEmpty()) {
                    TaskSearch(search, onSearch = { search = it }, onClose = { searching = false })
                }
            }
            RefreshBox(
                isRefreshing = pulling,
                onRefresh = {
                    haptics.tick()
                    pulling = true
                    refreshKey++
                },
                modifier = Modifier.fillMaxSize(),
            ) {
                when {
                    open is LoadState.Failed -> Column {
                        waiting?.invoke()
                        LoadError(open.message, onRetry = { refreshKey++ })
                    }
                    openTasks == null -> TaskListSkeleton()
                    else -> TaskList(
                        tasks = openTasks,
                        now = remember(openTasks, refreshKey, zone) { ZonedDateTime.now(zone) },
                        selection = selection,
                        barHeight = barHeight,
                        waiting = waiting,
                        directions = !showPeople || filters.isOnePerson,
                        onShowAll = {
                            search = ""
                            filters = TaskListFilters()
                        }.takeIf { filters.isNarrowed },
                        showDone = showDone,
                        onShowDone = { showDone = it },
                        done = done,
                        loadingMore = loadingMore,
                        onLoadMore = { done.valueOrNull()?.let(::loadMoreDone) },
                        onRetry = { refreshKey++ },
                        actions = TaskRowActions(
                            showPeople = showPeople,
                            canWrite = canWrite,
                            memberName = ::memberName,
                            onOpen = { onOpenTask(it.id) },
                            onToggleDone = ::toggleDone,
                            onToggleSelected = { task ->
                                selection = selection?.let { if (task.id in it) it - task.id else it + task.id }
                            },
                            menu = { task, expanded, dismiss ->
                                TaskRecordMenu(
                                    task = task,
                                    expanded = expanded,
                                    onDismiss = dismiss,
                                    canDelete = canDelete,
                                    graph = graph,
                                    companyId = companyId,
                                    onToggleDone = ::toggleDone,
                                    canWrite = canWrite,
                                    onAssign = { it: Task -> assigning = it }.takeIf { showPeople && canWrite },
                                    onOpen = onOpenTask,
                                    onDelete = { if (needsScopeChoice(it.repeat)) asksWhichToDelete = it else delete(it, null) },
                                    onChanged = { refreshKey++ },
                                    onMessage = ::say,
                                )
                            },
                        ),
                        // The last answer stays up, faded, while a changed filter loads.
                        modifier = Modifier.alpha(if (open is LoadState.Ready) 1f else 0.6f),
                    )
                }
            }
        }
        val chosen = selection
        if (chosen == null) {
            if (canWrite) MainActionButton(
                icon = Icons.Outlined.AddTask,
                contentDescription = t("thread.newTask"),
                onClick = { newTaskOpen = true },
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 18.dp, bottom = 10.dp),
            )
        } else {
            val doneTasks = done.valueOrNull()?.data.orEmpty().takeIf { showDone }.orEmpty()
            val picked = (openTasks.orEmpty() + doneTasks).filter { it.id in chosen }.distinctBy { it.id }
            TaskBulkBar(
                picked = picked,
                openTasks = openTasks.orEmpty(),
                people = people.takeIf { showPeople },
                meUserId = me.user_id,
                canDelete = canDelete,
                saving = savingBulk,
                loadTags = { mutations.tags(companyId).data },
                onSelectAll = { selection = openTasks.orEmpty().map { it.id }.toSet() },
                onLeave = { selection = null },
                onChange = { changePicked(picked, it) },
                onHeight = { barHeight = it },
                modifier = Modifier.padding(horizontal = 18.dp),
            )
        }
        AppSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = maxOf(76.dp, barHeight)))
    }

    assigning?.let { task ->
        MultiMemberPickerSheet(
            members = people,
            meUserId = me.user_id,
            selected = task.assigneeIdList,
            allowEmpty = true,
            onApply = { ids ->
                assigning = null
                assign(task, ids)
            },
            onDismiss = { assigning = null },
        )
    }
    if (newTaskOpen) {
        NewTaskSheet(
            graph = graph,
            companyId = companyId,
            start = NewTaskStart(),
            onDismiss = { newTaskOpen = false },
            onCreated = { refreshKey++ },
        )
    }
    planner?.let { start ->
        Dialog(
            onDismissRequest = { planner = null },
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Planner(
                graph = graph,
                companyId = companyId,
                meUserId = me.user_id,
                role = role,
                timezone = me.company?.timezone,
                startOn = start.day,
                onClose = { planner = null },
                onOpenTask = {
                    planner = null
                    onOpenTask(it)
                },
            )
        }
    }
}

/** [onSelect] is null when there is nothing to pick, and [onExport] for someone who may not export. */
@Composable
private fun TasksHeader(
    isPicking: Boolean,
    canWrite: Boolean,
    onPlanner: () -> Unit,
    onSelect: (() -> Unit)?,
    onExport: (() -> Unit)?,
    isExporting: Boolean,
    leading: (@Composable () -> Unit)?,
) {
    var menuOpen by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        ScreenTitle(t("contactsTasks.tasksTitle"), Modifier.weight(1f))
        leading?.invoke()
        PaperIconButton(Icons.Outlined.EditCalendar, t("contactsTasks.planner"), onClick = onPlanner, Modifier.stepsAside(isPicking))
        if (canWrite || onExport != null) Box(Modifier.stepsAside(isPicking)) {
            PaperIconButton(Icons.Outlined.MoreVert, t("thread.more"), onClick = { menuOpen = true })
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                if (canWrite) DropdownMenuItem(
                    text = { Text(t("contactsTasks.selectTasks")) },
                    enabled = onSelect != null,
                    onClick = {
                        menuOpen = false
                        onSelect?.invoke()
                    },
                )
                if (onExport != null) {
                    DropdownMenuItem(
                        text = { Text(t(if (isExporting) "contactsTasks.exporting" else "contactsTasks.exportCsv")) },
                        enabled = !isExporting,
                        onClick = {
                            menuOpen = false
                            onExport()
                        },
                    )
                }
            }
        }
    }
}

/** The value on screen, which outlives the wait for a different one. */
@Composable
private fun <T : Any> rememberLastLoaded(state: LoadState<T>, companyId: String): T? {
    var last by remember(companyId) { mutableStateOf<T?>(null) }
    val current = state.valueOrNull()
    SideEffect { if (current != null) last = current }
    return current ?: last
}
