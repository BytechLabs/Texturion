package com.loonext.android.features.tasks

import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.RecordHeader
import android.content.Intent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.platform.LocalFocusManager
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.PaperCard
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.BackHandler
import com.loonext.android.features.compose.AttachmentMenu
import com.loonext.android.features.compose.rememberAttachmentPicker
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material3.AlertDialog
import kotlinx.coroutines.CompletableDeferred
import androidx.compose.material3.AssistChip
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import com.loonext.android.core.model.BookingCorrection
import com.loonext.android.core.scheduled.ScheduledSend
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.AppSheet
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import com.loonext.android.core.model.doneToggleAllowed
import com.loonext.android.core.model.TaskFeedItem
import kotlin.coroutines.cancellation.CancellationException
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.loonext.android.ui.common.asHeading
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.loonext.android.AppGraph
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.BuildConfig
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.TaskActionId
import com.loonext.android.ui.common.TaskActionsInput
import com.loonext.android.ui.common.taskActions
import com.loonext.android.ui.common.visible
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AddressProvenance
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.loonext.android.core.model.canDeleteRecords
import com.loonext.android.core.model.TaskAddressInput
import com.loonext.android.core.model.TaskAttachmentItem
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.model.addressProvenanceLabel
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.activity.ActivityRecordType
import com.loonext.android.features.activity.ActivityTimeline
import com.loonext.android.ui.common.AiOrb
import com.loonext.android.ui.common.AiOrbState
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.CountryField
import com.loonext.android.ui.common.DsChip
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RecordOpenLink
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.SkeletonBlock
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.theme.BrandColor
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.jobs.groupJobPhotos

private const val NOTE_FILE_MAX_BYTES = 25L * 1024 * 1024
private const val NOTE_FILES_MAX = 10
private const val COMMENT_BODY_MAX = 4000

/**
 * Task detail (spec 23): paper-circle top bar, big done ring + 21sp title
 * (inline blur-save edit), status chip + created line, the Assignee/Due paper
 * rows, the lime-barred source-message quote, the D28 derived read-only
 * attachments union (per-item signed URLs), the merged activity+discussion
 * timeline (dashed internal-note cards), and the pinned pill note composer
 * (notes are the only door for task files). viewer_level 'none' shows the
 * task identity plus an access notice — nothing conversation-derived.
 */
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
    /** #690: a chip or a link in the task opens another task. */
    onOpenTask: ((taskId: String) -> Unit)? = null,
    /** #690: a customer chip opens the customer. */
    onOpenContact: ((contactId: String) -> Unit)? = null,
    onOpenCall: ((sessionId: String) -> Unit)? = null,
) {
    BackHandler(onBack = onBack)

    // #176 cache-first: a revisit paints the cached detail instantly while it
    // revalidates silently. Hand-rolled against StoreCache (instead of
    // rememberCacheFirst) because a refetch 404 must EVICT and replace even
    // cached data — a teammate deleting the task must not leave a stale row
    // on screen forever.
    // #228: read in composition; the fetch effect below is not composition.
    val locale = LocalAppLocale.current
    val cacheKey = CacheKeys.task(companyId, taskId)
    val detailFlow = remember(cacheKey) { graph.storeCache.flowOf<TaskDetail>(cacheKey) }
    val cachedDetail by detailFlow.collectAsState()
    var failure by remember(taskId) { mutableStateOf<LoadState.Failed?>(null) }
    var members by remember(companyId) { mutableStateOf<List<Member>>(emptyList()) }
    var refreshKey by remember(taskId) { mutableStateOf(0) }
    var actionError by remember(taskId) { mutableStateOf<String?>(null) }
    var correction by remember(taskId) { mutableStateOf<Pair<BookingCorrection, Boolean>?>(null) }

    LaunchedEffect(taskId, refreshKey) {
        try {
            detailFlow.value = mutations.detail(companyId, taskId)
            failure = null
        } catch (cause: Exception) {
            val code = (cause as? ApiException)?.code
            failure = when {
                // A teammate deleted it (task.changed → refetch → 404):
                // evict and say so instead of showing a stale row forever.
                code == ApiErrorCode.NOT_FOUND -> {
                    detailFlow.value = null
                    LoadState.Failed(
                        AppStrings.translate(locale, "contactsTasks.taskGone"),
                        code,
                    )
                }

                // Keep shown data on a quiet refresh failure.
                detailFlow.value != null -> null
                else -> LoadState.Failed(cause.userMessage(locale), code)
            }
        }
    }
    LaunchedEffect(companyId) {
        runCatching { mutations.members(companyId) }.onSuccess { members = it.data }
    }
    // Realtime: metadata changes ride task.changed; done flips ride
    // message.status. Payloads are ID-only — match and refetch via the API.
    LaunchedEffect(taskId) {
        graph.realtime.events.collect { event ->
            val detail = detailFlow.value
            when (event.event) {
                "task.changed" -> {
                    val conversation =
                        (event.payload["conversation_id"] as? JsonPrimitive)?.content
                    if (detail == null || conversation == null ||
                        detail.conversation_id == null ||
                        conversation == detail.conversation_id
                    ) {
                        refreshKey++
                    }
                }

                "message.status" -> {
                    val message = (event.payload["message_id"] as? JsonPrimitive)?.content
                    if (detail == null || message == detail.message_id) refreshKey++
                }
            }
        }
    }
    // #215: this screen carried no reconnect subscriber at all — an in-
    // foreground socket re-JOIN (which may have skipped frames while the
    // channel was down) must also refetch the detail.
    LaunchedEffect(taskId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    // ...and a frame missed while backgrounded/blurred heals on return to the
    // foreground.
    ResyncOnResume(taskId) { refreshKey++ }

    // The cached value always wins the render; the ONLY failure that may
    // outrank shown data is the explicit not-found eviction above.
    val state: LoadState<TaskDetail> = cachedDetail?.let { LoadState.Ready(it) }
        ?: failure
        ?: LoadState.Loading

    correction?.let { (queued, deleted) ->
        BookingCorrectionDialog(
            notice = queued,
            repository = remember(graph) { MessagingRepository(graph.api) },
            companyId = companyId,
            onClose = {
                correction = null
                if (deleted) onBack()
            },
        )
    }
    when (val current = state) {
        is LoadState.Loading -> Column(modifier.fillMaxSize()) {
            DetailTopBar(onBack = onBack, menu = { Spacer(Modifier.size(44.dp)) })
            TaskDetailSkeleton()
        }

        is LoadState.Failed -> Column(modifier.fillMaxSize()) {
            DetailTopBar(onBack = onBack, menu = { Spacer(Modifier.size(44.dp)) })
            if (current.code == ApiErrorCode.NOT_FOUND) {
                // Deleted (or never visible) — retrying would just 404 again.
                Text(
                    current.message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(24.dp),
                )
            } else {
                LoadError(current.message, onRetry = { refreshKey++ })
            }
        }

        is LoadState.Ready -> TaskDetailBody(
            graph = graph,
            mutations = mutations,
            companyId = companyId,
            me = me,
            detail = current.value,
            members = members,
            actionError = actionError,
            onActionError = { actionError = it },
            onChanged = { refreshKey++ },
            onPatched = { graph.storeCache.put(cacheKey, it) },
            onDeleted = onBack,
            onCorrection = { queued, deleted -> correction = queued to deleted },
            onBack = onBack,
            onOpenConversation = onOpenConversation,
            onOpenTask = onOpenTask,
            onOpenContact = onOpenContact,
            onOpenCall = onOpenCall,
            modifier = modifier,
        )
    }
}

/** Paper-circle back button · centered "Task" label · the actions circle. */
@Composable
private fun DetailTopBar(
    onBack: () -> Unit,
    menu: @Composable () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(start = 18.dp, end = 18.dp, top = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PaperIconButton(
            icon = Icons.AutoMirrored.Outlined.ArrowBack,
            contentDescription = t("contactsTasks.backToTasks"),
            onClick = onBack,
        )
        Text(
            t("contactsTasks.taskHeading"),
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.weight(1f).asHeading(),
        )
        menu()
    }
}

/**
 * First-fetch stand-in in the detail grammar (spec 23): done ring + title
 * stub, created line, the Assignee/Due paper card, then a details block.
 * With cache-first (#176) a revisit paints real data in the first frame, so
 * this can only ever show on the true first fetch of a task.
 */
@Composable
private fun TaskDetailSkeleton() {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp),
    ) {
        Row(
            Modifier.padding(top = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SkeletonBlock(30.dp, 30.dp, shape = CircleShape)
            Spacer(Modifier.width(12.dp))
            SkeletonBlock(198.dp, 17.dp)
        }
        Spacer(Modifier.height(13.dp))
        SkeletonBlock(148.dp, 11.dp)
        Spacer(Modifier.height(16.dp))
        Column(
            Modifier
                .fillMaxWidth()
                .clip(MaterialTheme.shapes.large)
                .background(MaterialTheme.colorScheme.surface)
                .padding(horizontal = 15.dp, vertical = 14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                SkeletonBlock(44.dp, 10.dp)
                Spacer(Modifier.width(20.dp))
                SkeletonBlock(88.dp, 12.dp)
            }
            Spacer(Modifier.height(19.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                SkeletonBlock(44.dp, 10.dp)
                Spacer(Modifier.width(20.dp))
                SkeletonBlock(116.dp, 12.dp)
            }
        }
        Spacer(Modifier.height(16.dp))
        SkeletonBlock(60.dp, 10.dp)
        Spacer(Modifier.height(8.dp))
        SkeletonBlock(236.dp, 12.dp)
    }
}

@Composable
private fun TaskDetailBody(
    graph: AppGraph,
    mutations: TaskMutations,
    companyId: String,
    me: Me,
    detail: TaskDetail,
    members: List<Member>,
    actionError: String?,
    onActionError: (String?) -> Unit,
    onChanged: () -> Unit,
    onPatched: (TaskDetail) -> Unit,
    onDeleted: () -> Unit,
    onCorrection: (BookingCorrection, Boolean) -> Unit,
    onBack: () -> Unit,
    onOpenConversation: ((String, String?) -> Unit)?,
    onOpenTask: ((String) -> Unit)?,
    onOpenContact: ((String) -> Unit)?,
    onOpenCall: ((String) -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val teammateLabel = t("contactsTasks.teammate")
    // #690: one resolver for the chips in the description, the notes, the
    // comments and the composer below. A tap opens what the chip names.
    val references = rememberReferenceSource(graph, companyId) { target ->
        when (target) {
            is ReferenceTarget.Task -> onOpenTask?.invoke(target.id)
            is ReferenceTarget.Contact -> onOpenContact?.invoke(target.id)
            is ReferenceTarget.Conversation -> onOpenConversation?.invoke(target.id, null)
        }
    }
    val notSavedLabel = t("contactsTasks.scopeNotSaved")
    val noAccess = detail.viewer_level == "none"
    var pickBookingCustomer by remember(detail.id) { mutableStateOf(false) }
    if (pickBookingCustomer) {
        ContactPickerSheet(
            repo = remember(graph) { ReferenceRepository(graph.api) },
            companyId = companyId,
            onPick = { customer ->
                pickBookingCustomer = false
                scope.launch {
                    try {
                        val thread = customer?.let { findBookingConversation(graph.api, companyId, it) }
                        mutations.setCustomer(companyId, detail.id, customer?.id, thread)
                        onChanged()
                    } catch (cause: Exception) {
                        onActionError(cause.userMessage(locale))
                    }
                }
            },
            onDismiss = { pickBookingCustomer = false },
        )
    }

    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    var plannerOpen by remember(detail.id) { mutableStateOf(false) }
    fun closePlanner() {
        plannerOpen = false
        onChanged()
    }
    if (plannerOpen) Dialog(
        onDismissRequest = ::closePlanner,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Planner(
            graph = graph,
            companyId = companyId,
            role = role,
            timezone = me.company?.timezone,
            bookTask = detail.id,
            onClose = ::closePlanner,
            onOpenTask = {
                closePlanner()
                if (it != detail.id) onOpenTask?.invoke(it)
            },
        )
    }
    val canDelete = canDeleteRecords(role)
    val hasNotes = detail.activity.any { it.kind == "note" }
    val hasContent = hasNotes || detail.attachments.isNotEmpty()

    // #689: the task's own history and comments. A message task keeps posting
    // thread notes; every other task takes comments.
    val asComment = detail.message_id == null
    val feed = remember(detail.id) { mutableStateListOf<TaskFeedItem>() }
    var feedCursor by remember(detail.id) { mutableStateOf<String?>(null) }
    var feedLoaded by remember(detail.id) { mutableStateOf(false) }
    var feedFailed by remember(detail.id) { mutableStateOf(false) }
    var feedReload by remember(detail.id) { mutableIntStateOf(0) }
    LaunchedEffect(detail.id, detail.updated_at, feedReload) {
        if (noAccess) return@LaunchedEffect
        try {
            val page = mutations.activity(companyId, detail.id)
            feed.clear()
            feed.addAll(page.data)
            feedCursor = page.next_cursor
            feedFailed = false
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            feedFailed = true
        }
        feedLoaded = true
    }

    fun memberName(userId: String?): String? =
        members.firstOrNull { it.user_id == userId }?.display_name?.ifBlank { null }

    fun patched(newDetail: TaskDetail) = onPatched(newDetail)

    fun applyTask(task: com.loonext.android.core.model.Task) {
        task.correction?.let { onCorrection(it, false) }
        // A due change can replace the reminder queue.
        if (task.due_at != detail.due_at || task.due_on != detail.due_on) {
            onChanged()
            return
        }
        patched(
            detail.copy(
                title = task.title,
                description = task.description,
                assigned_user_id = task.assigned_user_id,
                // #689 C: the whole crew rides every mutation response.
                assignee_ids = task.assignee_ids,
                assignees = task.assignees,
                due_at = task.due_at,
                updated_at = task.updated_at,
                // #214: reflect the saved (or cleared) structured address.
                addr_street = task.addr_street,
                addr_unit = task.addr_unit,
                addr_city = task.addr_city,
                addr_state = task.addr_state,
                addr_postal_code = task.addr_postal_code,
                addr_country = task.addr_country,
                addr_provenance = task.addr_provenance,
                // #693: a patch answers with the full row, so these ride along.
                priority = task.priority,
                labels = task.labels,
                series_id = task.series_id,
                occurrence_no = task.occurrence_no,
                repeat = task.repeat,
            ),
        )
    }

    // #693: on a repeating job an edit asks "this one" or "this and future".
    // The dialog is answered through a deferred so the save can simply await it.
    var scopeAsk by remember { mutableStateOf<CompletableDeferred<TaskScope?>?>(null) }
    var deleteScopeOpen by remember { mutableStateOf(false) }

    /** (proceed, scope): proceed is false when the person backed out of the ask. */
    suspend fun chooseScope(): Pair<Boolean, TaskScope?> {
        if (!needsScopeChoice(detail.repeat)) return true to null
        val answer = CompletableDeferred<TaskScope?>()
        scopeAsk = answer
        val picked = try {
            answer.await()
        } finally {
            scopeAsk = null
        }
        return (picked != null) to picked
    }

    var priorityOpen by remember { mutableStateOf(false) }
    var labelsOpen by remember { mutableStateOf(false) }
    var repeatOpen by remember { mutableStateOf(false) }
    val dueDate = parseInstant(detail.due_at)?.atZone(ZoneId.systemDefault())?.toLocalDate()

    var menuOpen by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var pickerOpen by remember { mutableStateOf(false) }
    var datePickerOpen by remember { mutableStateOf(false) }
    var timePickerOpen by remember { mutableStateOf(false) }
    var pickedDate by remember { mutableStateOf<LocalDate?>(null) }
    var deleting by remember { mutableStateOf(false) }

    fun toggleDone() {
        val next = !detail.done
        // Marking done commits; unmarking is a light touch. One haptic serves
        // both the header ring and the menu item — they share this path.
        if (next) haptics.confirm() else haptics.tap()
        scope.launch {
            onActionError(null)
            try {
                // D64: a call task has no message and owns its done state.
                val messageId = detail.message_id
                if (messageId != null) {
                    mutations.setDone(companyId, messageId, next)
                } else {
                    mutations.setCallTaskDone(companyId, detail.id, next)
                }
                onChanged()
            } catch (cause: Exception) {
                onActionError(cause.userMessage(locale))
            }
        }
    }

    // #689 D: shown at once and put back if the server refuses. The server
    // remembers an unfollow, so what the next fetch says is the truth.
    var following by remember(detail.id, detail.subscribed) {
        mutableStateOf(detail.subscribed)
    }

    fun toggleFollow() {
        val next = !following
        haptics.tap()
        following = next
        scope.launch {
            onActionError(null)
            try {
                mutations.follow(companyId, detail.id, next)
                onChanged()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                following = !next
                onActionError(cause.userMessage(locale))
            }
        }
    }

    fun deleteTask(deleteScope: TaskScope? = null) {
        // Destructive commit — fires once whether it came straight from the
        // menu or through the confirm dialog (both funnel here).
        haptics.reject()
        deleting = true
        scope.launch {
            onActionError(null)
            try {
                val queued = mutations.delete(companyId, detail.id, deleteScope)
                if (queued != null) {
                    onCorrection(queued, true)
                } else {
                    onDeleted()
                }
            } catch (cause: Exception) {
                onActionError(
                    if ((cause as? ApiException)?.code == ApiErrorCode.FORBIDDEN) {
                        AppStrings.translate(locale, "contactsTasks.deleteForbidden")
                    } else {
                        cause.userMessage(locale)
                    },
                )
            } finally {
                deleting = false
            }
        }
    }

    Column(modifier.fillMaxSize()) {
        DetailTopBar(onBack = onBack, menu = { Spacer(Modifier.size(44.dp)) })

        if (actionError != null) {
            Text(
                actionError,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 4.dp),
            )
        }

        LazyColumn(
            Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            // #733: the shared record header: done circle, title, quiet meta, the
            // follow toggle and overflow menu, then the labelled ways onward.
            item(key = "header") {
                val creator = detail.created_by?.display_name?.ifBlank { null }
                    ?: memberName(detail.created_by_user_id)
                val openContact = detail.contact_id?.let { contact ->
                    onOpenContact?.let { open -> { open(contact) } }
                }
                RecordHeader(
                    modifier = Modifier.padding(start = 14.dp, end = 18.dp, top = 8.dp),
                    leading = if (noAccess) {
                        null
                    } else {
                        {
                            DoneCircle(
                                done = detail.done,
                                onToggle = { toggleDone() },
                                ring = 30.dp,
                                checkSize = 16.dp,
                                ringWidth = 2.dp,
                                touch = 44.dp,
                                enabled = detail.doneToggleAllowed(),
                                modifier = Modifier.padding(top = 2.dp),
                            )
                        }
                    },
                    title = {
                        if (noAccess) {
                            Text(
                                detail.title,
                                fontSize = 21.sp,
                                fontWeight = FontWeight.SemiBold,
                                lineHeight = 26.sp,
                                letterSpacing = (-0.01).em,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 12.dp),
                                textDecoration =
                                if (detail.done) TextDecoration.LineThrough else null,
                            )
                        } else {
                            InlineEditField(
                                key = detail.id + detail.updated_at + ":title",
                                initial = detail.title,
                                maxLength = TASK_TITLE_MAX,
                                placeholder = t("contactsTasks.taskTitlePlaceholder"),
                                singleLine = true,
                                growToLines = 4,
                                allowEmpty = false,
                                textStyle = MaterialTheme.typography.titleLarge.copy(
                                    fontSize = 21.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    lineHeight = 26.sp,
                                    letterSpacing = (-0.01).em,
                                ),
                                onSave = { value ->
                                    try {
                                        val (go, picked) = chooseScope()
                                        if (!go) return@InlineEditField notSavedLabel
                                        applyTask(mutations.rename(companyId, detail.id, value, picked))
                                        null
                                    } catch (cause: Exception) {
                                        cause.userMessage(locale)
                                    }
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    },
                    meta = {
                        Row(
                            Modifier.padding(top = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(7.dp),
                        ) {
                            detail.number?.let { number ->
                                Text(
                                    taskNumberLabel(number),
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.semantics {
                                        contentDescription = AppStrings.translate(
                                            locale,
                                            "taskLinks.numberLabel",
                                            mapOf("number" to "$number"),
                                        )
                                    },
                                )
                            }
                            // AnimatedContent so the done flip morphs the chip instead
                            // of hard-swapping it.
                            AnimatedContent(
                                targetState = detail.done,
                                label = "statusChip",
                            ) { done ->
                                DsChip(
                                    t(
                                        if (done) {
                                            "contactsTasks.columnDone"
                                        } else {
                                            "contactsTasks.columnToDo"
                                        },
                                    ),
                                )
                            }
                            val created = timedText { time ->
                                listOfNotNull(
                                    t("contactsTasks.createdWhen", "when" to time(detail.created_at)),
                                    creator?.let { t("contactsTasks.createdBy", "who" to it) },
                                ).joinToString(" ")
                            }
                            Text(
                                created.visible,
                                fontSize = 11.5.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.8f),
                                modifier = Modifier.spokenAs(created),
                            )
                        }
                    },
                    trailing = {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        // Not offered without access: the server 404s a follow on a task the
                        // caller cannot see.
                        if (!noAccess) {
                            PaperIconButton(
                                icon = if (following) {
                                    Icons.Outlined.Notifications
                                } else {
                                    Icons.Outlined.NotificationsOff
                                },
                                contentDescription = t(
                                    if (following) "contactsTasks.unfollowTask" else "contactsTasks.followTask",
                                ),
                                onClick = ::toggleFollow,
                            )
                        }
                        // #712: the task's one action list, the same one the list row, the board
                        // card and the calendar entry draw. A record with nothing allowed has no menu.
                        val taskMenuActions = taskActions(
                            TaskActionsInput(
                                done = detail.done,
                                hasAccess = !noAccess,
                                canDelete = canDelete,
                                // It is already open.
                                canOpen = false,
                                canCopyLink = true,
                                allowedActions = detail.allowed_actions,
                            ),
                        )
                        if (taskMenuActions.visible().isNotEmpty()) Box {
                            PaperIconButton(
                                icon = Icons.Outlined.MoreHoriz,
                                contentDescription = t("contactsTasks.taskActions"),
                                onClick = {
                                    menuOpen = true
                                },
                            )
                            val clipboard = LocalClipboardManager.current
                            RecordMenu(
                                expanded = menuOpen,
                                onDismiss = { menuOpen = false },
                                actions = taskMenuActions,
                                onSelect = { actionId, subId ->
                                    when (actionId) {
                                        TaskActionId.COPY_LINK -> {
                                            haptics.tap()
                                            clipboard.setText(AnnotatedString(taskLink(BuildConfig.APP_ORIGIN, detail.id)))
                                        }
                                        TaskActionId.DONE -> toggleDone()
                                        TaskActionId.DUE -> {
                                            val days = subId?.toIntOrNull() ?: return@RecordMenu
                                            scope.launch {
                                                onActionError(null)
                                                try {
                                                    mutations.setDue(
                                                        companyId,
                                                        detail.id,
                                                        movedDueAt(detail.due_at, days, Instant.now(), ZoneId.systemDefault()),
                                                        scope = if (needsScopeChoice(detail.repeat)) TaskScope.This else null,
                                                    )
                                                    onChanged()
                                                } catch (cause: Exception) {
                                                    onActionError(cause.userMessage(locale))
                                                }
                                            }
                                        }
                                        TaskActionId.DELETE -> {
                                            // #89: confirm only when the task carries
                                            // notes or files; a plain task deletes now.
                                            // #693: a repeating job asks which ones go first.
                                            if (needsScopeChoice(detail.repeat)) deleteScopeOpen = true
                                            else if (hasContent) confirmDelete = true else deleteTask()
                                        }
                                    }
                                },
                            )
                        }
                    }
                    },
                    actions = if (!noAccess && openContact != null) {
                        { RecordOpenLink(t("contactsTasks.openContact"), openContact) }
                    } else {
                        null
                    },
                )
            }

            item(key = "meta") {
                val overdue = !detail.done && detail.due_at != null &&
                    parseInstant(detail.due_at)?.isBefore(Instant.now()) == true
                PaperCard(
                    Modifier
                        .fillMaxWidth()
                        .padding(start = 18.dp, end = 18.dp, top = 14.dp),
                ) {
                    // Assignee row.
                    MetaRow(
                        label = t("contactsTasks.assignee"),
                        onClick = if (noAccess) null else {
                            {
                                haptics.tap()
                                pickerOpen = true
                            }
                        },
                    ) {
                        val crewIds = detail.assigneeIdList
                        val crewNames = taskAssigneeNames(
                            crewIds,
                            detail.assignees.ifEmpty { listOfNotNull(detail.assignee) },
                            ::memberName,
                        )
                        // First person's label: "You" for me, else their name.
                        val youText = t("contactsTasks.you")
                        val crewLabels = crewIds.mapIndexed { index, id ->
                            if (id == me.user_id) youText else crewNames[index] ?: teammateLabel
                        }
                        val joiner = t("contactsTasks.andJoiner")
                        if (crewIds.isNotEmpty()) {
                            AssigneeStack(crewNames, size = 24.dp, memberIds = crewIds)
                            Spacer(Modifier.width(7.dp))
                        }
                        Text(
                            when (crewIds.size) {
                                0 -> t("contactsTasks.unassigned")
                                1 -> crewLabels[0]
                                2 -> crewLabels[0] + joiner + crewLabels[1]
                                3 -> crewLabels[0] + ", " + crewLabels[1] + joiner + crewLabels[2]
                                else -> t(
                                    "contactsTasks.assigneesAndMoreMany",
                                    "name" to crewLabels[0],
                                    "count" to "${crewIds.size - 1}",
                                )
                            },
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (crewIds.isEmpty()) {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            } else {
                                MaterialTheme.colorScheme.onSurface
                            },
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    RowDivider()
                    // Due row.
                    MetaRow(
                        label = t("contactsTasks.due"),
                        onClick = if (noAccess) null else {
                            {
                                haptics.tap()
                                datePickerOpen = true
                            }
                        },
                        trailing = if ((detail.due_at != null || detail.due_on != null) && !noAccess) {
                            {
                                IconButton(
                                    onClick = {
                                        haptics.tap()
                                        scope.launch {
                                            onActionError(null)
                                            try {
                                                applyTask(
                                                    mutations.setDue(
                                                        companyId,
                                                        detail.id,
                                                        null,
                                                    ),
                                                )
                                            } catch (cause: Exception) {
                                                onActionError(cause.userMessage(locale))
                                            }
                                        }
                                    },
                                    modifier = Modifier.size(28.dp),
                                ) {
                                    Icon(
                                        Icons.Outlined.Close,
                                        contentDescription = t("contactsTasks.clearDueDate"),
                                        modifier = Modifier.size(IconSize.Default),
                                    )
                                }
                            }
                        } else null,
                    ) {
                        Text(
                            when {
                                detail.calendar_hold -> t("contactsTasks.calendarHold")
                                detail.due_on != null -> detail.due_on + " · " + t("contactsTasks.anyTime")
                                detail.due_at == null -> t("contactsTasks.noDueDate")
                                overdue -> t(
                                    "contactsTasks.overdueDot",
                                    "due" to dueRowLabel(detail.due_at, locale),
                                )

                                else -> dueRowLabel(detail.due_at, locale)
                            },
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            // Overdue = olive emphasis, never a red scare.
                            color = when {
                                detail.due_at == null ->
                                    MaterialTheme.colorScheme.onSurfaceVariant

                                overdue -> MaterialTheme.colorScheme.secondary
                                else -> MaterialTheme.colorScheme.onSurface
                            },
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }

                    val reminder = detail.reminders
                    if (!noAccess) {
                        RowDivider()
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 12.dp)) {
                            TextButton(onClick = { plannerOpen = true }) { Text(t("contactsTasks.planBook")) }
                            detail.scheduled_at?.let {
                                Text(
                                    t("contactsTasks.scheduledWhen", "when" to dueRowLabel(it, locale)),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                    val canRemind = detail.conversation_id != null && reminder?.state != "no_customer_thread"
                    if (!noAccess && detail.message_id == null && detail.source_call == null && detail.source == null) {
                        RowDivider()
                        TextButton(onClick = { pickBookingCustomer = true }, modifier = Modifier.padding(horizontal = 12.dp)) {
                            Text(t("contactsTasks.bookingCustomer",
                                "name" to (detail.contact?.name ?: t("taskViews.pickCustomer"))))
                        }
                    }
                    if (!noAccess && ((!detail.done && (detail.due_at != null || detail.due_on != null)) || detail.confirmed_at != null)) {
                        RowDivider()
                        TextButton(onClick = {
                            scope.launch {
                                try {
                                    mutations.setConfirmation(companyId, detail.id, detail.confirmed_at == null)
                                    onChanged()
                                } catch (cause: Exception) {
                                    onActionError(cause.userMessage(locale))
                                }
                            }
                        }, modifier = Modifier.padding(horizontal = 12.dp)) {
                            Text(t(if (detail.confirmed_at == null) "contactsTasks.markConfirmed" else "contactsTasks.clearConfirmation"))
                        }
                    }
                    if (!noAccess && !detail.calendar_hold && (reminder != null || detail.due_at != null || detail.due_on != null)) {
                        RowDivider()
                        MetaRow(
                            label = t("contactsTasks.remind"),
                            // The switch IS the control; tapping the row would
                            // be a second, invisible way to toggle it.
                            onClick = null,
                            trailing = {
                                Switch(
                                    checked = canRemind && !detail.reminders_off,
                                    enabled = canRemind,
                                    onCheckedChange = { on ->
                                        haptics.tap()
                                        scope.launch {
                                            onActionError(null)
                                            try {
                                                mutations.setReminders(
                                                    companyId,
                                                    detail.id,
                                                    !on,
                                                )
                                                onChanged()
                                            } catch (cause: Exception) {
                                                onActionError(cause.userMessage(locale))
                                            }
                                        }
                                    },
                                )
                            },
                        ) {
                            Text(
                                when (if (canRemind) reminder?.state else "no_customer_thread") {
                                    "no_customer_thread" -> t("contactsTasks.remindNoCustomerThread")
                                    "none_configured" -> t("contactsTasks.remindNoneConfigured")
                                    "off" -> t("contactsTasks.remindOff")
                                    "held" -> t("contactsTasks.remindHeld")
                                    "sent" -> t("contactsTasks.remindSent")
                                    "confirmed" -> confirmedLine(detail.confirmed_by, locale)
                                    "none_queued" -> t("contactsTasks.remindNoneQueued")
                                    "queued" -> reminder?.next_send_at?.let {
                                        t("contactsTasks.remindQueued", "when" to dueRowLabel(it, locale))
                                    } ?: t("contactsTasks.remindNoneQueued")
                                    else -> when {
                                        detail.confirmed_at != null -> confirmedLine(detail.confirmed_by, locale)
                                        detail.reminders_off -> t("contactsTasks.remindOff")
                                        else -> t("contactsTasks.remindWorkspace")
                                    }
                                },
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                // Wraps before the switch instead of running under it.
                                modifier = Modifier.weight(4f, fill = false).padding(end = 8.dp),
                            )
                        }
                    }

                    // #693: priority, labels and repeat.
                    RowDivider()
                    MetaRow(
                        label = t("contactsTasks.priority"),
                        onClick = if (noAccess) null else {
                            {
                                haptics.tap()
                                priorityOpen = true
                            }
                        },
                    ) {
                        Text(
                            t(TaskPriority.labelKey(detail.priority)),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = when (detail.priority) {
                                TaskPriority.URGENT -> MaterialTheme.colorScheme.error
                                TaskPriority.HIGH -> MaterialTheme.colorScheme.secondary
                                else -> MaterialTheme.colorScheme.onSurface
                            },
                        )
                    }
                    RowDivider()
                    MetaRow(
                        label = t("contactsTasks.labels"),
                        onClick = if (noAccess) null else {
                            {
                                haptics.tap()
                                labelsOpen = true
                            }
                        },
                    ) {
                        if (detail.labels.isEmpty()) {
                            Text(
                                t("contactsTasks.noLabels"),
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        } else {
                            LabelChips(detail.labels, Modifier.weight(1f, fill = false), max = 3)
                        }
                    }
                    RowDivider()
                    MetaRow(
                        label = t("contactsTasks.repeat"),
                        onClick = if (noAccess) null else {
                            {
                                haptics.tap()
                                repeatOpen = true
                            }
                        },
                    ) {
                        val rule = detail.repeat
                        if (rule != null) {
                            RepeatLine(rule, Modifier.weight(1f, fill = false))
                        } else {
                            Text(
                                t("contactsTasks.repeatNone"),
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }

            // #214 structured job address — task identity (a task column, not
            // conversation-derived), so it shows even at 'none'. Editable inline;
            // enriched values carry a provenance badge that clears on any edit.
            item(key = "address") {
                TaskAddressSection(
                    detail = detail,
                    enabled = !noAccess,
                    onSave = { address ->
                        try {
                            val (go, picked) = chooseScope()
                            if (!go) return@TaskAddressSection notSavedLabel
                            applyTask(mutations.setAddress(companyId, detail.id, address, picked))
                            null
                        } catch (cause: Exception) {
                            cause.userMessage(locale)
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 18.dp, end = 18.dp, top = 14.dp),
                )
            }

            if (noAccess) {
                item(key = "no-access") {
                    PaperCard(
                        Modifier
                            .fillMaxWidth()
                            .padding(18.dp),
                    ) {
                        Text(
                            t("contactsTasks.taskNoAccess"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(15.dp),
                        )
                    }
                }
            } else {
                item(key = "source") {
                    val source = detail.source_message
                    // #718: the link names its source and exists only with one.
                    val sourceLink = taskSourceLink(
                        conversationId = detail.conversation_id,
                        messageId = detail.message_id,
                        source = detail.source,
                        call = detail.source_call,
                        sourceMessageDirection = source?.direction,
                        contactName = detail.contact?.name,
                        locale = LocalAppLocale.current,
                    )
                    val openSource = sourceLink?.let { link ->
                        val session = link.callSessionId
                        if (session != null && onOpenCall != null) ({ onOpenCall(session) })
                        else onOpenConversation?.let { open ->
                            { open(link.conversationId, link.messageId) }
                        }
                    }
                    if (source != null) {
                        SourceMessageCard(
                            body = source.body.ifBlank { t("contactsTasks.aPhoto") },
                            createdAt = source.created_at,
                            linkLabel = sourceLink?.label,
                            onOpenConversation = openSource,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 18.dp, end = 18.dp, top = 14.dp),
                        )
                    }
                    if (detail.message_id == null && source == null && detail.source_call == null) {
                        NoSourceCard(
                            contactName = detail.contact?.name,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 18.dp, end = 18.dp, top = 14.dp),
                        )
                    }
                    val sourceCall = detail.source_call
                    if (sourceCall != null) {
                        SourceCallCard(
                            call = sourceCall,
                            linkLabel = sourceLink?.label,
                            onOpenConversation = openSource,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 18.dp, end = 18.dp, top = 14.dp),
                        )
                    }
                }

                item(key = "description") {
                    Column(Modifier.padding(horizontal = 18.dp).padding(top = 14.dp)) {
                        SectionHeader(t("contactsTasks.description"))
                        InlineEditField(
                            key = detail.id + detail.updated_at + ":description",
                            initial = detail.description,
                            maxLength = TASK_DESCRIPTION_MAX,
                            placeholder = t("contactsTasks.descriptionPlaceholder"),
                            singleLine = false,
                            allowEmpty = true,
                            textStyle = MaterialTheme.typography.bodyMedium.copy(
                                fontSize = 13.sp,
                                lineHeight = 19.sp,
                            ),
                            onSave = { value ->
                                try {
                                    val (go, picked) = chooseScope()
                                    if (!go) return@InlineEditField notSavedLabel
                                    applyTask(
                                        mutations.describe(companyId, detail.id, value, picked),
                                    )
                                    null
                                } catch (cause: Exception) {
                                    cause.userMessage(locale)
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            references = references,
                        )
                    }
                }

                if (!noAccess) {
                    item(key = "links") {
                        TaskLinksSection(
                            repo = references.repo,
                            companyId = companyId,
                            taskId = detail.id,
                            canEdit = true,
                            reloadKey = detail.updated_at.hashCode() + feedReload,
                            onOpenTask = onOpenTask,
                            onLinksChanged = { feedReload++ },
                            modifier = Modifier.padding(horizontal = 18.dp).padding(top = 14.dp),
                        )
                    }
                }

                if (detail.attachments.isNotEmpty()) {
                    // #294 — grouped into the visits they arrived on, oldest first.
                    // One flat row made a job with four site visits look identical
                    // to a job with one, and said nothing about which pictures were
                    // the finished work. Every file already knows the note it came
                    // in on, and that note has a time, an author and a label.
                    item(key = "attachments") {
                        Column(Modifier.padding(horizontal = 18.dp).padding(top = 14.dp)) {
                            SectionHeader(
                                t("contactsTasks.files"),
                                count = detail.attachments.size,
                            )
                            groupJobPhotos(detail.attachments).forEach { group ->
                                PhotoGroupHeader(
                                    phase = group.workPhase,
                                    at = group.at,
                                    addedByUserId = group.addedByUserId,
                                    fromCustomer = group.noteId == null,
                                    // The resolver this screen already uses for
                                    // the assignee and the activity timeline.
                                    nameOf = ::memberName,
                                )
                                LazyRow(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    modifier = Modifier.padding(bottom = 10.dp),
                                ) {
                                    items(
                                        group.items.size,
                                        key = { group.items[it].id },
                                    ) { index ->
                                        AttachmentCell(
                                            item = group.items[index],
                                            mutations = mutations,
                                            companyId = companyId,
                                            onError = onActionError,
                                        )
                                    }
                                }
                            }
                            if (detail.allowed_actions?.contains("share_photos") == true) {
                                ShareJobPhotos(
                                    taskId = detail.id,
                                    photoCount = detail.attachments.count { it.kind == "image" },
                                    mutations = mutations,
                                    companyId = companyId,
                                    onError = onActionError,
                                )
                            }
                        }
                    }
                }

                item(key = "activity-label") {
                    Column(Modifier.padding(horizontal = 18.dp).padding(top = 16.dp)) {
                        SectionHeader(t("contactsTasks.activity"))
                        // #714: the job's history, the one timeline every record
                        // shows. The comments and notes below are the discussion
                        // the #689 feed still holds that the timeline does not.
                        ActivityTimeline(
                            graph = graph,
                            companyId = companyId,
                            recordType = ActivityRecordType.TASK,
                            recordId = detail.id,
                            onOpenConversation = onOpenConversation,
                            onOpenTask = onOpenTask,
                            onOpenContact = onOpenContact,
                            reloadKey = feedReload + detail.updated_at.hashCode(),
                        )
                        if (feedFailed && feed.isEmpty()) {
                            Text(
                                t("contactsTasks.activityLoadFailed"),
                                fontSize = 12.5.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        } else if (feedLoaded && feed.none { it.kind == "note" || it.kind == "comment" }) {
                            Text(
                                t(
                                    if (asComment) {
                                        "contactsTasks.activityEmptyComment"
                                    } else {
                                        "contactsTasks.activityEmpty"
                                    },
                                ),
                                fontSize = 12.5.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (feedCursor != null) {
                            TextButton(
                                onClick = {
                                    val cursor = feedCursor ?: return@TextButton
                                    scope.launch {
                                        try {
                                            val page = mutations.activity(
                                                companyId,
                                                detail.id,
                                                cursor,
                                            )
                                            feed.addAll(0, page.data)
                                            feedCursor = page.next_cursor
                                        } catch (cause: Exception) {
                                            onActionError(cause.userMessage(locale))
                                        }
                                    }
                                },
                            ) { Text(t("contactsTasks.activityEarlier")) }
                        }
                    }
                }

                // animateItem: freshly posted notes and realtime activity
                // glide into the timeline; cached repaints rebuild the whole
                // composition and never animate.
                items(feed.size, key = { "act:${feed[it].kind}:${feed[it].id}" }) { i ->
                    val item = feed[i]
                    val who = item.author?.display_name?.ifBlank { null }
                        ?: item.actor?.display_name?.ifBlank { null }
                        ?: memberName(item.author?.user_id ?: item.actor?.user_id)
                    when (item.kind) {
                        "note" -> NoteCard(
                            author = who ?: teammateLabel,
                            body = item.body.orEmpty(),
                            createdAt = item.created_at,
                            references = references,
                            modifier = Modifier.animateItem(),
                        )

                        "comment" -> CommentCard(
                            item = item,
                            author = who ?: teammateLabel,
                            canEdit = item.author?.user_id == me.user_id,
                            canDelete = item.author?.user_id == me.user_id ||
                                MemberRole.atLeast(role, MemberRole.ADMIN),
                            mutations = mutations,
                            companyId = companyId,
                            taskId = detail.id,
                            onChanged = { feedReload++ },
                            onError = onActionError,
                            references = references,
                            modifier = Modifier.animateItem(),
                        )

                        // #714: a change or a reference is the timeline's now.
                        else -> Unit
                    }
                }

                item(key = "bottom-space") { Spacer(Modifier.height(12.dp)) }
            }
        }

        // A message task posts notes in its thread; any other task takes
        // comments on the task itself (#689).
        val noteConversation = detail.conversation_id
        if (!noAccess && (asComment || noteConversation != null)) {
            NoteComposer(
                graph = graph,
                companyId = companyId,
                conversationId = if (asComment) null else noteConversation,
                taskId = detail.id,
                references = references,
                onPosted = {
                    feedReload++
                    onChanged()
                },
            )
        }
    }

    scopeAsk?.let { answer ->
        ScopeDialog(
            title = t("contactsTasks.scopeTitle"),
            thisLabel = t("contactsTasks.scopeThis"),
            futureLabel = t("contactsTasks.scopeFuture"),
            onPick = { answer.complete(it) },
            onDismiss = { answer.complete(null) },
        )
    }
    if (deleteScopeOpen) {
        ScopeDialog(
            title = t("contactsTasks.deleteScopeTitle"),
            thisLabel = t("contactsTasks.deleteScopeThis"),
            futureLabel = t("contactsTasks.deleteScopeFuture"),
            destructive = true,
            onPick = {
                deleteScopeOpen = false
                deleteTask(it)
            },
            onDismiss = { deleteScopeOpen = false },
        )
    }
    if (priorityOpen) {
        PrioritySheet(
            title = t("contactsTasks.priority"),
            selected = detail.priority,
            onPick = { value ->
                priorityOpen = false
                scope.launch {
                    onActionError(null)
                    try {
                        val (go, picked) = chooseScope()
                        if (!go) return@launch
                        applyTask(mutations.setPriority(companyId, detail.id, value, picked))
                        onChanged()
                    } catch (cause: CancellationException) {
                        throw cause
                    } catch (cause: Exception) {
                        onActionError(cause.userMessage(locale))
                    }
                }
            },
            onDismiss = { priorityOpen = false },
        )
    }
    if (labelsOpen) {
        LabelPickerSheet(
            loadTags = { mutations.tags(companyId).data },
            selected = detail.labels,
            onAdd = { label ->
                scope.launch {
                    onActionError(null)
                    try {
                        val (go, picked) = chooseScope()
                        if (!go) return@launch
                        if (label.id.isEmpty()) {
                            mutations.addLabel(companyId, detail.id, name = label.name, scope = picked)
                        } else {
                            mutations.addLabel(companyId, detail.id, tagId = label.id, scope = picked)
                        }
                        onChanged()
                    } catch (cause: CancellationException) {
                        throw cause
                    } catch (cause: Exception) {
                        onActionError(cause.userMessage(locale))
                    }
                }
            },
            onRemove = { label ->
                scope.launch {
                    onActionError(null)
                    try {
                        val (go, picked) = chooseScope()
                        if (!go) return@launch
                        mutations.removeLabel(companyId, detail.id, label.id, picked)
                        onChanged()
                    } catch (cause: CancellationException) {
                        throw cause
                    } catch (cause: Exception) {
                        onActionError(cause.userMessage(locale))
                    }
                }
            },
            onDismiss = { labelsOpen = false },
        )
    }
    if (repeatOpen) {
        fun saveRepeat(rule: com.loonext.android.core.model.TaskRepeat?) {
            repeatOpen = false
            scope.launch {
                onActionError(null)
                try {
                    applyTask(mutations.setRepeat(companyId, detail.id, rule))
                    onChanged()
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    onActionError(cause.userMessage(locale))
                }
            }
        }
        RepeatSheet(
            initial = detail.repeat?.let { RepeatDraft.from(it) }
                ?: RepeatDraft.forLinked(detail.conversation_id != null || detail.contact_id != null),
            due = dueDate,
            textingCustomer = detail.contact?.name.orEmpty().takeIf { detail.conversation_id != null },
            existing = detail.repeat != null,
            onSave = { draft -> saveRepeat(draft.toRepeat(dueDate)) },
            onStop = { saveRepeat(null) },
            onDismiss = { repeatOpen = false },
        )
    }

    if (confirmDelete) {
        ConfirmDialog(
            title = t("contactsTasks.deleteTaskTitle"),
            body = t(
                        "contactsTasks.deleteTaskBody",
                        "what" to listOfNotNull(
                            if (hasNotes) t("contactsTasks.discussionNotes") else null,
                            if (detail.attachments.isNotEmpty()) {
                                t("contactsTasks.filesLower")
                            } else {
                                null
                            },
                        ).joinToString(t("contactsTasks.andJoiner")),
                    ),
            confirmLabel = t("common.delete"),
            onConfirm = {
                confirmDelete = false
                deleteTask()
            },
            onDismiss = {
                confirmDelete = false
            },
            destructive = true,
            confirmEnabled = !deleting,
            dismissLabel = t("contactsTasks.keepTask"),
        )
    }

    if (pickerOpen) {
        MultiMemberPickerSheet(
            members = members,
            meUserId = me.user_id,
            selected = detail.assigneeIdList,
            allowEmpty = true,
            onApply = { userIds ->
                // Assignment is a commit, not a filter tweak.
                haptics.confirm()
                pickerOpen = false
                scope.launch {
                    onActionError(null)
                    try {
                        val (go, picked) = chooseScope()
                        if (!go) return@launch
                        applyTask(mutations.setAssignees(companyId, detail.id, userIds, picked))
                    } catch (cause: Exception) {
                        onActionError(cause.userMessage(locale))
                    }
                }
            },
            onDismiss = { pickerOpen = false },
        )
    }

    if (datePickerOpen) {
        val dateOnly = detail.due_on != null
        val initialDay = detail.due_on?.let(LocalDate::parse)
            ?: parseInstant(detail.due_at)?.atZone(ZoneId.systemDefault())?.toLocalDate()
        val initialMillis = initialDay
            ?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli()
        val dateState = rememberDatePickerState(initialSelectedDateMillis = initialMillis)
        DatePickerDialog(
            onDismissRequest = { datePickerOpen = false },
            confirmButton = {
                TextButton(
                    enabled = dateState.selectedDateMillis != null,
                    onClick = {
                        val millis = dateState.selectedDateMillis ?: return@TextButton
                        val date = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
                        datePickerOpen = false
                        if (dateOnly) {
                            scope.launch {
                                val (go, picked) = chooseScope()
                                if (!go) return@launch
                                try {
                                    applyTask(mutations.setDueDay(companyId, detail.id, date.toString(), picked))
                                } catch (cause: Exception) {
                                    onActionError(cause.userMessage(locale))
                                }
                            }
                        } else {
                            pickedDate = date
                            timePickerOpen = true
                        }
                    },
                ) { Text(t(if (dateOnly) "contactsTasks.setDueDate" else "contactsTasks.next")) }
            },
            dismissButton = {
                TextButton(onClick = { datePickerOpen = false }) { Text(t("common.cancel")) }
            },
        ) { DatePicker(state = dateState) }
    }

    if (timePickerOpen) {
        val existing = parseInstant(detail.due_at)?.atZone(ZoneId.systemDefault())
        val timeState = rememberTimePickerState(
            initialHour = existing?.hour ?: 9,
            initialMinute = existing?.minute ?: 0,
        )
        AlertDialog(
            onDismissRequest = { timePickerOpen = false },
            title = { Text(t("contactsTasks.dueTime")) },
            text = { TimePicker(state = timeState) },
            confirmButton = {
                TextButton(onClick = {
                    haptics.confirm()
                    val date = pickedDate ?: LocalDate.now()
                    timePickerOpen = false
                    val local = LocalDateTime.of(
                        date,
                        LocalTime.of(timeState.hour, timeState.minute),
                    )
                    // The API requires ISO 8601 WITH the local UTC offset.
                    val iso = encodeDueAt(local, ZoneId.systemDefault())
                    scope.launch {
                        onActionError(null)
                        try {
                            val (go, picked) = chooseScope()
                            if (!go) return@launch
                            applyTask(mutations.setDue(companyId, detail.id, iso, picked))
                        } catch (cause: Exception) {
                            onActionError(cause.userMessage(locale))
                        }
                    }
                }) { Text(t("contactsTasks.setDueDate")) }
            },
            dismissButton = {
                TextButton(onClick = { timePickerOpen = false }) { Text(t("common.cancel")) }
            },
        )
    }
}

@Composable
private fun BookingCorrectionDialog(
    notice: BookingCorrection,
    repository: MessagingRepository,
    companyId: String,
    onClose: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    var draft by remember(notice.id) { mutableStateOf<String?>(null) }
    var saving by remember(notice.id) { mutableStateOf(false) }
    var error by remember(notice.id) { mutableStateOf<String?>(null) }

    fun submit(cancel: Boolean) {
        saving = true
        scope.launch {
            try {
                if (cancel) repository.cancelScheduledMessage(companyId, notice.id)
                else repository.rescheduleMessage(companyId, notice.id, body = draft)
                onClose()
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }
    AppSheet(onDismissRequest = onClose) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp)) {
            Text(notice.recipient?.let { t("contactsTasks.correctionQueued", "name" to it) }
                ?: t("contactsTasks.correctionQueuedAnonymous"))
            val body = draft
            if (body != null) {
                OutlinedTextField(
                    value = body,
                    onValueChange = { draft = it.take(ScheduledSend.BODY_MAX) },
                    label = { Text(t("contactsTasks.correctionEdit")) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Row {
                TextButton(enabled = !saving && draft?.isBlank() != true, onClick = {
                    if (draft == null) draft = notice.body else submit(cancel = false)
                }) { Text(t(if (draft == null) "contactsTasks.correctionEdit" else "common.save")) }
                TextButton(enabled = !saving, onClick = { submit(cancel = true) }) {
                    Text(t("contactsTasks.correctionCancel"))
                }
                TextButton(onClick = onClose) { Text(t("common.close")) }
            }
        }
    }
}

/** "Tomorrow 9:00 AM" — the due row value (spec 23). */
private fun dueRowLabel(dueAt: String, locale: String?): String {
    return TimestampFormat.label(dueAt, TimestampFormat.Style.LONG, locale)
}

/**
 * One paper-card meta row (spec 23): 64dp micro label, content, an optional
 * trailing affordance, and a chevron when the row is tappable.
 */
@Composable
internal fun MetaRow(
    label: String,
    onClick: (() -> Unit)?,
    trailing: (@Composable () -> Unit)? = null,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            // A button role, so the reader says that this opens a menu.
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(horizontal = 15.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            label,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(64.dp),
        )
        content()
        Spacer(Modifier.weight(1f))
        trailing?.invoke()
        if (onClick != null) {
            Icon(
                Icons.Outlined.ExpandMore,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.outline,
                modifier = Modifier.size(IconSize.Small),
            )
        }
    }
}

// ---------------------------------------------------------------------------
// #214 — the task's structured job address, editable inline. Enriched values
// (an address suggested by AI at create time) carry a provenance badge; any
// edit marks the address user-authored ("manual"). A Save affordance appears
// only when the group differs from the saved row; saving no-ops server-side
// when unchanged. Mirrors the web TaskAddressSection.
// ---------------------------------------------------------------------------

private data class AddrFields(
    val street: String = "",
    val unit: String = "",
    val city: String = "",
    val state: String = "",
    val postalCode: String = "",
    val country: String = "",
) {
    fun allBlank(): Boolean =
        street.isBlank() && unit.isBlank() && city.isBlank() &&
            state.isBlank() && postalCode.isBlank() && country.isBlank()

    /** Same content as [other] once each field is trimmed? */
    fun trimmedEquals(other: AddrFields): Boolean =
        street.trim() == other.street.trim() && unit.trim() == other.unit.trim() &&
            city.trim() == other.city.trim() && state.trim() == other.state.trim() &&
            postalCode.trim() == other.postalCode.trim() &&
            country.trim() == other.country.trim()
}

private fun addrFieldsOf(detail: TaskDetail) = AddrFields(
    street = detail.addr_street.orEmpty(),
    unit = detail.addr_unit.orEmpty(),
    city = detail.addr_city.orEmpty(),
    state = detail.addr_state.orEmpty(),
    postalCode = detail.addr_postal_code.orEmpty(),
    country = detail.addr_country.orEmpty(),
)

@Composable
private fun TaskAddressSection(
    detail: TaskDetail,
    enabled: Boolean,
    onSave: suspend (TaskAddressInput?) -> String?,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    // Re-key the whole group on the server row's address signature so a settled
    // save (or a teammate's edit) re-syncs the fields, provenance, and dirty.
    val saved = addrFieldsOf(detail)
    val signature = listOf(
        detail.addr_street, detail.addr_unit, detail.addr_city, detail.addr_state,
        detail.addr_postal_code, detail.addr_country, detail.addr_provenance,
    ).joinToString("|") { it.orEmpty() }

    var fields by remember(signature) { mutableStateOf(saved) }
    var provenance by remember(signature) { mutableStateOf(detail.addr_provenance) }
    var open by remember(signature) { mutableStateOf(!saved.allBlank()) }
    var error by remember(signature) { mutableStateOf<String?>(null) }
    var saving by remember(signature) { mutableStateOf(false) }

    // Editing any field marks the whole address user-authored ("manual").
    fun edit(update: (AddrFields) -> AddrFields) {
        fields = update(fields)
        provenance = AddressProvenance.MANUAL
        error = null
    }

    val dirty = !fields.trimmedEquals(saved)
    val provLabel = addressProvenanceLabel(provenance, LocalAppLocale.current)

    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .clickable(role = Role.Button) { open = !open }
                .padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                Icons.Outlined.Place,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
            Text(
                t("contactsTasks.address"),
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
            )
            if (provLabel != null) AddressProvenanceBadge(provLabel)
            Spacer(Modifier.weight(1f))
            // #220: one-click clear of a suggested (or typed) address — shown
            // whenever any field has content. Unlike the make-task sheet, this
            // wipes the fields + provenance into local state and marks the
            // section dirty (empty ≠ the saved row), so the Save affordance
            // appears and persisting writes the cleared (null) address. Opens
            // the group so that Save row is reachable even if it was collapsed.
            // Its own clickable consumes the tap, so it never toggles.
            if (enabled && !fields.allBlank()) {
                Text(
                    t("contactsTasks.clear"),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(enabled = !saving, role = Role.Button) {
                            // Commit the clear in ONE tap (like the Due "X" +
                            // iOS/web) — staging it behind a second "Save" tap
                            // reads as "cleared" while the server still holds the
                            // address, and is silently lost on navigate-away.
                            fields = AddrFields()
                            provenance = null
                            error = null
                            scope.launch {
                                saving = true
                                error = onSave(null)
                                saving = false
                            }
                        }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
            }
            Icon(
                Icons.Outlined.ExpandMore,
                contentDescription = if (open) {
                    t("contactsTasks.hideAddress")
                } else {
                    t("contactsTasks.showAddress")
                },
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .size(IconSize.Default)
                    .rotate(if (open) 180f else 0f),
            )
        }

        if (open) {
            AddressInput(
                value = fields.street,
                placeholder = t("contactsTasks.addrStreet"),
                enabled = enabled,
                onValue = { v -> edit { it.copy(street = v) } },
                modifier = Modifier.fillMaxWidth(),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AddressInput(
                    value = fields.unit,
                    placeholder = t("contactsTasks.addrUnit"),
                    enabled = enabled,
                    onValue = { v -> edit { it.copy(unit = v) } },
                    modifier = Modifier.weight(1f),
                )
                AddressInput(
                    value = fields.city,
                    placeholder = t("contactsTasks.addrCity"),
                    enabled = enabled,
                    onValue = { v -> edit { it.copy(city = v) } },
                    modifier = Modifier.weight(1f),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AddressInput(
                    value = fields.state,
                    placeholder = t("contactsTasks.addrState"),
                    enabled = enabled,
                    onValue = { v -> edit { it.copy(state = v) } },
                    modifier = Modifier.weight(1f),
                )
                AddressInput(
                    value = fields.postalCode,
                    placeholder = t("contactsTasks.addrPostalCode"),
                    enabled = enabled,
                    onValue = { v -> edit { it.copy(postalCode = v) } },
                    modifier = Modifier.weight(1f),
                )
            }
            CountryField(
                value = fields.country,
                onValueChange = { v -> edit { it.copy(country = v) } },
                enabled = enabled,
                modifier = Modifier.fillMaxWidth(),
            )

            if (enabled && dirty) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Spacer(Modifier.weight(1f))
                    Text(
                        t("contactsTasks.reset"),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(enabled = !saving) {
                                fields = saved
                                provenance = detail.addr_provenance
                                error = null
                            }
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                    Text(
                        if (saving) t("common.saving") else t("contactsTasks.saveAddress"),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.secondary,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(enabled = !saving) {
                                val address = if (fields.allBlank()) {
                                    null
                                } else {
                                    TaskAddressInput(
                                        street = fields.street.trim().ifEmpty { null },
                                        unit = fields.unit.trim().ifEmpty { null },
                                        city = fields.city.trim().ifEmpty { null },
                                        state = fields.state.trim().ifEmpty { null },
                                        postal_code = fields.postalCode.trim().ifEmpty { null },
                                        country = fields.country.trim().ifEmpty { null },
                                        provenance = provenance ?: AddressProvenance.MANUAL,
                                    )
                                }
                                scope.launch {
                                    saving = true
                                    error = onSave(address)
                                    saving = false
                                }
                            }
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
            }
            if (error != null) {
                Text(
                    error!!,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }
        }
    }
}

/** #214 the provenance pill: sparkle + "From the message" / etc. */
@Composable
private fun AddressProvenanceBadge(label: String) {
    Row(
        Modifier
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        AiOrb(state = AiOrbState.Idle, size = 11.dp)
        Text(
            label,
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** One address input, styled to match the detail screen's inline-edit grammar. */
@Composable
private fun AddressInput(
    value: String,
    placeholder: String,
    enabled: Boolean,
    onValue: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    OutlinedTextField(
        value = value,
        onValueChange = { onValue(it.take(200)) },
        enabled = enabled,
        singleLine = true,
        placeholder = {
            Text(
                placeholder,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f),
            )
        },
        textStyle = LocalTextStyle.current.copy(fontSize = 13.sp),
        shape = MaterialTheme.shapes.medium,
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = MaterialTheme.colorScheme.surface,
            unfocusedContainerColor = MaterialTheme.colorScheme.surface,
            focusedBorderColor = MaterialTheme.colorScheme.outline,
            unfocusedBorderColor = MaterialTheme.colorScheme.surfaceContainerHigh,
        ),
        modifier = modifier,
    )
}

/** The lime-barred source-message quote card (spec 22/23 grammar). */
@Composable
private fun SourceMessageCard(
    body: String,
    createdAt: String,
    linkLabel: String?,
    onOpenConversation: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
        modifier = modifier,
    ) {
        Row(
            Modifier
                .padding(horizontal = 15.dp, vertical = 12.dp)
                .height(IntrinsicSize.Min),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                Modifier
                    .width(3.dp)
                    .fillMaxHeight()
                    .background(BrandColor.LimeBright, CircleShape),
            )
            Column(Modifier.weight(1f)) {
                Text(
                    "“$body”",
                    fontSize = 12.5.sp,
                    lineHeight = 18.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(top = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val sentAt = timedText { time ->
                        t("contactsTasks.sourceMessageWhen", "when" to time(createdAt))
                    }
                    Text(
                        sentAt.visible,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.75f),
                        modifier = Modifier.weight(1f).spokenAs(sentAt),
                    )
                    if (onOpenConversation != null && linkLabel != null) {
                        Text(
                            "$linkLabel →",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.secondary,
                            modifier = Modifier.clickable(onClick = onOpenConversation),
                        )
                    }
                }
            }
        }
    }
}

/**
 * Blur-save inline editor: saving happens when focus leaves the field with a
 * changed value; an empty value snaps back when [allowEmpty] is false. The
 * save callback returns an error sentence (null = saved) so failures keep the
 * user's text and show a calm line under the field. Styled flat — plain text
 * until focused, when a hairline outline appears.
 */
@Composable
private fun InlineEditField(
    key: String,
    initial: String,
    maxLength: Int,
    placeholder: String,
    singleLine: Boolean,
    allowEmpty: Boolean,
    textStyle: androidx.compose.ui.text.TextStyle,
    onSave: suspend (String) -> String?,
    modifier: Modifier = Modifier,
    /** #690: when set, `#` opens the picker and a read view draws chips. */
    references: ReferenceSource? = null,
    /** When set the field wraps and grows to this many lines; Done still saves. Null keeps [singleLine]. */
    growToLines: Int? = null,
) {
    val focusManager = LocalFocusManager.current
    var field by remember(key) { mutableStateOf(TextFieldValue(initial)) }
    val value = field.text
    var focused by remember(key) { mutableStateOf(false) }
    var error by remember(key) { mutableStateOf<String?>(null) }
    var editRequested by remember(key) { mutableStateOf(false) }
    val focusRequester = remember(key) { FocusRequester() }
    val scope = rememberCoroutineScope()
    val showChips = references != null && !focused && !editRequested &&
        parseReferenceTokens(value).isNotEmpty()
    LaunchedEffect(editRequested) {
        if (editRequested) focusRequester.requestFocus()
    }

    Column(modifier) {
        if (showChips) {
            // The read view: chips open their target, a tap anywhere else edits.
            Box(
                Modifier
                    .fillMaxWidth()
                    .clickable { editRequested = true }
                    .padding(horizontal = 16.dp, vertical = 16.dp),
            ) {
                ReferenceText(
                    text = value,
                    source = references,
                    style = textStyle,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
        } else {
        OutlinedTextField(
            value = field,
            onValueChange = {
                field = it.copy(text = it.text.take(maxLength))
                error = null
            },
            textStyle = textStyle,
            placeholder = {
                Text(
                    placeholder,
                    style = textStyle,
                    color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f),
                )
            },
            singleLine = growToLines == null && singleLine,
            maxLines = growToLines ?: if (singleLine) 1 else Int.MAX_VALUE,
            shape = MaterialTheme.shapes.medium,
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = Color.Transparent,
                unfocusedContainerColor = Color.Transparent,
                focusedBorderColor = MaterialTheme.colorScheme.outline,
                unfocusedBorderColor = Color.Transparent,
            ),
            // A wrapping field would otherwise take Enter as a new line; the title
            // is one sentence, so Enter and Done save and leave the field as before.
            keyboardOptions = if (growToLines != null) {
                KeyboardOptions(imeAction = ImeAction.Done)
            } else {
                KeyboardOptions.Default
            },
            keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
            modifier = Modifier
                .fillMaxWidth()
                .onPreviewKeyEvent { event ->
                    if (growToLines != null && event.key == Key.Enter) {
                        if (event.type == KeyEventType.KeyUp) focusManager.clearFocus()
                        true
                    } else {
                        false
                    }
                }
                .focusRequester(focusRequester)
                .onFocusChanged { focusState ->
                    val wasFocused = focused
                    focused = focusState.isFocused
                    if (wasFocused && !focusState.isFocused) {
                        editRequested = false
                        val trimmed = value.trim()
                        if (trimmed == initial.trim()) return@onFocusChanged
                        if (trimmed.isEmpty() && !allowEmpty) {
                            field = TextFieldValue(initial) // empty snaps back
                            return@onFocusChanged
                        }
                        scope.launch { error = onSave(trimmed) }
                    }
                },
        )
        }
        if (focused) {
            ReferencePickerFor(
                source = references,
                value = field,
                onValueChange = { field = it.copy(text = it.text.take(maxLength)) },
            )
        }
        if (error != null) {
            Text(
                error.orEmpty(),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
    }
}

/**
 * One derived-union attachment. URLs are short-lived and NEVER cached: images
 * mint on entering the composition (per view), files mint at open time and
 * hand the signed URL to the browser — the honest path without a download
 * pipeline or a FileProvider manifest entry.
 */
@Composable
private fun AttachmentCell(
    item: TaskAttachmentItem,
    mutations: TaskMutations,
    companyId: String,
    onError: (String?) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    // #228: read in composition — the fetches below are coroutines, and the
    // failures they report land on this screen in front of the reader.
    val locale = LocalAppLocale.current

    if (item.kind == "image") {
        var url by remember(item.id) { mutableStateOf<String?>(null) }
        var failed by remember(item.id) { mutableStateOf(false) }
        LaunchedEffect(item.id) {
            try {
                url = mutations.attachmentUrl(companyId, item.id).url
            } catch (cause: Exception) {
                failed = true
                onError(cause.userMessage(locale))
            }
        }
        Surface(
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surfaceVariant,
            modifier = Modifier.size(96.dp),
        ) {
            when {
                url != null -> AsyncImage(
                    model = url,
                    contentDescription = item.file_name ?: t("contactsTasks.photo"),
                    contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxSize()
                        .clickable {
                            scope.launch {
                                try {
                                    // #240: tapping through opens the file in
                                    // another app — that hands over the FILE,
                                    // not the 96dp picture of it above.
                                    val fresh = mutations
                                        .attachmentUrl(companyId, item.id, "original")
                                        .url
                                    context.startActivity(
                                        Intent(Intent.ACTION_VIEW, Uri.parse(fresh)),
                                    )
                                } catch (cause: Exception) {
                                    onError(cause.userMessage(locale))
                                }
                            }
                        },
                )

                failed -> LoadError(t("contactsTasks.couldntLoad"))

                else -> Box(Modifier.fillMaxSize())
            }
        }
    } else {
        // A tappable paper card: pressScale shares the click's interaction
        // source so the card gives under the finger.
        val pressInteraction = remember(item.id) { MutableInteractionSource() }
        Surface(
            onClick = {
                scope.launch {
                    try {
                        // #240: a file card is a download. Nothing here has a
                        // preview today — these are PDFs and documents — but
                        // saying it keeps that true if the rule ever widens.
                        val fresh = mutations
                            .attachmentUrl(companyId, item.id, "original")
                            .url
                        context.startActivity(
                            Intent(Intent.ACTION_VIEW, Uri.parse(fresh)),
                        )
                    } catch (cause: Exception) {
                        onError(cause.userMessage(locale))
                    }
                }
            },
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surface,
            interactionSource = pressInteraction,
            modifier = Modifier
                .width(180.dp)
                .pressScale(pressInteraction),
        ) {
            Row(
                Modifier.padding(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    Icons.Outlined.Description,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.width(8.dp))
                Column {
                    Text(
                        item.file_name ?: t("contactsTasks.file"),
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        formatBytes(item.size_bytes),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

internal fun formatBytes(bytes: Long?): String = when {
    bytes == null -> ""
    bytes >= 1024 * 1024 -> "%.1f MB".format(bytes / 1024.0 / 1024.0)
    bytes >= 1024 -> "${bytes / 1024} KB"
    else -> "$bytes B"
}

/**
 * A task-linked internal note (spec 23): dashed inset card, lock mark,
 * tracked-uppercase author + micro-timestamp, quiet body.
 */
@Composable
private fun NoteCard(
    author: String,
    body: String,
    createdAt: String,
    references: ReferenceSource?,
    modifier: Modifier = Modifier,
) {
    val borderColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.75f)
    Column(
        modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .drawBehind {
                drawRoundRect(
                    color = borderColor,
                    style = Stroke(
                        width = 1.5.dp.toPx(),
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 7f)),
                    ),
                    cornerRadius = CornerRadius(16.dp.toPx()),
                )
            }
            .padding(horizontal = 13.dp, vertical = 10.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            TaskAvatar(author, size = 18.dp, fontSize = 7.5.sp)
            Icon(
                Icons.Outlined.Lock,
                contentDescription = t("contactsTasks.internalNote"),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Small),
            )
            val byline = timedText { time -> "${author.uppercase()} · ${time(createdAt).uppercase()}" }
            Text(
                byline.visible,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 0.08.em,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.spokenAs(byline),
            )
        }
        if (body.isNotBlank()) {
            ReferenceText(
                text = body,
                source = references,
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 12.5.sp, lineHeight = 18.sp),
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(top = 3.dp),
            )
        }
    }
}

/** A comment on the task (#689): author and time, text, files, and edit/delete for who may. */
@Composable
private fun CommentCard(
    item: TaskFeedItem,
    author: String,
    canEdit: Boolean,
    canDelete: Boolean,
    mutations: TaskMutations,
    companyId: String,
    taskId: String,
    onChanged: () -> Unit,
    onError: (String?) -> Unit,
    references: ReferenceSource?,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    var menuOpen by remember(item.id) { mutableStateOf(false) }
    var editing by remember(item.id) { mutableStateOf(false) }
    var draft by remember(item.id, item.body) { mutableStateOf(item.body.orEmpty()) }
    var saving by remember(item.id) { mutableStateOf(false) }

    Column(
        modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 6.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            TaskAvatar(author, size = 22.dp, fontSize = 9.sp)
            Text(
                author,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false),
            )
            val commentedAt = timedText { time ->
                time(item.created_at) +
                    if (item.edited_at != null) " · ${t("contactsTasks.commentEdited")}" else ""
            }
            Text(
                commentedAt.visible,
                fontSize = 11.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.spokenAs(commentedAt),
            )
            Spacer(Modifier.weight(1f))
            if ((canEdit || canDelete) && !editing) {
                Box {
                    IconButton(onClick = { menuOpen = true }, modifier = Modifier.size(32.dp)) {
                        Icon(
                            Icons.Outlined.MoreHoriz,
                            contentDescription = t("contactsTasks.commentActions"),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        if (canEdit) {
                            DropdownMenuItem(
                                text = { Text(t("contactsTasks.commentEdit")) },
                                onClick = {
                                    menuOpen = false
                                    editing = true
                                },
                            )
                        }
                        if (canDelete) {
                            DropdownMenuItem(
                                text = { Text(t("contactsTasks.commentDelete")) },
                                onClick = {
                                    menuOpen = false
                                    scope.launch {
                                        try {
                                            mutations.deleteComment(companyId, taskId, item.id)
                                            onChanged()
                                        } catch (cause: Exception) {
                                            onError(cause.userMessage(locale))
                                        }
                                    }
                                },
                            )
                        }
                    }
                }
            }
        }
        if (editing) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(COMMENT_BODY_MAX) },
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                textStyle = LocalTextStyle.current.copy(fontSize = 13.sp),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(
                    enabled = !saving && draft.isNotBlank(),
                    onClick = {
                        saving = true
                        scope.launch {
                            try {
                                mutations.editComment(companyId, taskId, item.id, draft.trim())
                                editing = false
                                onChanged()
                            } catch (cause: Exception) {
                                onError(cause.userMessage(locale))
                            } finally {
                                saving = false
                            }
                        }
                    },
                ) { Text(t("contactsTasks.commentSave")) }
                TextButton(onClick = {
                    editing = false
                    draft = item.body.orEmpty()
                }) { Text(t("common.cancel")) }
            }
        } else {
            ReferenceText(
                text = item.body.orEmpty(),
                source = references,
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.sp, lineHeight = 18.sp),
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(top = 3.dp),
            )
        }
        if (item.attachments.isNotEmpty()) {
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.padding(top = 6.dp),
            ) {
                items(item.attachments.size, key = { item.attachments[it].id }) { index ->
                    val file = item.attachments[index]
                    AttachmentCell(
                        item = com.loonext.android.core.model.TaskAttachmentItem(
                            id = file.id,
                            source = "task_comment",
                            kind = if (file.content_type.orEmpty().startsWith("image/")) {
                                "image"
                            } else {
                                "file"
                            },
                            file_name = file.file_name,
                            content_type = file.content_type,
                            size_bytes = file.size_bytes,
                            created_at = file.created_at,
                        ),
                        mutations = mutations,
                        companyId = companyId,
                        onError = onError,
                    )
                }
            }
        }
    }
}

/**
 * The pinned note composer (TASKS-V2 D-D), restyled as the spec-23 pill:
 * attach affordance, quiet placeholder, 38dp ink send circle. Posts an
 * internal note with task_id, then uploads staged files against the note
 * (owner_type='note' — the only door for task files, D28). Partial upload
 * failure keeps an honest line pointing at the note in the thread.
 */
@Composable
private fun NoteComposer(
    graph: AppGraph,
    companyId: String,
    // Null posts a comment on the task instead of a note in its thread.
    conversationId: String?,
    taskId: String,
    references: ReferenceSource?,
    onPosted: () -> Unit,
) {
    val context = LocalContext.current
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    val submission = remember(graph, taskId) { graph.taskNoteUploads.forTask(taskId) }
    val progress by submission.progress.collectAsStateWithLifecycle()
    val posting = progress == TaskNoteProgress.Posting || progress is TaskNoteProgress.Uploading

    val savedText = submission.draft.text
    var bodyField by remember(taskId) {
        mutableStateOf(TextFieldValue(savedText, selection = TextRange(savedText.length)))
    }
    val body = bodyField.text
    var staged by remember(taskId) { mutableStateOf(listOf<TaskNoteFile>()) }
    var error by remember(taskId) { mutableStateOf<String?>(null) }

    LaunchedEffect(submission) { submission.draft.loadDraftOnce() }
    LaunchedEffect(savedText) {
        if (bodyField.text != savedText) bodyField = TextFieldValue(savedText, selection = TextRange(savedText.length))
    }
    LaunchedEffect(progress) {
        when (val result = progress) {
            is TaskNoteProgress.Posted -> {
                if (!submission.consumeResult(result)) return@LaunchedEffect
                staged = emptyList()
                error = when (result.failedFiles) {
                    0 -> null
                    1 -> AppStrings.translate(locale, "contactsTasks.noteUploadFailedOne")
                    else -> AppStrings.translate(
                        locale, "contactsTasks.noteUploadFailedMany", mapOf("count" to "${result.failedFiles}"),
                    )
                }
                onPosted()
            }
            is TaskNoteProgress.Failed -> {
                if (submission.consumeResult(result)) error = result.cause.userMessage(locale)
            }
            else -> Unit
        }
    }

    fun updateBody(value: TextFieldValue) {
        val field = value.copy(text = value.text.take(NOTE_BODY_MAX))
        bodyField = field
        submission.draft.onTextChange(field.text)
        error = null
    }

    var attachMenuOpen by remember { mutableStateOf(false) }
    val photoReadFailed = t("thread.photoReadFailed")
    val attachmentPicker = rememberAttachmentPicker(
        mimeTypes = arrayOf("*/*"),
        onCameraError = { error = photoReadFailed },
        onPick = stageFiles@{ uris ->
        if (uris.isEmpty()) return@stageFiles
        val room = NOTE_FILES_MAX - staged.size
        val next = uris.take(room).map { uri -> describeFile(context, uri) }
        val oversize = next.filter { it.size > NOTE_FILE_MAX_BYTES }
        error = when {
            uris.size > room -> AppStrings.translate(
                locale,
                "contactsTasks.noteFilesCap",
                mapOf("count" to "$NOTE_FILES_MAX"),
            )

            oversize.isNotEmpty() -> AppStrings.translate(
                locale,
                "contactsTasks.noteFileTooBig",
            )
            else -> null
        }
        staged = staged + next.filter { it.size <= NOTE_FILE_MAX_BYTES }
        },
    )

    Column(
        Modifier
            .fillMaxWidth()
            .padding(start = 14.dp, end = 14.dp, top = 6.dp, bottom = 10.dp),
    ) {
        if (staged.isNotEmpty()) {
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.padding(bottom = 4.dp),
            ) {
                items(staged.size, key = { staged[it].uri.toString() }) { index ->
                    val file = staged[index]
                    AssistChip(
                        enabled = !posting,
                        onClick = {
                            haptics.tap()
                            staged = staged - file
                        },
                        label = {
                            Text(file.name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        },
                        trailingIcon = {
                            Icon(
                                Icons.Outlined.Close,
                                contentDescription = t(
                                    "contactsTasks.removeNamed",
                                    "name" to file.name,
                                ),
                                modifier = Modifier.size(IconSize.Small),
                            )
                        },
                    )
                }
            }
        }
        if (error != null) {
            Text(
                error.orEmpty(),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(vertical = 2.dp),
            )
        }
        val upload = progress as? TaskNoteProgress.Uploading
        if (upload != null) {
            Text(
                t("contactsTasks.noteUploading", "file" to "${upload.current}", "total" to "${upload.total}"),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        // #690: `#` offers a task, a customer or a conversation. This composer
        // writes internal notes and task comments only; never a text to a customer.
        ReferencePickerFor(
            source = references.takeUnless { posting },
            value = bodyField,
            onValueChange = ::updateBody,
        )
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = MaterialTheme.colorScheme.surface,
            shadowElevation = 2.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                Modifier.padding(start = 4.dp, end = 7.dp, top = 7.dp, bottom = 7.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                Box {
                    IconButton(
                        enabled = !posting && staged.size < NOTE_FILES_MAX,
                        onClick = {
                            haptics.tap()
                            attachMenuOpen = true
                        },
                    ) {
                        Icon(
                            Icons.Outlined.AttachFile,
                            contentDescription = t("contactsTasks.attachFiles"),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                    AttachmentMenu(
                        picker = attachmentPicker,
                        enabled = !posting && staged.size < NOTE_FILES_MAX,
                        expanded = attachMenuOpen,
                        dismiss = { attachMenuOpen = false },
                    )
                }
                BasicTextField(
                    value = bodyField,
                    onValueChange = ::updateBody,
                    enabled = !posting,
                    textStyle = LocalTextStyle.current.copy(
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        color = MaterialTheme.colorScheme.onSurface,
                    ),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                    maxLines = 4,
                    decorationBox = { inner ->
                        Box {
                            if (body.isEmpty()) {
                                Text(
                                    t(
                                        if (conversationId == null) {
                                            "contactsTasks.commentPlaceholder"
                                        } else {
                                            "contactsTasks.noteComposerPlaceholder"
                                        },
                                    ),
                                    fontSize = 13.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                        .copy(alpha = 0.7f),
                                )
                            }
                            inner()
                        }
                    },
                    modifier = Modifier
                        .weight(1f)
                        .padding(horizontal = 4.dp, vertical = 10.dp),
                )
                val sendInteraction = remember { MutableInteractionSource() }
                IconButton(
                    enabled = !posting && (body.isNotBlank() || (conversationId != null && staged.isNotEmpty())),
                    onClick = {
                        if (submission.send(companyId, taskId, conversationId, staged)) {
                            haptics.confirm()
                            error = null
                        }
                    },
                    colors = IconButtonDefaults.filledIconButtonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                    ),
                    interactionSource = sendInteraction,
                    modifier = Modifier
                        .size(38.dp)
                        .pressScale(sendInteraction),
                ) {
                    Icon(
                        Icons.Outlined.ArrowUpward,
                        contentDescription = t(
                            if (conversationId == null) {
                                "contactsTasks.postComment"
                            } else {
                                "contactsTasks.postNote"
                            },
                        ),
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
            }
        }
    }
}

/** Resolve a picked document's display name, size, and MIME type. */
private fun describeFile(context: android.content.Context, uri: Uri): TaskNoteFile {
    val resolver = context.contentResolver
    val mime = resolver.getType(uri) ?: "application/octet-stream"
    var name = "file"
    var size = -1L
    runCatching {
        resolver.query(uri, null, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIndex >= 0) name = cursor.getString(nameIndex) ?: name
                if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) {
                    size = cursor.getLong(sizeIndex)
                }
            }
        }
    }
    return TaskNoteFile(uri = uri, name = name, size = size, mime = mime)
}

/**
 * #237 — who confirmed, said plainly.
 *
 * The two are NOT the same fact. A customer confirming is a promise from the
 * person who has to be there; a crew member marking it is a note to ourselves.
 * A dispatcher deciding whether to send a van reads them differently, so the
 * line does too. Same wording as the web panel and the iOS screen.
 */
internal fun confirmedLine(by: String?, locale: String? = null): String =
    AppStrings.translate(
        locale,
        if (by == "customer") {
            "contactsTasks.confirmedByCustomer"
        } else {
            "contactsTasks.confirmedByCrew"
        },
    )
