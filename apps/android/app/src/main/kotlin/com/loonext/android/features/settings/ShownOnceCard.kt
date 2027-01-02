package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.common.ButtonRow
import com.loonext.android.ui.common.SecondaryButton

/**
 * A key the server can never show again. It stays on the page until the person says they saved
 * it: a snackbar would be gone before they reached the other app. It scrolls into view, because
 * what made it can be a long list away.
 */
@Composable
internal fun ShownOnceCard(
    title: String,
    body: String,
    secret: String,
    copyLabel: String,
    copiedLabel: String,
    doneLabel: String,
    onDone: () -> Unit,
) {
    val clipboard = LocalClipboardManager.current
    var isCopied by remember { mutableStateOf(false) }
    val inView = remember { BringIntoViewRequester() }
    LaunchedEffect(secret) { inView.bringIntoView() }
    SettingsCard(title = title, modifier = Modifier.bringIntoViewRequester(inView)) {
        Text(
            body,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            secret,
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
            modifier = Modifier.padding(vertical = 12.dp),
        )
        ButtonRow {
            Button(onClick = {
                clipboard.setText(AnnotatedString(secret))
                isCopied = true
            }) {
                Text(if (isCopied) copiedLabel else copyLabel)
            }
            SecondaryButton(onClick = onDone) { Text(doneLabel) }
        }
    }
}
