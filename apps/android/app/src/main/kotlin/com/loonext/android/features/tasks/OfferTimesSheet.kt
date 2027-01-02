package com.loonext.android.features.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.settings.DayPicker
import com.loonext.android.features.thread.bubbleInColor
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SkeletonList
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.userMessage
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** What the text is asked for. [attempt] asks the same again. */
private data class OfferAsk(val times: List<OfferedTime>?, val attempt: Int)

private fun Throwable.isRefusal() = this is ApiException && httpStatus in 400..499

/**
 * The text that lets a customer pick when to come (D277). It is shown as they
 * will read it, and pressing a time in it changes that time.
 *
 * Mirrors apps/web/src/components/tasks/offer-times.tsx.
 */
@Composable
internal fun OfferTimesSheet(
    offers: VisitOffersApi,
    week: PlannerWeek,
    task: PlannerTask,
    /** Who goes, whichever time it is. Empty for nobody yet. */
    people: List<String>,
    /** The ones already chosen. Without any, the first with room are suggested. */
    times: List<OfferedTime>?,
    /** How long a suggested visit is. */
    minutes: Long,
    onBack: () -> Unit,
    onDismiss: () -> Unit,
    /** Also gets the words that say so. */
    onSent: (news: String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val scope = rememberCoroutineScope()
    val draft = remember { OfferDraft(times) }
    var shown by remember { mutableStateOf<OfferPreview?>(null) }
    var failure by remember { mutableStateOf<Exception?>(null) }
    var answered by remember { mutableStateOf<OfferAsk?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val ask = OfferAsk(draft.asked, attempt)
    LaunchedEffect(ask) {
        if (!draft.isComplete) return@LaunchedEffect
        try {
            val preview = offers.preview(task.id, people, ask.times, minutes)
            shown = preview
            draft.suggest(preview.times.map { it.time })
            failure = null
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            failure = cause
        }
        answered = ask
    }

    val customer = task.customer_text?.customer
    val teammate = t("contactsTasks.teammate")
    val crew = people.map { id -> week.people.firstOrNull { it.id == id }?.name ?: teammate }
    val ready = shown?.takeIf { answered == ask && failure == null && draft.isComplete && it.times.size >= FEWEST_OFFERED_TIMES }

    fun send(text: OfferPreview) {
        if (sending) return
        sending = true
        error = null
        scope.launch {
            try {
                offers.send(draft.id, task.id, text)
                onSent(
                    if (customer == null) AppStrings.translate(locale, "contactsTasks.offerSentCustomer")
                    else AppStrings.translate(locale, "contactsTasks.offerSent", mapOf("name" to customer)),
                )
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
                if (cause.isRefusal()) {
                    // What is shown may be out of date.
                    draft.refused()
                    attempt++
                }
            } finally {
                sending = false
            }
        }
    }

    PlannerSheet(
        title = customer?.let { t("contactsTasks.offerTitle", "name" to it) } ?: t("contactsTasks.offerTitleCustomer"),
        onDismiss = onDismiss,
        subtitle = (listOf(task.title) + crew).joinToString(", "),
        onBack = { if (!sending) onBack() },
        closesOnTouch = !sending,
        footer = {
            Text(t("contactsTasks.offerBooks"), style = MaterialTheme.typography.bodyMedium)
            InlineError(error, Modifier.announcesChanges())
            Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SecondaryButton(onClick = onBack, enabled = !sending, modifier = Modifier.fillMaxHeight().heightIn(min = 48.dp)) { Text(t("common.back")) }
                Button(
                    onClick = { ready?.let(::send) },
                    enabled = ready != null && !sending,
                    modifier = Modifier.weight(1f).fillMaxHeight().heightIn(min = 48.dp),
                ) {
                    Text(
                        customer?.let { t("contactsTasks.offerSend", "name" to it) } ?: t("contactsTasks.offerSendCustomer"),
                        textAlign = TextAlign.Center,
                    )
                }
            }
        },
    ) {
        failure?.let { cause ->
            if (cause.isRefusal()) {
                InlineError(cause.userMessage(locale), Modifier.announcesChanges())
            } else {
                LoadError(onRetry = { attempt++ }, variant = LoadErrorVariant.Inline)
            }
        }
        if (draft.rows.isEmpty() && answered == null) SkeletonList(rows = MOST_OFFERED_TIMES)
        if (draft.rows.isNotEmpty()) OfferText(draft, shown, week, task.id, enabled = !sending)
        if (answered != null && draft.rows.size < MOST_OFFERED_TIMES) {
            IconTextButton(Icons.Outlined.Add, t("contactsTasks.offerAdd"), onClick = { draft.add(week, people.firstOrNull(), minutes) })
        }
    }
}

/** The text on the colour of what is said, with every time in it a line that opens. */
@Composable
private fun OfferText(draft: OfferDraft, shown: OfferPreview?, week: PlannerWeek, taskId: String, enabled: Boolean) {
    val aria = t("contactsTasks.offerAria")
    val words = shown?.text?.split("\n").orEmpty()
    val sorted = draft.sorted
    Column(
        Modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .background(bubbleInColor())
            .semantics { contentDescription = aria }
            .padding(vertical = 8.dp),
    ) {
        words.firstOrNull()?.let {
            Text(it, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp))
        }
        for (row in draft.rows) {
            val at = sorted.indexOf(row)
            // Only the line that was written for this very time.
            val answer = shown?.times?.getOrNull(at)?.takeIf { it.time == row.time }
            OfferLine(
                number = at + 1,
                time = row.time,
                line = words.getOrNull(at + 1).takeIf { answer != null },
                warning = when (answer?.busy) {
                    true -> t("contactsTasks.offerBusy")
                    else -> week.pastDue(taskId, row.time.date)?.let { warningText(it, LocalAppLocale.current) }
                },
                open = row.key == draft.openKey,
                enabled = enabled,
                today = LocalDate.parse(week.today),
                onToggle = { draft.toggle(row.key) },
                onChange = { draft.change(row.key, it) },
                onRemove = { draft.remove(row.key) }.takeIf { draft.rows.size > FEWEST_OFFERED_TIMES },
            )
        }
    }
}

@Composable
private fun OfferLine(
    number: Int,
    time: OfferedTime,
    /** As the text says it. Null until the server has written it. */
    line: String?,
    /** What is wrong with it: somebody isn't free, or it is after the task's due date. */
    warning: String?,
    open: Boolean,
    enabled: Boolean,
    today: LocalDate,
    onToggle: () -> Unit,
    onChange: (OfferedTime) -> Unit,
    onRemove: (() -> Unit)?,
) {
    val locale = LocalAppLocale.current
    val toggle = { onToggle(); true }
    val day = TimestampFormat.weekdayDate(LocalDate.parse(time.date), false, locale)
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled, role = Role.Button, onClick = onToggle)
            .semantics { if (open) collapse(action = toggle) else expand(action = toggle) }
            .heightIn(min = 48.dp)
            .padding(horizontal = 14.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                (line ?: "$number: $day, ${TimestampFormat.timeRange(LocalTime.parse(time.start), LocalTime.parse(time.end), locale)}").withWholeHours(),
                style = MaterialTheme.typography.bodyLarge,
                color = if (line == null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            )
            warning?.let { WarningLine(it) }
        }
        Icon(
            if (open) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(IconSize.Default),
        )
    }
    if (!open) return
    Column(Modifier.padding(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        OfferDay(day, time.date, today, enabled) { onChange(time.copy(date = it)) }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            BookingTime(t("contactsTasks.planFrom"), time.start, Modifier.weight(1f), enabled) {
                // The length stays the same when the start moves.
                onChange(time.copy(start = it, end = addMinutes(it, minutesBetween(time.start, time.end))))
            }
            BookingTime(t("contactsTasks.planTo"), time.end, Modifier.weight(1f), enabled) { onChange(time.copy(end = it)) }
        }
        ZoneLine()
        if (onRemove != null) {
            SecondaryButton(onClick = onRemove, enabled = enabled, compact = true) { Text(t("contactsTasks.offerRemove")) }
        }
    }
}

@Composable
private fun OfferDay(shown: String, date: String, today: LocalDate, enabled: Boolean, onChange: (String) -> Unit) {
    var picking by remember { mutableStateOf(false) }
    val label = t("contactsTasks.offerDay")
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        FieldLabel(label, Modifier.clearAndSetSemantics {})
        SecondaryButton(
            onClick = { picking = true },
            enabled = enabled,
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).semantics { contentDescription = "$label $shown" },
        ) { Text(shown) }
    }
    if (picking) {
        DayPicker(
            date,
            onPick = {
                picking = false
                onChange(it)
            },
            onDismiss = { picking = false },
            earliest = today,
        )
    }
}
