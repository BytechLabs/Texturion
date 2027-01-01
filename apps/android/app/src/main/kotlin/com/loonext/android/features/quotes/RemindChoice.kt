package com.loonext.android.features.quotes

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.CheckRow
import kotlinx.coroutines.CancellationException

/** Whether a quote reminds the customer by itself while they haven't answered (D290). */
@Composable
internal fun RemindChoice(checked: Boolean, onCheckedChange: (Boolean) -> Unit, enabled: Boolean) {
    CheckRow(
        t(
            "quotes.remindChoice",
            "first" to Quotes.REMINDER_DAYS.first().toString(),
            "last" to Quotes.REMINDER_DAYS.last().toString(),
        ),
        checked = checked,
        onCheckedChange = onCheckedChange,
        enabled = enabled,
    )
}

/** What the last quote did, read when a form opens. Off until it is known. */
@Composable
internal fun rememberLastReminded(repo: QuotesRepository, companyId: String, open: Boolean = true): Boolean {
    var last by remember(companyId) { mutableStateOf(false) }
    LaunchedEffect(repo, companyId, open) {
        if (!open) return@LaunchedEffect
        try {
            last = repo.lastReminded(companyId)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // The box starts empty, and can still be ticked.
        }
    }
    return last
}
