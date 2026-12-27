package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.SelectField
import com.loonext.android.core.contacts.ContactFields
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ContactFieldDef

/**
 * What this workspace needs to know about a customer, in the Edit form. Every field it
 * defined is here, answered or not, and one saves when it is left.
 *
 * `custom-fields-parity.test.ts` keeps the words the same as the web and iOS forms.
 */
@Composable
internal fun CustomFields(
    defs: List<ContactFieldDef>,
    values: Map<String, String>,
    /** Called with every answer, because the server keeps exactly what it is given. */
    onCommit: suspend (Map<String, String>) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (defs.isEmpty()) return

    val work = rememberFormWork()
    // Kept apart from [values], so one answer being saved never takes back another being typed.
    var drafts by remember { mutableStateOf(emptyMap<String, String>()) }
    var sent by remember { mutableStateOf(emptyMap<String, String>()) }
    var errors by remember(defs) { mutableStateOf(mapOf<String, String>()) }
    val saved by rememberUpdatedState(values)

    fun commit(def: ContactFieldDef, next: String) {
        if (next == (sent[def.key] ?: saved[def.key] ?: "")) return
        val reason = ContactFields.valueError(def.kind, def.options, def.label, next)
        if (reason != null) {
            errors = errors + (def.key to reason)
            return
        }
        errors = errors - def.key
        sent = sent + (def.key to next)
        work.run {
            try {
                onCommit(saved + sent)
            } catch (cause: Exception) {
                sent = sent - def.key
                throw cause
            }
        }
    }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        for (def in defs) {
            val value = drafts[def.key] ?: values[def.key] ?: ""
            when (def.kind) {
                "checkbox" -> Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(def.label, style = MaterialTheme.typography.bodyMedium)
                        // Nobody having asked isn't the same as a no, and the switch can't show it.
                        if (value.isEmpty()) FormLabel(t("contactsTasks.notAsked"))
                    }
                    Switch(
                        checked = value == "yes",
                        onCheckedChange = { on ->
                            val next = if (on) "yes" else "no"
                            drafts = drafts + (def.key to next)
                            commit(def, next)
                        },
                        modifier = Modifier.semantics { contentDescription = def.label },
                    )
                }

                "select" -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    FormLabel(def.label)
                    SelectField(
                        // A list of only real values would keep the first mis-tap for good.
                        options = listOf(SelectOption("", t("contactsTasks.notSet"))) +
                            def.options.orEmpty().map { SelectOption(it, it) },
                        selected = value,
                        label = def.label,
                        fillWidth = true,
                        onSelect = { next ->
                            drafts = drafts + (def.key to next)
                            commit(def, next)
                        },
                    )
                }

                else -> OutlinedTextField(
                    value = value,
                    onValueChange = { drafts = drafts + (def.key to it) },
                    label = { Text(def.label) },
                    isError = errors.containsKey(def.key),
                    supportingText = errors[def.key]?.let { { Text(it) } },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .onFocusChanged { state -> if (!state.hasFocus) drafts[def.key]?.let { commit(def, it) } },
                )
            }
        }
        FormError(work)
    }
}

/** An answer as it is read: a switch's is a word. Null when nobody has given one. */
internal fun customFieldAnswer(def: ContactFieldDef, value: String?, locale: String?): String? = when {
    value.isNullOrBlank() -> null
    def.kind != "checkbox" -> value
    else -> AppStrings.translate(locale, if (value == "yes") "contactsTasks.yes" else "contactsTasks.no")
}
