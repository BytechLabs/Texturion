package com.loonext.android.features.settings

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t

/** What to store for an automatic message: null while it is blank or still the default. */
internal fun customMessage(draft: String, defaultText: String): String? =
    draft.trim().takeUnless { it.isEmpty() || it == defaultText.trim() }

/**
 * The words an automatic message goes back to, in the workspace's language.
 *
 * The server names them while they are what it sends. The app's own copy stands in once the
 * owner's words have replaced them.
 */
internal fun defaultMessage(
    locale: String,
    key: String,
    custom: String?,
    effective: String?,
): String = effective?.takeIf { custom.isNullOrBlank() && it.isNotBlank() }
    ?: AppStrings.translate(locale, key)

/**
 * An automatic message, edited in place. The box starts with the words that go out today, so
 * changing one of them does not mean retyping the rest, and a box left blank goes back to the
 * default.
 */
@Composable
internal fun AutoMessageField(
    value: String,
    defaultText: String,
    maxLength: Int,
    enabled: Boolean,
    onChange: (String) -> Unit,
    hint: String? = null,
    /** Follows the hint, such as whether an autosave went through. */
    status: String? = null,
    onLeave: () -> Unit = {},
) {
    val isCustom = customMessage(value, defaultText) != null
    val notes = listOfNotNull(
        hint,
        if (isCustom) t("settings.autoMessageClear") else null,
        status,
    )
    OutlinedTextField(
        value = value,
        onValueChange = { if (it.length <= maxLength) onChange(it) },
        modifier = Modifier
            .fillMaxWidth()
            .onFocusChanged {
                if (it.isFocused) return@onFocusChanged
                onLeave()
                if (value.isBlank()) onChange(defaultText)
            }
            .padding(top = 6.dp),
        minLines = 3,
        enabled = enabled,
        placeholder = { Text(defaultText) },
        supportingText = if (notes.isEmpty()) null else ({ Text(notes.joinToString(" ")) }),
    )
}
