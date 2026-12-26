package com.loonext.android.features.settings

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.features.compose.MergeFields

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

/** What this message's box shows for the {tokens} it can carry, in the reader's language. */
@Composable
internal fun rememberMessageWords(tokens: List<String>, businessName: String): Map<String, String> {
    val locale = LocalAppLocale.current
    return remember(tokens, businessName, locale) { MergeFields.messageWords(tokens, businessName, locale) }
}

/**
 * A box for a message with {tokens} in it. [value] and [onChange] are the text as it is stored.
 * [label] is for a screen reader: the card already says which message this is.
 */
@Composable
internal fun MessageBox(
    value: String,
    words: Map<String, String>,
    label: String,
    enabled: Boolean,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    note: String? = null,
) {
    OutlinedTextField(
        value = MergeFields.messageInBox(value, words),
        onValueChange = { onChange(MergeFields.messageFromBox(it, value, words)) },
        modifier = modifier.fillMaxWidth().semantics { contentDescription = label },
        minLines = 3,
        enabled = enabled,
        placeholder = { Text(MergeFields.messageInBox(placeholder, words)) },
        supportingText = note?.let { { Text(it) } },
    )
}

/**
 * An automatic message, edited in place. The box starts with the words that go out today, so
 * changing one of them does not mean retyping the rest, and a box left blank goes back to the
 * default.
 */
@Composable
internal fun AutoMessageField(
    value: String,
    label: String,
    defaultText: String,
    maxLength: Int,
    enabled: Boolean,
    onChange: (String) -> Unit,
    words: Map<String, String> = emptyMap(),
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
    MessageBox(
        value = value,
        words = words,
        label = label,
        enabled = enabled,
        onChange = { if (it.length <= maxLength || it.length < value.length) onChange(it) },
        modifier = Modifier.padding(top = 6.dp).onFocusChanged {
            if (it.isFocused) return@onFocusChanged
            onLeave()
            if (value.isBlank()) onChange(defaultText)
        },
        placeholder = defaultText,
        note = notes.takeIf { it.isNotEmpty() }?.joinToString(" "),
    )
}
