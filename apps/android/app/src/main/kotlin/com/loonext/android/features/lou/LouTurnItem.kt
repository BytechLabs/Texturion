package com.loonext.android.features.lou

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.automirrored.outlined.PhoneCallback
import androidx.compose.material.icons.automirrored.outlined.StickyNote2
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Paid
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.LouSource
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.settings.PillTone
import com.loonext.android.features.settings.StatusPill
import com.loonext.android.features.settings.billingCurrencyOrNull
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.ui.common.AiOrb
import com.loonext.android.ui.common.AiOrbState
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.timedText
import java.time.LocalDate
import java.time.ZoneId

private val QUESTION_SHAPE = RoundedCornerShape(20.dp, 20.dp, 6.dp, 20.dp)

private class SourceKind(val icon: ImageVector, val nameKey: String)

private val KINDS = mapOf(
    "conversation" to SourceKind(Icons.Outlined.ChatBubbleOutline, "trash.kindConversation"),
    "note" to SourceKind(Icons.AutoMirrored.Outlined.StickyNote2, "thread.modeNote"),
    "task" to SourceKind(Icons.AutoMirrored.Outlined.Assignment, "shell.louSourceTask"),
    "contact" to SourceKind(Icons.Outlined.PersonOutline, "trash.kindContact"),
    "call" to SourceKind(Icons.AutoMirrored.Outlined.PhoneCallback, "trash.kindCall"),
    "payment" to SourceKind(Icons.Outlined.Paid, "shell.louSourcePayment"),
    "quote" to SourceKind(Icons.Outlined.Description, "shell.louSourceQuote"),
    "file" to SourceKind(Icons.Outlined.AttachFile, "trash.kindFile"),
    "photo" to SourceKind(Icons.Outlined.Image, "thread.photo"),
)

private class SourceState(val nameKey: String, val icon: ImageVector, val tone: PillTone = PillTone.Neutral)

private val STATES = mapOf(
    "late" to SourceState("contactsTasks.overdue", Icons.Outlined.WarningAmber, PillTone.Warn),
    "done" to SourceState("contactsTasks.timelineDone", Icons.Outlined.Check),
    "paid" to SourceState("payments.statePaid", Icons.Outlined.Check),
    "accepted" to SourceState("quotes.statusAccepted", Icons.Outlined.Check),
    "refunded" to SourceState("payments.stateRefunded", Icons.AutoMirrored.Outlined.Undo),
    "disputed" to SourceState("payments.stateDisputed", Icons.Outlined.WarningAmber, PillTone.Warn),
    "cancelled" to SourceState("payments.stateCancelled", Icons.Outlined.Close),
    "declined" to SourceState("quotes.statusDeclined", Icons.Outlined.Close),
    "expired" to SourceState("quotes.statusExpired", Icons.Outlined.Close),
    "withdrawn" to SourceState("quotes.statusWithdrawn", Icons.Outlined.Close),
)

/** One question and what Lou said: the answer first, then the records it came from. */
@Composable
internal fun LouTurnItem(
    turn: LouTurn,
    onAskAgain: () -> Unit,
    opening: (LouSource) -> (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val result = turn.result
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text(
            turn.question,
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onPrimary,
            modifier = Modifier
                .align(Alignment.End)
                .widthIn(max = 300.dp)
                .clip(QUESTION_SHAPE)
                .background(MaterialTheme.colorScheme.primary)
                .padding(horizontal = 14.dp, vertical = 12.dp),
        )
        Column(
            Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            when {
                result == null -> Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    AiOrb(AiOrbState.Thinking)
                    Text(
                        t("shell.louAskLooking"),
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                result.answer != null -> SelectionContainer {
                    Text(result.answer, style = MaterialTheme.typography.bodyLarge)
                }

                else -> LoadError(
                    t(askLouFailureKey(result.reason)),
                    onRetry = onAskAgain.takeIf { canAskAgain(result.reason) },
                    variant = LoadErrorVariant.Inline,
                )
            }
        }
        if (result != null && result.sources.isNotEmpty()) {
            PaperCard {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
                    result.sources.forEachIndexed { index, source ->
                        if (index > 0) RowDivider()
                        SourceRow(source, opening(source))
                    }
                }
            }
        }
    }
}

@Composable
private fun SourceRow(source: LouSource, onOpen: (() -> Unit)?) {
    // A kind this version doesn't know still opens its conversation.
    val kind = KINDS[source.kind] ?: KINDS.getValue("conversation")
    val isPhoto = source.kind == "photo"
    val isNote = source.kind == "note"
    val text = if (source.from_crew) t("inbox.rowPreviewYou", "body" to source.text) else source.text
    val value = sourceValue(source)
    // What has ended is signed, and what is late. Anything else open is what a row means by itself.
    val state = STATES[source.state]
    ItemRow(
        title = source.title.ifEmpty { t(if (isPhoto) "thread.photo" else "trash.unknownContact") },
        leading = {
            Icon(
                kind.icon,
                contentDescription = if (isPhoto || isNote) null else t(kind.nameKey),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        },
        detail = text.takeIf { it.isNotEmpty() }?.let { TimedText(it, it) },
        value = value?.visible,
        valueSpoken = value?.spoken,
        state = when {
            isNote -> { { StatusPill(t(kind.nameKey), PillTone.Neutral) } }
            state != null -> { { StatusPill(t(state.nameKey), state.tone, icon = state.icon) } }
            else -> null
        },
        onOpen = onOpen,
    )
}

/** One figure: what it costs, or else when it was. */
@Composable
private fun sourceValue(source: LouSource): TimedText? {
    val locale = LocalAppLocale.current
    val currency = source.currency?.let(::billingCurrencyOrNull)
    if (source.amount_cents != null && currency != null) {
        return formatMoney(source.amount_cents, currency, locale = locale).let { TimedText(it, it) }
    }
    val at = source.at ?: return null
    if (source.all_day) {
        val day = runCatching { LocalDate.parse(at.take(10)) }.getOrNull() ?: return null
        return TimestampFormat.shortDate(day, locale).let { TimedText(it, it) }
    }
    if (source.hour_only) {
        return timedText(
            label = { iso ->
                parseServerTime(iso)?.let { TimestampFormat.clock(it, ZoneId.systemDefault(), locale) }.orEmpty()
            },
        ) { time -> time(at) }
    }
    // A task is ahead of now, so its day and hour are what matters.
    if (source.kind == "task") {
        return timedText(label = { TimestampFormat.label(it, TimestampFormat.Style.LONG, locale) }) { time -> time(at) }
    }
    return timedText { time -> time(at) }
}
