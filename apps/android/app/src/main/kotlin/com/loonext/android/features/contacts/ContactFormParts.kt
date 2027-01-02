package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.ButtonRow
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Changes to one part of the form, one after the other, and why the last one didn't work, in the server's own words. */
@Stable
internal class FormWork(private val scope: CoroutineScope, private val locale: String) {
    private val turns = Mutex()
    private var waiting by mutableIntStateOf(0)
    val isBusy: Boolean get() = waiting > 0
    var error by mutableStateOf<String?>(null)
        private set

    fun run(onSaved: () -> Unit = {}, change: suspend () -> Unit) {
        waiting++
        // Leaving the form doesn't stop what it was saving.
        scope.launch(start = CoroutineStart.UNDISPATCHED) {
            withContext(NonCancellable) {
                if (inTurn(change)) onSaved()
                waiting--
            }
        }
    }

    /** Runs [change] after the ones before it. False when it didn't go through. */
    suspend fun inTurn(change: suspend () -> Unit): Boolean = turns.withLock {
        try {
            change()
            error = null
            true
        } catch (cause: Exception) {
            error = cause.userMessage(locale)
            false
        }
    }
}

@Composable
internal fun rememberFormWork(): FormWork {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    return remember(scope, locale) { FormWork(scope, locale) }
}

/** The name of something in the form that has no box to carry it. */
@Composable
internal fun FormLabel(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
internal fun FormError(work: FormWork) {
    val error = work.error ?: return
    val place = remember { BringIntoViewRequester() }
    // What was pressed can be the last thing on the screen, with this under its edge.
    LaunchedEffect(error) { place.bringIntoView() }
    Text(
        error,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.error,
        modifier = Modifier.bringIntoViewRequester(place),
    )
}

/** One of several numbers or addresses in the Edit form, with what can be done to it in its menu. */
@Composable
internal fun FormEntry(label: String, value: String, menuLabel: String, actions: List<LineAction>, note: String? = null) {
    var open by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
        LabelledText(label, value, Modifier.weight(1f), note)
        // The dots line up with the edge of the boxes, not the space around them.
        Box(Modifier.offset(x = 12.dp)) {
            IconButton(onClick = { open = true }) {
                Icon(
                    Icons.Outlined.MoreHoriz,
                    contentDescription = menuLabel,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(IconSize.Large),
                )
            }
            ActionMenu(open, onDismiss = { open = false }, actions)
        }
    }
}

@Composable
internal fun FormAddButton(text: String, onClick: () -> Unit) {
    SecondaryButton(onClick, compact = true) {
        Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(IconSize.Small))
        Spacer(Modifier.width(6.dp))
        Text(text)
    }
}

/** Under the fields of a number or an address that is being added. */
@Composable
internal fun FormAdding(isReady: Boolean, onAdd: () -> Unit, onCancel: () -> Unit) {
    ButtonRow {
        SecondaryButton(onAdd, enabled = isReady, compact = true) { Text(t("contactsTasks.add")) }
        SecondaryButton(onCancel, compact = true) { Text(t("common.cancel")) }
    }
}
