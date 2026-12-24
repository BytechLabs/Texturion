package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private const val NAME_MAX = 40

/** Names a lead source in place, wherever the list of them is. */
@Composable
fun LeadSourceNameForm(
    submitLabel: String,
    onSubmit: suspend (String) -> Unit,
    onClose: () -> Unit,
    initialName: String = "",
) {
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    val focus = remember { FocusRequester() }
    // Starts with the cursor after the name, which is where a rename types.
    var name by remember { mutableStateOf(TextFieldValue(initialName, TextRange(initialName.length))) }
    var isSaving by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val canSubmit = !isSaving && name.text.isNotBlank()

    fun submit() {
        isSaving = true
        problem = null
        coroutines.launch {
            try {
                onSubmit(name.text.trim())
                onClose()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                problem = cause.userMessage(locale)
                isSaving = false
            }
        }
    }

    LaunchedEffect(Unit) { focus.requestFocus() }

    Column(Modifier.fillMaxWidth()) {
        OutlinedTextField(
            value = name,
            onValueChange = { if (it.text.length <= NAME_MAX) name = it },
            label = { Text(t("settings.leadSourceNameLabel")) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                imeAction = ImeAction.Done,
            ),
            keyboardActions = KeyboardActions(onDone = { if (canSubmit) submit() }),
            modifier = Modifier.fillMaxWidth().focusRequester(focus),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            SecondaryButton(onClick = ::submit, enabled = canSubmit, compact = true) { Text(submitLabel) }
            SecondaryButton(onClick = onClose, compact = true) { Text(t("common.cancel")) }
        }
        problem?.let { InlineError(it) }
    }
}
