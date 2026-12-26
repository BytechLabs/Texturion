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
import androidx.compose.material.icons.automirrored.outlined.PhoneCallback
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.CheckBox
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Paid
import androidx.compose.material.icons.outlined.PersonOutline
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

private val QUESTION_SHAPE = RoundedCornerShape(20.dp, 20.dp, 6.dp, 20.dp)

private class SourceKind(val icon: ImageVector, val nameKey: String)

private val KINDS = mapOf(
    "conversation" to SourceKind(Icons.Outlined.ChatBubbleOutline, "trash.kindConversation"),
    "task" to SourceKind(Icons.Outlined.CheckBox, "shell.louSourceTask"),
    "contact" to SourceKind(Icons.Outlined.PersonOutline, "trash.kindContact"),
    "call" to SourceKind(Icons.AutoMirrored.Outlined.PhoneCallback, "trash.kindCall"),
    "payment" to SourceKind(Icons.Outlined.Paid, "shell.louSourcePayment"),
    "quote" to SourceKind(Icons.Outlined.Description, "shell.louSourceQuote"),
    "file" to SourceKind(Icons.Outlined.AttachFile, "trash.kindFile"),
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
    val value = sourceValue(source)
    ItemRow(
        title = source.title.ifEmpty { t("trash.unknownContact") },
        leading = {
            Icon(
                kind.icon,
                contentDescription = t(kind.nameKey),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Default),
            )
        },
        detail = source.text.takeIf { it.isNotEmpty() }?.let { TimedText(it, it) },
        value = value?.visible,
        valueSpoken = value?.spoken,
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
    // A task is ahead of now, so its day and hour are what matters.
    if (source.kind == "task") {
        return timedText(label = { TimestampFormat.label(it, TimestampFormat.Style.LONG, locale) }) { time -> time(at) }
    }
    return timedText { time -> time(at) }
}
