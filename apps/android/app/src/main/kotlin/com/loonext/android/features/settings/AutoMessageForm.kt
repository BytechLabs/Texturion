package com.loonext.android.features.settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.features.tasks.TaskNotice
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.rememberDebouncedTextSave
import com.loonext.android.ui.common.userMessage
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/**
 * An automatic message that saves as it is typed.
 *
 * [content] is anything to say about the message as it is being typed.
 */
@Composable
internal fun AutoMessageForm(
    scope: SettingsScope,
    settingKey: String,
    label: String,
    /** The owner's own words, or null while the default goes out. */
    saved: String?,
    defaultText: String,
    onCompanyUpdated: (CompanyView) -> Unit,
    words: Map<String, String> = emptyMap(),
    hint: String? = null,
    content: @Composable (message: String) -> Unit = {},
) {
    val locale = LocalAppLocale.current
    var draft by remember(scope.companyId) { mutableStateOf(saved ?: defaultText) }
    // Null until something is typed, then whether it went through.
    var isSaved by remember { mutableStateOf<Boolean?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val lost = t("contactsTasks.saveFailed")

    // Saved as "" while the default is in effect, whatever the box shows.
    val autosave = rememberDebouncedTextSave(
        scope.companyId,
        scope.graph.appScope,
        saved.orEmpty(),
        onLost = { scope.graph.taskNotices.tryEmit(TaskNotice(lost)) },
    ) { words, _ ->
        isSaved = false
        try {
            val patch = buildJsonObject { put(settingKey, JsonPrimitive(words.ifEmpty { null })) }
            val updated = scope.repo.updateCompany(scope.companyId, patch)
            error = null
            isSaved = true
            onCompanyUpdated(updated)
            true
        } catch (cause: Exception) {
            isSaved = null
            error = cause.userMessage(locale)
            false
        }
    }
    LaunchedEffect(saved, autosave) {
        val accepted = autosave.acceptServerValue(saved.orEmpty())
        // A box the owner has just cleared stays clear until they leave it.
        if (accepted && saved != customMessage(draft, defaultText)) draft = saved ?: defaultText
    }

    AutoMessageField(
        value = draft,
        label = label,
        words = words,
        defaultText = defaultText,
        maxLength = 1000,
        enabled = SettingsRoleGate.canEditWorkspace(scope.role),
        onChange = {
            draft = it
            isSaved = null
            autosave.schedule(customMessage(it, defaultText).orEmpty())
        },
        hint = hint,
        status = when (isSaved) {
            false -> t("common.saving")
            true -> t("common.saved")
            null -> null
        },
        onLeave = autosave::flush,
    )
    InlineError(error)
    // Shut, the card would take the words that didn't get through with it.
    KeepsCardOpen(error != null)
    content(customMessage(draft, defaultText) ?: defaultText)
}
