package com.loonext.android.features.foryou

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.dashboard.DashboardLayouts
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Call
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.ForYouFollowUp
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.LeadSourceReport
import com.loonext.android.core.model.PipelineReportResponse
import com.loonext.android.core.model.ResponseTimeReport
import com.loonext.android.core.model.SatisfactionReport
import com.loonext.android.core.model.SpamReviewItem
import com.loonext.android.core.time.workspaceNow
import com.loonext.android.features.payments.MoneyOwed
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.quotes.Quote
import com.loonext.android.features.quotes.QuoteChaser
import com.loonext.android.features.tasks.ASSIGNEE_ME
import com.loonext.android.features.tasks.ASSIGNEE_NONE
import com.loonext.android.features.tasks.VisitOffer
import com.loonext.android.features.thread.PaymentPrefill
import com.loonext.android.ui.common.AttentionDot
import com.loonext.android.ui.common.DropdownMenu
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.ScreenTitle
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import java.time.ZonedDateTime

/** What the page shows. Whatever hasn't loaded, or never will, is null or empty and draws nothing. */
internal data class ForYouContent(
    val forYou: ForYou,
    /** Times customers were texted for a visit. */
    val offers: List<VisitOffer> = emptyList(),
    val spamReview: List<SpamReviewItem> = emptyList(),
    val moneyOwed: MoneyOwed? = null,
    val quotes: List<Quote> = emptyList(),
    val recentCalls: List<Call> = emptyList(),
    val blockedPhones: Set<String> = emptySet(),
    val responseTime: ResponseTimeReport? = null,
    val satisfaction: SatisfactionReport? = null,
    val pipeline: PipelineReportResponse? = null,
    val leadSources: LeadSourceReport? = null,
    /** The days the first two reports cover, and whether this member picked them. */
    val reportDays: Int = 30,
    val pickedReportDays: Boolean = false,
)

/** Where its rows go and what they do. No defaults: a way in nobody wired is a dead tap (#503). */
internal class ForYouActions(
    val openConversation: (String) -> Unit,
    /** Asks for the money of finished work. Null for somebody who can't text. */
    val askForPayment: ((conversationId: String, about: PaymentPrefill) -> Unit)?,
    val openTask: (String) -> Unit,
    /** The Tasks tab, showing one of [ASSIGNEE_ME] or [ASSIGNEE_NONE]. */
    val openTasks: (assignee: String) -> Unit,
    val openCalls: (() -> Unit)?,
    /** The inbox, showing customers nobody has answered. */
    val openUnanswered: () -> Unit,
    val openLeadSources: () -> Unit,
    /** Null for somebody who can only look. */
    val completeTask: ((ForYouTask) -> Unit)?,
    val finishReminder: (ForYouFollowUp) -> Unit,
    val answerSpamReview: (conversationId: String, notSpam: Boolean) -> Unit,
    val pickReportDays: (Int) -> Unit,
    val payments: PaymentChanger?,
    val quotes: QuoteChaser?,
)

/** One of the company's numbers, or every one of them for null. */
internal data class LineOption(val id: String?, val label: String)

private val GAP = 14.dp

/** The title with what the page can do beside it. Stays put while everything under it loads or fails. */
@Composable
internal fun ForYouHeader(
    unread: Boolean,
    onOpenNotifications: () -> Unit,
    /** Empty with a single number. */
    lines: List<LineOption>,
    line: LineOption?,
    onLine: (String?) -> Unit,
    /** Null until there is a page to arrange. */
    onArrange: (() -> Unit)?,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        ScreenTitle(t("inbox.forYouTitle"), Modifier.weight(1f))
        Box {
            val bell = t("inbox.forYouNotificationsAria")
            PaperIconButton(
                Icons.Outlined.Notifications,
                contentDescription = if (unread) "$bell, ${t("contactsTasks.notifStateUnread")}" else bell,
                onClick = onOpenNotifications,
            )
            if (unread) AttentionDot(Modifier.align(Alignment.TopEnd).padding(top = 9.dp, end = 9.dp))
        }
        if (lines.isEmpty()) {
            if (onArrange != null) PaperIconButton(Icons.Outlined.Tune, t("inbox.forYouEditLayout"), onClick = onArrange)
        } else {
            Box {
                var isOpen by remember { mutableStateOf(false) }
                PaperIconButton(Icons.Outlined.Tune, t("inbox.forYouPageOptions"), onClick = { isOpen = true })
                DropdownMenu(expanded = isOpen, onDismissRequest = { isOpen = false }) {
                    for (option in lines) {
                        val isOn = option.id == line?.id
                        DropdownMenuItem(
                            text = { Text(option.label) },
                            trailingIcon = if (isOn) {
                                { Icon(Icons.Outlined.Check, contentDescription = null, modifier = Modifier.size(IconSize.Default)) }
                            } else {
                                null
                            },
                            onClick = {
                                isOpen = false
                                onLine(option.id)
                            },
                            modifier = Modifier.semantics { selected = isOn },
                        )
                    }
                    if (onArrange != null) {
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        DropdownMenuItem(
                            text = { Text(t("inbox.forYouEditLayout")) },
                            onClick = {
                                isOpen = false
                                onArrange()
                            },
                        )
                    }
                }
            }
        }
    }
    // The page is showing one number's work, and this takes that off again.
    if (line != null) {
        val everyNumber = t("inbox.forYouShowAllNumbers", "number" to line.label)
        SecondaryButton(
            onClick = { onLine(null) },
            compact = true,
            modifier = Modifier.semantics { contentDescription = everyNumber },
        ) {
            Text(line.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Icon(Icons.Outlined.Close, contentDescription = null, modifier = Modifier.padding(start = 6.dp).size(IconSize.Small))
        }
    }
}

/**
 * The page everybody lands on (D262): one list of what needs this member today,
 * then a line for each thing worth a look, which opens where it stands. Mirrors
 * apps/web/src/components/for-you/for-you-view.tsx.
 */
@Composable
internal fun ForYouPage(
    content: ForYouContent,
    actions: ForYouActions,
    arrangement: PageArrangement,
    /** Showing one phone number's work. */
    oneLine: Boolean,
    header: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    /** Above everything while it lasts: an invitation, or the wait for the number. */
    banner: @Composable () -> Unit = {},
    /** Visits whose event a calendar changed, for somebody to decide on. */
    scheduleDecisions: (@Composable () -> Unit)? = null,
    onRetryDecisions: (() -> Unit)? = null,
    referral: @Composable () -> Unit = {},
) {
    val now = workspaceNow()
    // What can't be arranged comes first, whatever this member did with the rest.
    val notArranged = buildList<Panel> {
        scheduleDecisions?.let { add(Panel("schedule_decisions", isLine = true, it)) }
        if (content.spamReview.isNotEmpty()) {
            val review = @Composable { SpamReviewPanel(content.spamReview, actions.openConversation, actions.answerSpamReview) }
            add(Panel("spam_review", isLine = true, review))
        }
    }
    val panels = notArranged + arrangement.shown.mapNotNull { entry ->
        panel(entry.id, content, actions, now)?.let { Panel(entry.id, isLine = entry.size == DashboardLayouts.LINE, it) }
    }

    // How wide this gets on a tablet is the shell's business (#180).
    LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 8.dp, bottom = 24.dp)) {
        item(key = "header") { header() }
        item(key = "banner") { banner() }
        if (onRetryDecisions != null) {
            item(key = "decisions-failed") {
                LoadError(t("calendarFeed.attentionLoadFailed"), onRetry = onRetryDecisions, variant = LoadErrorVariant.Inline)
            }
        }
        item(key = "needs") {
            NeedsYouList(
                needs = content.forYou.needsYou(now),
                offers = content.offers,
                notSent = content.forYou.waitingNotSent,
                emptyTitle = t(if (oneLine) "inbox.forYouLineEmpty" else "inbox.forYouAllCaughtUp"),
                onOpenConversation = actions.openConversation,
                onOpenTask = actions.openTask,
                onTaskDone = actions.completeTask,
                onReminderDone = actions.finishReminder,
                onOpenInbox = actions.openUnanswered,
                modifier = Modifier.padding(top = GAP),
            )
        }
        items(panels.asCards(), key = { it.first().id }) { card ->
            if (card.first().isLine) {
                PanelLines(card, Modifier.padding(top = GAP))
            } else {
                Box(Modifier.padding(top = GAP)) { card.first().draw() }
            }
        }
        // #288: after the work, so the ask lands as earned.
        item(key = "referral") { referral() }
    }
}

/** One thing the page shows after the list of needs. */
internal class Panel(val id: String, val isLine: Boolean, val draw: @Composable () -> Unit)

/** The page's own order: lines that follow one another share a card, and one kept open stands alone. */
private fun List<Panel>.asCards(): List<List<Panel>> {
    val cards = mutableListOf<MutableList<Panel>>()
    for (panel in this) {
        val last = cards.lastOrNull()
        if (panel.isLine && last?.first()?.isLine == true) last += panel else cards += mutableListOf(panel)
    }
    return cards
}

/** One panel, or null when it has nothing to say. */
private fun panel(
    id: String,
    content: ForYouContent,
    actions: ForYouActions,
    now: ZonedDateTime,
): (@Composable () -> Unit)? {
    val (forYou) = content
    val totals = forYou.totals
    when (id) {
        "unassigned" -> {
            val tasks = forYou.triage?.tasks.orEmpty()
            val total = totals?.triage_tasks ?: tasks.size
            if (total == 0) return null
            return { UnassignedTasksPanel(tasks, total, actions.openTask) { actions.openTasks(ASSIGNEE_NONE) } }
        }

        "tasks" -> {
            val later = forYou.my_tasks.filterNot { it.isForToday(now) }
            val total = later.size + ((totals?.my_tasks ?: 0) - forYou.my_tasks.size).coerceAtLeast(0)
            if (total == 0) return null
            return { OtherTasksPanel(later, total, actions.openTask, actions.completeTask) { actions.openTasks(ASSIGNEE_ME) } }
        }

        "money_owed" -> {
            val owed = content.moneyOwed?.takeIf { it.data.isNotEmpty() || it.to_bill.isNotEmpty() } ?: return null
            return { MoneyOwedPanel(owed, actions.payments, actions.openConversation, actions.askForPayment) }
        }

        "outstanding_quotes" -> {
            if (content.quotes.isEmpty()) return null
            return { OutstandingQuotesPanel(content.quotes, actions.quotes, actions.openConversation) }
        }

        "recent_calls" -> {
            val calls = content.callsToShow()
            if (calls.isEmpty() && (content.recentCalls.isEmpty() || actions.openCalls == null)) return null
            return { RecentCallsPanel(calls, content.blockedPhones, actions.openConversation, actions.openCalls) }
        }

        // Once somebody picks a range these two stay, or an empty week would take the choice away with it.
        "response_time" -> {
            if (!content.pickedReportDays && content.responseTime?.hasLeads != true) return null
            return { ResponseTimeCard(content.responseTime, content.reportDays, actions.pickReportDays, actions.openConversation, actions.openUnanswered) }
        }

        "satisfaction" -> {
            if (!content.pickedReportDays && (content.satisfaction?.answered ?: 0) == 0) return null
            return { SatisfactionCard(content.satisfaction, content.reportDays, actions.pickReportDays, actions.openTask) }
        }

        "pipeline" -> {
            val report = content.pipeline?.takeIf { it.current.quoted > 0 } ?: return null
            return { PipelineCard(report, actions.openConversation) }
        }

        "lead_sources" -> {
            val report = content.leadSources?.takeIf { it.hasCustomers } ?: return null
            return { LeadSourcesCard(report, actions.openLeadSources) }
        }

        else -> return null
    }
}

/** The first fetch only: every visit after it is already loaded (#176). */
@Composable
internal fun ForYouLoading() {
    PaperCard(Modifier.fillMaxWidth().padding(top = GAP)) { SkeletonList(rows = 5) }
}
