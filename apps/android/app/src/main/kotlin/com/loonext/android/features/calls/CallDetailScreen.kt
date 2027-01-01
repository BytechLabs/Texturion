package com.loonext.android.features.calls

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Call
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.activity.ActivityRecordType
import com.loonext.android.features.activity.ActivityTimeline
import com.loonext.android.features.tasks.CallTaskButton
import com.loonext.android.features.tasks.LinkedSourceTask
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.features.tasks.TaskNotice
import com.loonext.android.ui.common.BlockedBadge
import com.loonext.android.ui.common.OptedOutBadge
import com.loonext.android.ui.common.CallActionId
import com.loonext.android.ui.common.CenteredLoading
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.RecordHeader
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.ScreenTitle
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SectionHeader
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.VoicemailTranscript
import com.loonext.android.ui.common.copyPhoneNumberOnHold
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.visible
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * #734: a call's own page, where a call row's Details action lands. Reads top
 * to bottom, like the web's call page: who called and what happened, including
 * why no phone rang (#721) or how it ended (#725), then the words.
 *
 * *Applying: Prioritize Intent. The words come first, because someone here is
 * usually here to read them.*
 */
@Composable
fun CallDetailScreen(
    graph: AppGraph,
    companyId: String,
    me: Me,
    sessionId: String,
    modifier: Modifier = Modifier,
    onOpenConversation: (String) -> Unit = {},
    onComposeTo: (phone: String) -> Unit = {},
    onOpenContact: (String) -> Unit = {},
    onOpenTask: (String) -> Unit = {},
    onDeleted: () -> Unit = {},
) {
    val repo = remember(graph) { CallsRepository(graph.api) }
    var refreshKey by remember { mutableStateOf(0) }
    val state = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.call(companyId, sessionId),
        refreshKey = refreshKey,
    ) { repo.call(companyId, sessionId) }

    val locale = LocalAppLocale.current
    fun delete(call: Call, voicemail: Boolean, includeTasks: Boolean) {
        // Outlives this screen, which a deleted call closes.
        graph.appScope.launch {
            try {
                if (voicemail) {
                    repo.deletion.deleteVoicemail(companyId, call.id)
                    refreshKey++
                } else {
                    repo.deletion.deleteCall(companyId, call.id, includeTasks)
                    editCallLogs(graph.storeCache, companyId) { logs -> withoutCall(logs, call.id) }
                    withContext(Dispatchers.Main) { onDeleted() }
                }
                val said = if (voicemail) "contactsTasks.voicemailDeleted" else "contactsTasks.callDeleted"
                graph.taskNotices.tryEmit(
                    TaskNotice(AppStrings.translate(locale, said), inTrash = true) {
                        try {
                            if (voicemail) {
                                repo.deletion.restoreVoicemail(companyId, call.id)
                                refreshKey++
                            } else {
                                repo.deletion.restoreCall(companyId, call.id)
                                editCallLogs(graph.storeCache, companyId) { logs -> reinsertCall(logs, call) }
                            }
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (_: Exception) {
                            graph.taskNotices.tryEmit(TaskNotice(AppStrings.translate(locale, "contactsTasks.deleteRestoreFailed")))
                        }
                    },
                )
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                graph.taskNotices.tryEmit(TaskNotice(cause.userMessage(locale)))
            }
        }
    }
    val actions = rememberCallRecordActions(
        graph, companyId, me,
        CallRecordRoutes(
            openConversation = onOpenConversation,
            composeTo = onComposeTo,
            openContact = onOpenContact,
            openCall = null,
            delete = ::delete,
            say = { graph.taskNotices.tryEmit(TaskNotice(it)) },
            onContactAdded = { refreshKey++ },
        ),
    )
    CallRecordDialogs(graph, companyId, actions)

    when (val current = state) {
        is LoadState.Loading -> CenteredLoading()
        is LoadState.Failed -> LoadError(current.message, onRetry = { refreshKey++ })
        is LoadState.Ready -> CallDetailBody(
            graph = graph,
            call = current.value,
            repo = repo,
            companyId = companyId,
            actions = actions,
            canWrite = MemberRole.has(me.memberships.firstOrNull { it.company_id == companyId }?.role, Capability.CONVERSATIONS_NOTE),
            modifier = modifier,
            onOpenConversation = onOpenConversation,
            onOpenContact = onOpenContact,
            onOpenTask = onOpenTask,
        )
    }
}

/** Calling back is what this page leads to, then a text. The name opens the contact, and the rest is the menu. */
private val ON_PAGE = listOf(CallActionId.CALL_BACK, CallActionId.TEXT)

@Composable
private fun CallDetailBody(
    graph: AppGraph,
    call: Call,
    repo: CallsRepository,
    companyId: String,
    actions: CallRecordActions,
    canWrite: Boolean,
    modifier: Modifier,
    onOpenConversation: (String) -> Unit,
    onOpenContact: (String) -> Unit,
    onOpenTask: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val who = callerDisplayName(call, locale)
    val offered = actions.of(call).visible()
    val transcript = callTranscriptState(call)
    var linked by remember(call.id) { mutableStateOf(emptyList<LinkedSourceTask>()) }
    LaunchedEffect(call.id, companyId) {
        call.conversation_id?.let { conversation ->
            linked = runCatching { TaskMutations(graph.api).sourceTasks(companyId, conversation, callId = call.id) }
                .getOrDefault(emptyList())
        }
    }

    LazyColumn(
        modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            RecordHeader(
                title = {
                    CallerTitle(
                        who = who,
                        number = call.caller_e164?.takeIf { formatPhone(it) == who },
                        blocked = actions.isBlocked(call),
                        optedOut = call.opted_out,
                        onOpenContact = call.contact_id?.let { id -> { onOpenContact(id) } },
                    )
                },
                meta = {
                    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
                    val missed = isActionableMiss(call) && !actions.isBlocked(call)
                    Text(
                        callOutcomeLabel(call, locale),
                        fontSize = 14.sp,
                        fontWeight = if (missed) FontWeight.SemiBold else null,
                        color = if (missed) missedInk() else quiet,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        itemVerticalAlignment = Alignment.CenterVertically,
                    ) {
                        Timestamp(
                            call.started_at,
                            style = TimestampFormat.Style.LONG,
                            fontSize = 14.sp,
                            color = quiet,
                        )
                        call.caller_e164?.takeIf { it.isNotBlank() && formatPhone(it) != who }?.let { number ->
                            CopyablePhoneNumber(
                                number,
                                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp),
                                color = quiet,
                            )
                        }
                    }
                    // A spoofed number is the one thing nobody can judge from the digits.
                    call.stir_attestation?.takeIf { it.isNotBlank() && it != "A" }?.let { attestation ->
                        Text(
                            t("shell.callerVerified") + ": " +
                                t("shell.callerVerifiedPartly", "attestation" to attestation),
                            fontSize = 14.sp,
                            color = quiet,
                        )
                    }
                },
                trailing = {
                    val inMenu = offered.filterNot { it.id in ON_PAGE || it.id == CallActionId.CONTACT }
                    if (inMenu.isNotEmpty()) {
                        var menuOpen by remember(call.id) { mutableStateOf(false) }
                        Box {
                            PaperIconButton(
                                icon = Icons.Outlined.MoreHoriz,
                                contentDescription = t("recordMenu.moreActionsFor", "name" to who),
                                onClick = { menuOpen = true },
                            )
                            RecordMenu(
                                expanded = menuOpen,
                                onDismiss = { menuOpen = false },
                                actions = inMenu,
                                onSelect = { id, _ -> actions.perform(id, call) },
                            )
                        }
                    }
                },
                actions = {
                    offered.filter { it.id in ON_PAGE }.forEach { action ->
                        val press = { actions.perform(action.id, call) }
                        if (action.id == CallActionId.CALL_BACK && !actions.isBlocked(call)) {
                            Button(onClick = press) { Text(t(action.labelKey)) }
                        } else {
                            SecondaryButton(onClick = press) { Text(t(action.labelKey)) }
                        }
                    }
                },
            )
        }
        // The words first: see the note on the screen.
        if (transcript != null) item {
            PaperCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    VoicemailIntakeSummary(call.voicemail_intake)
                    if (transcript.muted) {
                        Text(
                            t(checkNotNull(transcript.key)),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        VoicemailTranscript(checkNotNull(transcript.text))
                    }
                    if (call.has_voicemail == true) {
                        VoicemailPlayerRow(
                            repo = repo,
                            companyId = companyId,
                            sessionId = call.call_session_id,
                            seconds = call.voicemail_seconds ?: 0,
                            transcriptShown = true,
                        )
                    }
                    if (call.voicemail_task != null && call.conversation_id != null && canWrite) {
                        CallTaskButton(
                            graph = graph,
                            companyId = companyId,
                            conversationId = call.conversation_id,
                            callerName = who,
                            voicemailDraft = call.voicemail_task,
                            withWords = true,
                        )
                    }
                }
            }
        }
        if (linked.isNotEmpty()) item(key = "linked-tasks") {
            Column {
                SectionHeader(t("thread.tasksFromSource"))
                PaperCard(Modifier.fillMaxWidth()) {
                    linked.forEachIndexed { index, task ->
                        if (index > 0) RowDivider()
                        LinkedTaskRow(task) { onOpenTask(task.id) }
                    }
                }
            }
        }
        // #714: the same activity timeline a customer, a job and a thread show,
        // which for a call is its steps from ringing to hang-up (#725).
        item {
            ActivityTimeline(
                graph = graph,
                companyId = companyId,
                recordType = ActivityRecordType.CALL,
                recordId = call.id,
                onOpenConversation = { id, _ -> onOpenConversation(id) },
                onOpenContact = onOpenContact,
            )
        }
    }
}

/** Who it was. A saved customer's name opens their page. */
@Composable
private fun CallerTitle(who: String, number: String?, blocked: Boolean, optedOut: Boolean, onOpenContact: (() -> Unit)?) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        Row(
            if (onOpenContact == null) Modifier else Modifier.clickable(role = Role.Button, onClick = onOpenContact),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ScreenTitle(who, Modifier.weight(1f, fill = false).copyPhoneNumberOnHold(number, onOpenContact))
            if (onOpenContact != null) {
                Icon(
                    Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (blocked) BlockedBadge()
        if (optedOut) OptedOutBadge()
    }
}

@Composable
private fun LinkedTaskRow(task: LinkedSourceTask, onOpen: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onOpen)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(task.title, fontSize = 14.sp, modifier = Modifier.weight(1f))
        if (task.done) {
            Text(
                t("contactsTasks.tabDone"),
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Icon(
            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
