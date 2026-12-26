package com.loonext.android.features.settings

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.spokenAs

/**
 * What a row of settings opens: its name, a sentence about it if it needs one, and what can be done
 * with it. What one of its own rows opens takes its place, and the phone's back goes [onBack].
 */
@Composable
internal fun SettingSheet(
    title: String,
    body: TimedText? = null,
    onDismiss: () -> Unit,
    onBack: (() -> Unit)? = null,
    /** False while a stray swipe or a tap outside would lose what was typed. */
    closesOnTouch: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    AppSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        closesOnTouch = closesOnTouch,
    ) {
        BackHandler(enabled = onBack != null) { onBack?.invoke() }
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(remember(title) { ScrollState(0) })
                .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        ) {
            Text(
                title,
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.semantics { heading() },
            )
            if (body != null) {
                Text(
                    body.visible,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp).spokenAs(body).announcesChanges(),
                )
            }
            Spacer(Modifier.height(12.dp))
            content()
        }
    }
}

/** A sentence with no time in it, which is read aloud as it is written. */
internal fun plain(text: String) = TimedText(text, text)
