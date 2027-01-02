package com.loonext.android.features.thread

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Message
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private const val NOTE_MAX_LENGTH = 4_096

/** Changes the words of a note. */
@Composable
internal fun EditNoteSheet(note: Message, save: suspend (String) -> Unit, onDismiss: () -> Unit) = EditWordsSheet(
    title = t("recordMenu.editNote"), was = note.body, mayBeEmpty = note.attachments.isNotEmpty(), save = save, onDismiss = onDismiss,
)

/** What was typed stays when a save fails. */
@Composable
internal fun EditWordsSheet(
    title: String,
    was: String,
    save: suspend (String) -> Unit,
    onDismiss: () -> Unit,
    mayBeEmpty: Boolean = false,
    maxLength: Int = NOTE_MAX_LENGTH,
) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    var draft by rememberSaveable(was) { mutableStateOf(was) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val words = draft.trim()

    AppSheet(onDismissRequest = { if (!saving) onDismiss() }, closesOnTouch = words == was) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.asHeading())
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(maxLength) },
                minLines = 3,
                maxLines = 8,
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = title },
            )
            InlineError(error)
            Button(
                onClick = {
                    if (words == was) {
                        onDismiss()
                        return@Button
                    }
                    saving = true
                    error = null
                    scope.launch {
                        try {
                            save(words)
                            onDismiss()
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (cause: Exception) {
                            error = cause.userMessage(locale)
                        } finally {
                            saving = false
                        }
                    }
                },
                enabled = !saving && (words.isNotEmpty() || mayBeEmpty),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text(t(if (saving) "common.saving" else "common.save")) }
        }
    }
}
