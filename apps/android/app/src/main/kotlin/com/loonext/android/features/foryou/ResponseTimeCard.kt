package com.loonext.android.features.foryou

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.format.ResponseTimeFormat
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ResponseTimeReport
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.SegmentedSize
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.plainText

/**
 * #239 — the response-time panel, Paper & Olive.
 *
 * WHAT IT HAS TO ACHIEVE, before layout. The number is not the point; the ARC is.
 * "You answer in 4 minutes — down from 3 hours when you started" is the sentence
 * a contractor repeats to another contractor, and the reason they do not churn. A
 * panel leading with a bare median leads with the least persuasive thing it knows.
 *
 * Applying: Meaningful Highlights & Context — never just show the stat; package
 * it into a highlight the owner feels. Loss Aversion — the unanswered leads are
 * named as new customers nobody answered, with a way into the inbox, because a metric
 * that only congratulates is one nobody acts on.
 *
 * PARITY. Word-for-word identical copy to web's `response-time-card.tsx` and
 * iOS's `ResponseTimeCard.swift`; `ResponseTimeCopyTest` asserts the sentences so
 * a crew comparing the phone and the laptop cannot read two different numbers for
 * the same fortnight.
 */

/**
 * The arc sentence, or null when there is no arc worth drawing.
 *
 * #228: the SENTENCES moved to `InboxStrings`; the DIRECTION did not, and that
 * split is the point. Which way the arc points is still decided here by the
 * shared helper, so a client cannot quietly stop reporting the bad direction by
 * rewording a string.
 *
 * The locale is a required parameter rather than a defaulted one, for the reason
 * the navigation callbacks on this card are: a default turns "nobody passed it"
 * into an English sentence on a French phone instead of a compile error.
 */
fun responseArcSentence(report: ResponseTimeReport, locale: String): String? {
    val direction = ResponseTimeFormat.arcDirection(report.improved_by_seconds)
        ?: return null
    val then = report.baseline?.median_seconds ?: return null
    val label = ResponseTimeFormat.format(then, locale)
    return AppStrings.translate(
        locale,
        if (direction == "faster") "inbox.responseArcDown" else "inbox.responseArcUp",
        mapOf("previous" to label),
    )
}

/** The arc, or that nothing much changed. Null while there is nothing to compare to (D284). */
fun responseComparison(report: ResponseTimeReport, locale: String): String? {
    val isCompared = report.baseline?.median_seconds != null && report.median_seconds != null
    return responseArcSentence(report, locale)
        ?: if (isCompared) AppStrings.translate(locale, "inbox.responseNoArcSame") else null
}

@Composable
fun ResponseTimeCard(
    report: ResponseTimeReport?,
    days: Int,
    onWindow: (Int) -> Unit,
    /** One of the people it names. */
    onOpenConversation: (String) -> Unit,
    /** #508: the inbox, for those past the hundred it names. No default: a way in nobody wired is a dead row. */
    onOpenUnanswered: () -> Unit,
) {
    val locale = LocalAppLocale.current
    PanelSection(
        t("inbox.responseTimeTitle"),
        glance = report?.median_seconds?.let { plainText(ResponseTimeFormat.format(it, locale)) },
        action = { ReportWindow(days, onWindow) },
    ) {
        when {
            report == null ->
                Text(
                    t("inbox.responseLoading"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(16.dp),
                )

            !report.hasLeads -> NoLeadHeadline(report)

            else -> {
                ResponseTimeBody(report)
                UnansweredRows(report, onOpenConversation, onOpenUnanswered)
            }
        }
    }
}

/** Nobody new wrote: nothing to say, so no panel. */
internal val ResponseTimeReport.hasLeads: Boolean
    get() = leads > 0

/** Segmented, not a menu: three choices are faster to hit, and the current one stays readable. */
@Composable
internal fun ReportWindow(days: Int, onWindow: (Int) -> Unit) {
    SegmentedControl(
        segments = listOf(7, 30, 90).map { option ->
            Segment(option, t("inbox.analyticsWindowDays", "days" to option.toString()))
        },
        selected = days,
        onSelect = onWindow,
        size = SegmentedSize.Sm,
        minSegmentWidth = 48.dp,
    )
}

@Composable
private fun NoLeadHeadline(report: ResponseTimeReport) = Text(
    t("inbox.responseNoLeads", "days" to report.window.days.toString()),
    style = MaterialTheme.typography.bodySmall,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    modifier = Modifier.padding(16.dp),
)

@Composable
private fun ResponseTimeBody(report: ResponseTimeReport) {
    val locale = LocalAppLocale.current

    Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 13.dp, bottom = 10.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                ResponseTimeFormat.format(report.median_seconds, locale),
                style = MaterialTheme.typography.headlineSmall.copy(
                    fontWeight = FontWeight.SemiBold,
                ),
                modifier = Modifier.padding(end = 6.dp),
            )
            Text(
                t("inbox.responseToAnswer"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(bottom = 2.dp),
            )
        }

        responseComparison(report, locale)?.let { said ->
            // A workspace that got slower is TOLD: a metric that only reports improvement is one nobody believes.
            val direction = ResponseTimeFormat.arcDirection(report.improved_by_seconds)
            val color = when (direction) {
                "faster" -> MaterialTheme.colorScheme.secondary
                null -> MaterialTheme.colorScheme.onSurfaceVariant
                else -> MaterialTheme.colorScheme.error
            }
            Text(
                said,
                style = MaterialTheme.typography.bodySmall,
                fontWeight = if (direction == null) null else FontWeight.Medium,
                color = color,
                modifier = Modifier.padding(top = 3.dp),
            )
        }
    }
    ResponseTimeRows(report)
}

/** Where the time goes. */
@Composable
private fun ResponseTimeRows(report: ResponseTimeReport) {
    val locale = LocalAppLocale.current
    // Half of a split says what the figure above already does.
    val hasBothHalves = report.business_hours.leads > 0 && report.after_hours.leads > 0
    val members = report.by_member.orEmpty()
    if (!hasBothHalves && report.by_number.isEmpty() && members.isEmpty()) return

    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
    Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
        if (hasBothHalves) {
            DetailRow(
                t("inbox.responseDuringHours"),
                ResponseTimeFormat.format(report.business_hours.median_seconds, locale),
            )
            DetailRow(
                t("inbox.responseAfterHours"),
                ResponseTimeFormat.format(report.after_hours.median_seconds, locale),
            )
        }
        // #482: which line is letting people down. Slowest first, and
        // present only when there is more than one to compare.
        if (hasBothHalves && report.by_number.isNotEmpty()) Spacer(Modifier.height(8.dp))
        report.by_number.forEach { number ->
            DetailRow(number.label ?: formatPhone(number.number_e164), ResponseTimeFormat.format(number.median_seconds, locale))
        }
        if (members.isNotEmpty() && (hasBothHalves || report.by_number.isNotEmpty())) Spacer(Modifier.height(8.dp))
        members.forEach { member ->
            DetailRow(
                member.name ?: t("inbox.responseMemberFallback"),
                ResponseTimeFormat.format(member.median_seconds, locale),
            )
        }
        if (hasBothHalves && report.split_truncated) {
            Text(
                t("inbox.responseSplitTruncated", "limit" to report.split_row_limit.toString()),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
    }
}

/** Who they are, so somebody can still write or call (D380). Answering one takes them off. */
@Composable
private fun UnansweredRows(report: ResponseTimeReport, onOpenConversation: (String) -> Unit, onOpenUnanswered: () -> Unit) {
    if (report.unanswered == 0) return
    var showsAll by rememberSaveable { mutableStateOf(false) }
    val named = report.unanswered_customers
    val rows = if (showsAll) named else named.firstMenuRows()
    // The server names the newest hundred.
    val rest = report.unanswered - named.size

    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
    Text(
        buildUnansweredLine(report.unanswered, LocalAppLocale.current),
        style = MaterialTheme.typography.bodySmall,
        fontWeight = FontWeight.Medium,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 4.dp),
    )
    rows.forEachIndexed { index, row ->
        if (index > 0) RowDivider()
        PersonRow(
            name = row.contact.name,
            phone = row.contact.phone_e164,
            detail = null,
            at = row.opened_at,
            onOpen = { onOpenConversation(row.conversation_id) },
        )
    }
    if (rows.size < named.size) {
        ShowAllRow(named.size) { showsAll = true }
    } else if (rest > 0) {
        SeeAllRow(t("inbox.forYouMoreInInbox", "count" to rest.toString()), onOpenUnanswered)
    }
}

/** "2 new customers nobody answered" — singular when it is one, because it often is. */
fun buildUnansweredLine(count: Int, locale: String): String = AppStrings.translate(
    locale,
    if (count == 1) "inbox.responseUnansweredOne" else "inbox.responseUnansweredMany",
    mapOf("count" to count.toString()),
)

/** A line that opens what it counts or names. */
@Composable
internal fun OpenRow(label: String, value: String? = null, onOpen: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().minimumInteractiveComponentSize().clickable(onClick = onOpen).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
        value?.let { Text(it, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 8.dp)) }
        Icon(Icons.AutoMirrored.Outlined.ArrowForward, contentDescription = null, modifier = Modifier.size(IconSize.Small))
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 4.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        Text(
            label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f),
        )
        Text(value, style = MaterialTheme.typography.bodySmall)
    }
}
