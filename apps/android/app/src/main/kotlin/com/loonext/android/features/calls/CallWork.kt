package com.loonext.android.features.calls

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AddTask
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.Task
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.core.time.workspaceZone
import com.loonext.android.features.tasks.NewTaskSheet
import com.loonext.android.features.tasks.TaskGroup
import com.loonext.android.features.tasks.VisitOffer
import com.loonext.android.features.tasks.assigneeIdList
import com.loonext.android.features.tasks.groupTasks
import com.loonext.android.features.tasks.newTaskFromThisCall
import com.loonext.android.features.tasks.offerLine
import com.loonext.android.features.tasks.shortened
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.features.thread.LeadFacts
import com.loonext.android.features.thread.LeadOffer
import com.loonext.android.features.thread.LeadTask
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.conversationLead
import com.loonext.android.features.thread.joinNames
import com.loonext.android.features.thread.memberNames
import com.loonext.android.features.thread.taskLine
import com.loonext.android.telephony.CallSnapshot
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.isLargeText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay

/** What is read for it, all before any of it is shown. */
private class CallFacts(val me: Me, val names: Map<String, String>, val tasks: List<Task>, val offers: List<VisitOffer>)

/**
 * The work that is open for whoever is on the line, as the line under their name in the
 * conversation would say it, and a way to note what they ask for now (D366). Nothing until
 * it is known. Mirrors apps/web/src/components/calls/call-work.tsx.
 */
@Composable
internal fun CallWork(
    graph: AppGraph,
    companyId: String,
    call: CallSnapshot,
    conversationId: String,
    onOpenTask: (taskId: String) -> Unit,
    onOpenAll: (conversationId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    /** Goes up when they made one, which then stands here. */
    var made by remember(conversationId) { mutableIntStateOf(0) }
    var isMaking by remember(conversationId) { mutableStateOf(false) }
    val teammate = t("thread.teammate")
    val facts by produceState<CallFacts?>(null, conversationId, made) {
        while (true) {
            val read = readFacts(graph, companyId, conversationId, teammate)
            if (read != null) value = read
            if (value != null) return@produceState
            // A call outlasts a weak signal, so it is read again rather than asked about.
            delay(READ_AGAIN_MS)
        }
    }
    val known = facts ?: return
    val canWrite = MemberRole.has(known.me.memberships.firstOrNull { it.company_id == companyId }?.role, Capability.CONVERSATIONS_NOTE)

    // A call answered from the lock screen has no app around it that knows the clock.
    CompositionLocalProvider(LocalWorkspaceZone provides workspaceZone(known.me.company?.timezone)) {
        val line = workLine(known)
        if (line != null || canWrite) {
            PaperCard(modifier.fillMaxWidth()) {
                line?.let { (row, others) ->
                    WorkRow(row) { if (others > 0) onOpenAll(conversationId) else onOpenTask(row.taskId) }
                    if (canWrite) RowDivider(Modifier.padding(horizontal = 16.dp))
                }
                if (canWrite) NewTaskRow { isMaking = true }
            }
        }
        if (isMaking) {
            NewTaskSheet(
                graph = graph,
                companyId = companyId,
                start = remember(call.id) { newTaskFromThisCall(call.peerName, conversationId, call.sessionId.orEmpty()) },
                onDismiss = { isMaking = false },
                onCreated = { made++ },
            )
        }
    }
}

private suspend fun readFacts(graph: AppGraph, companyId: String, conversationId: String, teammate: String): CallFacts? = try {
    coroutineScope {
        val repo = MessagingRepository(graph.api)
        val me = async { graph.meRepo.me(companyId) }
        val names = async { memberNames(repo.members(companyId).data, teammate) }
        val offers = async { repo.visitOffers(companyId).ofConversation(conversationId) }
        CallFacts(me.await(), names.await(), repo.conversationTasks(companyId, conversationId).data, offers.await())
    }
} catch (cancelled: CancellationException) {
    throw cancelled
} catch (_: Exception) {
    null
}

private class WorkWords(val taskId: String, val words: String, val detail: String, val isLate: Boolean, val isVisit: Boolean)

/** What to say, and how many more there are. Null when nothing is open. */
@Composable
private fun workLine(facts: CallFacts): Pair<WorkWords, Int>? {
    val now = workspaceNow()
    val locale = LocalAppLocale.current
    val you = t("thread.you")
    val teammate = t("thread.teammate")
    val groups = groupTasks(facts.tasks.filterNot { it.done }, now)
    val open = groups.flatMap { group -> group.rows.map { it to group.group } }
    val lead = conversationLead(
        LeadFacts(
            now = now.toInstant().toString(),
            seenUntil = null,
            payments = emptyList(),
            quotes = emptyList(),
            tasks = open.map { (row, group) -> LeadTask(row.task.id, group == TaskGroup.Today, null, group == TaskGroup.Overdue) },
            offers = facts.offers.map { LeadOffer(it.task_id, picked = it.picked != null) },
            note = null,
        ),
    ) ?: return null
    val (row, group) = open.firstOrNull { it.first.task.id == lead.id } ?: return null
    val task = row.task
    // Somebody who works alone knows that it's theirs.
    val crew = task.assigneeIdList
        .takeUnless { ids -> facts.names.size <= 1 && ids.all { it == facts.me.user_id } }.orEmpty()
        .map { id -> if (id == facts.me.user_id) you else facts.names[id] ?: teammate }
    val isLate = group == TaskGroup.Overdue
    val offer = facts.offers.firstOrNull { it.task_id == task.id }
    val isVisit = offer == null && row.time?.booked == true
    val others = open.size - 1
    // A long name gives way, so that how many more there are is never cut off.
    val name = shortened(task.title)
    val title = if (others > 0) t("thread.leadAndMore", "what" to name, "count" to "$others") else name
    val words = when {
        offer != null -> offerLine(offer, now, locale)
        row.time != null -> taskLine(row.time, isLate, crew, now, locale)
        else -> null
    }
    val said = if (words != null) {
        WorkWords(task.id, words, title, isLate, isVisit)
    } else {
        WorkWords(task.id, title, joinNames(crew, locale).orEmpty().replaceFirstChar { it.titlecase() }, isLate, isVisit)
    }
    return said to others
}

@Composable
private fun WorkRow(row: WorkWords, onOpen: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onOpen)
            .padding(start = 16.dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        // Somebody is going there: "Booked" and "Due" are told apart before they are read.
        if (row.isVisit) {
            Icon(
                Icons.Outlined.Event,
                contentDescription = null,
                tint = if (row.isLate) warningInk() else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
        Column(Modifier.weight(1f)) {
            Text(
                row.words,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                color = if (row.isLate) warningInk() else Color.Unspecified,
                maxLines = if (isLargeText()) 5 else 3,
                overflow = TextOverflow.Ellipsis,
            )
            if (row.detail.isNotEmpty()) {
                Text(
                    row.detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Icon(
            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
}

@Composable
private fun NewTaskRow(onPress: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onPress)
            .heightIn(min = 48.dp)
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(
            Icons.Outlined.AddTask,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
        Text(t("thread.newTask"), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    }
}

private const val READ_AGAIN_MS = 4_000L
