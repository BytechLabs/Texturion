package com.loonext.android.features.tasks

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.SpeakerNotesOff
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.dismiss
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TextOffer
import com.loonext.android.core.scheduled.ScheduledSend
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.core.time.zoneOf
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.contentMaxWidth
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.wrappedGap
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow

/**
 * What is being asked now: every text nobody has answered for, and the change made last.
 * It belongs to the app and not to a screen, so leaving the one a change was made on
 * neither answers it nor loses it.
 */
@Stable
class TextQuestion {
    /** It was asked in one workspace, and is answered there. */
    internal var companyId: String? = null
        private set
    var offers by mutableStateOf(emptyList<TextOffer>())
        private set

    /** Changed with them, but they opted out: they are named, because no text reaches them. */
    internal var optedOut by mutableStateOf(emptyList<TextOffer>())
        private set

    /** What happened, and how to take it back. */
    internal var done by mutableStateOf<TaskNotice?>(null)
        private set

    /** Words somebody changed, by text. */
    internal var drafts by mutableStateOf(emptyMap<String, String>())
    internal var skipped by mutableStateOf(emptySet<String>())
    internal var busy by mutableStateOf(false)

    /** The text that is open to read and change, when there are several. */
    internal var opened by mutableStateOf<String?>(null)

    /** The key of what went wrong with the last answer. */
    internal var problem by mutableStateOf<String?>(null)

    private val changes = MutableSharedFlow<Set<String>>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    /**
     * Something it asked about was answered, or it is gone: conversations and For you say what still waits.
     * With the tasks whose text goes now, which say so before they are read again.
     */
    val answered: SharedFlow<Set<String>> = changes.asSharedFlow()

    /** Somebody is being asked right now about the text for this task, so nothing else asks as well. */
    internal fun isAbout(taskId: String?): Boolean = taskId != null && offers.any { it.task_id == taskId }

    internal fun ask(companyId: String, changed: Set<String?>, offers: List<TextOffer>, done: TaskNotice?) {
        fun still(before: List<TextOffer>) =
            if (companyId == this.companyId) before.filterNot { it.task_id in changed } else emptyList()
        val (missed, asked) = offers.partition { it.opted_out }
        this.offers = still(this.offers) + asked
        optedOut = still(optedOut) + if (asked.isEmpty()) emptyList() else missed
        this.companyId = companyId
        this.done = done.takeIf { asked.isNotEmpty() }
        problem = null
        if (this.offers.isEmpty()) close()
    }

    /** These have an answer. The others are still asked about. Somebody pressed Send for [sent]. */
    fun settle(ids: Collection<String>, sent: Collection<String> = emptyList()) {
        val told = offers.filter { it.id in sent }.mapNotNull { it.task_id }.toSet()
        offers = offers.filterNot { it.id in ids }
        if (offers.isEmpty()) clear()
        changes.tryEmit(told)
    }

    /** No answer: nothing is sent, and each text waits in its conversation. */
    fun close() {
        clear()
        changes.tryEmit(emptySet())
    }

    private fun clear() {
        offers = emptyList()
        optedOut = emptyList()
        done = null
        drafts = emptyMap()
        skipped = emptySet()
        opened = null
        problem = null
    }
}

/**
 * D317: nothing texts a customer until somebody has read it and pressed Send. Whatever
 * changes tasks answers with the texts it would send, and they are asked about here, in one
 * question however many customers there are. Without an answer nothing goes, and each text
 * waits in its conversation.
 *
 * [tasks] are the tasks that changed: a text about how one of them was before is no longer
 * asked about. [done] says what happened and takes it back. With no customer to ask about it
 * goes to [say], where the notices are. Somebody who opted out is only named.
 *
 * Mirrors apps/web/src/components/tasks/ask-to-text.tsx.
 */
internal fun AppGraph.askToText(
    companyId: String,
    locale: String,
    tasks: List<String>,
    offers: List<TextOffer>,
    done: TaskNotice? = null,
    say: (TaskNotice) -> Unit = { taskNotices.tryEmit(it) },
) {
    textQuestion.ask(companyId, tasks.toSet() + offers.map { it.task_id }, offers, done)
    if (offers.any { !it.opted_out }) return
    val missed = whoOptedOut(offers, locale)
    (done?.let { if (missed == null) it else it.copy(text = "${it.text} $missed") } ?: missed?.let { TaskNotice(it) })?.let(say)
}

internal fun whoOptedOut(offers: List<TextOffer>, locale: String): String? = when (offers.size) {
    0 -> null
    1 -> AppStrings.translate(locale, "contactsTasks.askTextOptedOut", mapOf("name" to nameOf(offers.first(), locale)))
    else -> AppStrings.translate(locale, "contactsTasks.askTextOptedOutMany", mapOf("count" to "${offers.size}"))
}

private fun nameOf(offer: TextOffer, locale: String): String = offer.recipient
    ?: offer.phone_e164?.let(::formatPhone)
    ?: AppStrings.translate(locale, "contactsTasks.planTheCustomer")

/** "Would go out tomorrow 8 AM", on this phone's clock. Sent, it "goes out". */
private fun goesOut(sendsAt: String, locale: String, key: String = "contactsTasks.askTextWhen"): String? {
    val at = parseServerTime(sendsAt)?.atZone(ZoneId.systemDefault()) ?: return null
    val time = formatWhen(TaskWhen(at.toLocalDate(), at, booked = false), ZonedDateTime.now(at.zone), locale)
    return AppStrings.translate(locale, key, mapOf("when" to time))
}

/** "Thu 9 AM": what one text says, on the clock it says it in. */
private fun whatItSays(offer: TextOffer, locale: String): String {
    val visit = offer.visit ?: return offer.body
    val zone = zoneOf(visit.timezone) ?: ZoneId.systemDefault()
    val at = visit.at?.let(::parseServerTime)?.atZone(zone)
    val day = at?.toLocalDate() ?: visit.on?.let(LocalDate::parse)
        ?: return AppStrings.translate(locale, "contactsTasks.askTextOff")
    return formatWhen(TaskWhen(day, at, booked = true), ZonedDateTime.now(zone), locale).replaceFirstChar(Char::titlecase)
}

/** How much of the screen a list of texts may take. It scrolls past that. */
private const val LIST_SHARE = 0.35f

/** The question, at the foot of whichever screen is open. Nothing waits for it, and it takes no focus. */
@Composable
internal fun TextQuestionCard(graph: AppGraph, companyId: String, modifier: Modifier = Modifier) {
    val question = graph.textQuestion
    LaunchedEffect(question, companyId) {
        if (question.companyId != null && question.companyId != companyId) question.close()
    }
    if (question.offers.isEmpty() || question.companyId != companyId) return

    val arriving = remember { MutableTransitionState(false).apply { targetState = true } }
    AnimatedVisibility(arriving, modifier.contentMaxWidth(), enter = fadeIn() + slideInVertically { it / 2 }) {
        SwipeToDismissBox(
            state = rememberSwipeToDismissBoxState(),
            backgroundContent = {},
            gesturesEnabled = !question.busy,
            onDismiss = { question.close() },
        ) {
            Surface(
                shape = MaterialTheme.shapes.large,
                color = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                shadowElevation = 8.dp,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
            ) {
                Question(graph, companyId, question)
            }
        }
    }
}

@Composable
private fun Question(graph: AppGraph, companyId: String, question: TextQuestion) {
    val locale = LocalAppLocale.current
    val repository = remember(graph) { MessagingRepository(graph.api) }
    val offers = question.offers
    val first = offers.firstOrNull() ?: return
    val isOne = offers.size == 1
    val chosen = if (isOne) offers else offers.filterNot { it.id in question.skipped }
    // The same for all of them is said once.
    val sendsAt = first.sends_at?.takeIf { at -> offers.all { it.sends_at == at } }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant

    /** Goes through even when the app is left. After a failure it still asks, and says so. */
    fun answer(problem: String, work: suspend () -> Unit) {
        question.busy = true
        question.problem = null
        graph.finish {
            try {
                work()
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                question.problem = problem
            } finally {
                question.busy = false
            }
        }
    }

    fun send() {
        val left = offers - chosen.toSet()
        val texts = chosen.associate { offer -> offer.id to question.drafts[offer.id]?.takeIf { it != offer.body } }
        answer("contactsTasks.askTextFailed") {
            val sent = repository.sendOffers(companyId, texts)
            // The others are on their way by now, so this failing leaves these waiting and says nothing.
            if (left.isNotEmpty()) runCatching { repository.dropOffers(companyId, left.map { it.id }) }
            question.settle(offers.map { it.id }, sent)
            val news = when {
                sent.isEmpty() -> AppStrings.translate(locale, "contactsTasks.askTextGone")
                sendsAt != null -> goesOut(sendsAt, locale, "thread.scheduledGoesOut")
                sent.size == 1 -> {
                    val name = nameOf(offers.firstOrNull { it.id == sent.first() } ?: first, locale)
                    AppStrings.translate(locale, "contactsTasks.askTextSending", mapOf("name" to name))
                }
                else -> AppStrings.translate(locale, "contactsTasks.askTextSendingMany", mapOf("count" to "${sent.size}"))
            }
            news?.let { graph.taskNotices.tryEmit(TaskNotice(it)) }
        }
    }

    Column(
        Modifier.padding(horizontal = 16.dp, vertical = 12.dp).semantics { isTraversalGroup = true },
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(
            // With the keyboard up on a small phone the words scroll, and the buttons stay.
            Modifier.weight(1f, fill = false).fadingScroll(),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            question.done?.let { done ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(done.text, style = MaterialTheme.typography.bodyMedium, color = muted, modifier = Modifier.weight(1f))
                    done.undo?.let { undo ->
                        SecondaryButton(
                            onClick = {
                                question.close()
                                graph.finish(undo)
                            },
                            enabled = !question.busy,
                            compact = true,
                        ) { Text(t("thread.undo")) }
                    }
                }
            }
            Text(
                if (isOne) t("contactsTasks.askText", "name" to nameOf(first, locale))
                else t("contactsTasks.askTextMany", "count" to "${offers.size}"),
                style = MaterialTheme.typography.titleSmall,
                modifier = Modifier.announcesChanges().semantics {
                    dismiss {
                        question.close()
                        true
                    }
                },
            )
            if (isOne) {
                OfferWords(question, first)
            } else {
                Column(Modifier.heightIn(max = LocalConfiguration.current.screenHeightDp.dp * LIST_SHARE).fadingScroll()) {
                    for (offer in offers) {
                        key(offer.id) {
                            OfferRow(
                                question,
                                offer,
                                name = nameOf(offer, locale),
                                says = listOfNotNull(
                                    whatItSays(offer, locale),
                                    offer.sends_at?.takeIf { sendsAt == null }?.let { goesOut(it, locale) },
                                ),
                            )
                        }
                    }
                }
            }
            sendsAt?.let { goesOut(it, locale) }?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, color = muted)
            }
            whoOptedOut(question.optedOut, locale)?.let {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(
                        Icons.Outlined.SpeakerNotesOff,
                        contentDescription = null,
                        tint = muted,
                        modifier = Modifier.padding(top = 1.dp).size(IconSize.Small),
                    )
                    Text(it, style = MaterialTheme.typography.bodyMedium, color = muted)
                }
            }
        }
        InlineError(question.problem?.let { t(it) }, Modifier.announcesChanges())
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(wrappedGap()),
        ) {
            Button(
                onClick = ::send,
                enabled = !question.busy && chosen.isNotEmpty() && chosen.none { (question.drafts[it.id] ?: it.body).isBlank() },
            ) { Text(t("thread.send")) }
            SecondaryButton(
                onClick = {
                    val ids = offers.map { it.id }
                    answer("common.somethingWentWrong") {
                        repository.dropOffers(companyId, ids)
                        question.settle(ids)
                    }
                },
                enabled = !question.busy,
            ) { Text(t("thread.scheduledDontSend")) }
        }
    }
}

/** A text that can be changed where it is read. */
@Composable
private fun OfferWords(question: TextQuestion, offer: TextOffer, modifier: Modifier = Modifier) {
    val label = t("thread.scheduledEditText")
    OutlinedTextField(
        value = question.drafts[offer.id] ?: offer.body,
        onValueChange = { question.drafts += offer.id to it.take(ScheduledSend.BODY_MAX) },
        enabled = !question.busy,
        textStyle = MaterialTheme.typography.bodyMedium,
        shape = MaterialTheme.shapes.medium,
        maxLines = 6,
        modifier = modifier.fillMaxWidth().semantics { contentDescription = label },
    )
}

/** One customer of several, and what they would hear. The arrow opens the whole text. */
@Composable
private fun OfferRow(question: TextQuestion, offer: TextOffer, name: String, says: List<String>) {
    val isChosen = offer.id !in question.skipped
    val isOpen = question.opened == offer.id
    val toggle = {
        question.opened = if (isOpen) null else offer.id
        true
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier
                .weight(1f)
                .toggleable(isChosen, enabled = !question.busy, role = Role.Checkbox) {
                    question.skipped = if (it) question.skipped - offer.id else question.skipped + offer.id
                }
                .heightIn(min = 48.dp)
                .padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Checkbox(checked = isChosen, onCheckedChange = null, enabled = !question.busy)
            Column {
                Text(name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                for (line in says) {
                    Text(line, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        IconButton(
            onClick = { toggle() },
            modifier = Modifier.size(48.dp).semantics { if (isOpen) collapse(action = toggle) else expand(action = toggle) },
        ) {
            Icon(
                if (isOpen) Icons.Outlined.KeyboardArrowUp else Icons.Outlined.KeyboardArrowDown,
                contentDescription = t("contactsTasks.askTextShow", "name" to name),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        }
    }
    if (isOpen) OfferWords(question, offer, Modifier.padding(bottom = 8.dp))
}

private val FADE = 40.dp

/** Scrolls, and fades out at the foot while there is more under it. */
@Composable
private fun Modifier.fadingScroll(): Modifier {
    val scroll = rememberScrollState()
    return this
        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
        .drawWithContent {
            drawContent()
            if (scroll.canScrollForward) {
                val fade = Brush.verticalGradient(listOf(Color.Black, Color.Transparent), startY = size.height - FADE.toPx())
                drawRect(fade, blendMode = BlendMode.DstIn)
            }
        }
        .verticalScroll(scroll)
}
