package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.HourglassEmpty
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.touchTarget
import com.loonext.android.ui.common.userMessage
import java.time.ZonedDateTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private val FRENCH_HOUR = Regex("""(?<=\d) h(?: (?=\d\d))?""")

/** "8 h 00" on one line. Only for what is shown: the text itself has plain spaces. */
internal fun String.withWholeHours(): String = replace(FRENCH_HOUR) { it.value.replace(' ', '\u00A0') }

private fun whenWords(startsAt: String, now: ZonedDateTime, locale: String, signed: Boolean = true): String =
    visitWhen(startsAt, now)?.let { formatWhen(it, now, locale, signed = signed) }.orEmpty().withWholeHours()

/** "Waiting for them to pick", or the one they picked. */
internal fun offerLine(offer: VisitOffer, now: ZonedDateTime, locale: String): String =
    offerLine(offer.pickedTime?.starts_at, now, locale)

/** With a name where nothing else on the row says whose it is. */
internal fun offerLine(pickedAt: String?, now: ZonedDateTime, locale: String, name: String? = null): String {
    val who = name?.let { mapOf("name" to it) }.orEmpty()
    if (pickedAt == null) {
        return AppStrings.translate(locale, if (name == null) "contactsTasks.offerWaiting" else "contactsTasks.planPicking", who)
    }
    val key = if (name == null) "contactsTasks.offerPicked" else "contactsTasks.planPicked"
    val whenSaid = whenWords(pickedAt, now, locale)
    // A time never breaks in the middle.
    return AppStrings.translate(locale, key, who + ("when" to if (name == null) whenSaid else whenSaid.replace(' ', '\u00A0')))
}

/** The times that are out. On another clock than the reader's, the zone is said once, after the last. */
internal fun offeredWords(offer: VisitOffer, now: ZonedDateTime, locale: String): String =
    offer.times.mapIndexed { index, time -> whenWords(time.starts_at, now, locale, signed = index == offer.times.lastIndex) }
        .joinToString(", ").replaceFirstChar(Char::titlecase)

/**
 * Where the visit goes on a task: the times its customer can pick from, or the
 * one they picked (D277). Mirrors apps/web/src/components/tasks/task-offer.tsx.
 */
@Composable
internal fun TaskOffer(
    offer: VisitOffer,
    now: ZonedDateTime,
    booking: Boolean,
    /** Null for somebody who can only read. */
    onBook: (() -> Unit)?,
    onStop: (suspend () -> Unit)?,
) {
    val locale = LocalAppLocale.current
    var stopping by remember(offer.id) { mutableStateOf(false) }
    val line = MaterialTheme.typography.bodyLarge
    if (offer.pickedTime != null) {
        FieldRow(
            Icons.Outlined.EditCalendar,
            // Not free then: "Book a time" below it has other times and other people.
            wideAction = onBook?.takeUnless { offer.clash }?.let {
                {
                    Button(onClick = it, enabled = !booking, modifier = Modifier.touchTarget().heightIn(min = 36.dp)) {
                        Text(t("contactsTasks.offerBook"))
                    }
                }
            },
        ) {
            if (offer.clash) {
                Text(offerLine(offer, now, locale), style = line, modifier = Modifier.padding(top = fieldLinePadding(line)))
                WarningLine(t("contactsTasks.offerBusy"), Modifier.padding(bottom = 10.dp))
            } else {
                FieldButton(offerLine(offer, now, locale), onClick = null)
            }
        }
        return
    }
    FieldRow(
        Icons.Outlined.HourglassEmpty,
        action = onStop?.let { { RowIcon(Icons.Outlined.Close, t("contactsTasks.offerStop")) { stopping = true } } },
    ) {
        Text(offerLine(offer, now, locale), style = line, modifier = Modifier.padding(top = fieldLinePadding(line)))
        Text(
            offeredWords(offer, now, locale),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = 10.dp),
        )
    }
    if (stopping && onStop != null) StopWaitingDialog(onStop) { stopping = false }
}

@Composable
private fun StopWaitingDialog(onStop: suspend () -> Unit, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    ConfirmDialog(
        title = t("contactsTasks.offerStopTitle"),
        body = t("contactsTasks.offerStopDetail"),
        confirmLabel = t("contactsTasks.offerStop"),
        onConfirm = {
            pending = true
            error = null
            scope.launch {
                try {
                    onStop()
                    onDismiss()
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    error = cause.userMessage(locale)
                } finally {
                    pending = false
                }
            }
        },
        onDismiss = onDismiss,
        destructive = true,
        pending = pending,
        error = error,
    )
}
