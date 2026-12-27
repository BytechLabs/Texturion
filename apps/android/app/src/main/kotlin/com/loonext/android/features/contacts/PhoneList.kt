package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ContactPhone
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.formatPhone

/**
 * The other numbers this customer answers, in the Edit form. The label is free text,
 * because a household labels by person and a business by line. A number added here is
 * matched against every text and call that comes in, so the form says so first.
 *
 * `phone-parity.test.ts` keeps the words the same as the web and iOS lists.
 */
@Composable
internal fun PhoneList(
    phones: List<ContactPhone>,
    onAdd: suspend (label: String?, phone: String) -> Unit,
    onRemove: suspend (String) -> Unit,
    onMakePrimary: suspend (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val work = rememberFormWork()
    var adding by remember { mutableStateOf(false) }
    var draftLabel by remember { mutableStateOf("") }
    var draftPhone by remember { mutableStateOf("") }

    fun stopAdding() {
        adding = false
        draftLabel = ""
        draftPhone = ""
    }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (entry in phones) {
            FormEntry(
                label = entry.label?.ifBlank { null } ?: t("contactsTasks.phoneField"),
                value = formatPhone(entry.phone_e164),
                menuLabel = t("contactsTasks.phoneActions"),
                note = if (entry.opted_out) t("contactsTasks.phoneOptedOut") else null,
                actions = listOf(
                    LineAction(t("contactsTasks.phoneMakeMain")) { work.run { onMakePrimary(entry.id) } },
                    LineAction(
                        t("contactsTasks.phoneRemove", "number" to entry.phone_e164),
                        destructive = true,
                    ) { work.run { onRemove(entry.id) } },
                ),
            )
        }

        if (adding) {
            OutlinedTextField(
                value = draftLabel,
                onValueChange = { draftLabel = it.take(80) },
                label = { Text(t("contactsTasks.labelField")) },
                placeholder = { Text(t("contactsTasks.phoneLabelPlaceholder")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = draftPhone,
                onValueChange = { draftPhone = it.take(32) },
                label = { Text(t("contactsTasks.numberField")) },
                placeholder = { Text(t("contactsTasks.phonePlaceholder")) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                modifier = Modifier.fillMaxWidth(),
            )
            Text(
                t("contactsTasks.phoneMatchNote"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            FormAdding(
                isReady = draftPhone.isNotBlank() && !work.isBusy,
                onAdd = {
                    val phone = draftPhone.trim()
                    val label = draftLabel.trim().ifEmpty { null }
                    work.run(onSaved = ::stopAdding) { onAdd(label, phone) }
                },
                onCancel = ::stopAdding,
            )
        } else {
            FormAddButton(t("contactsTasks.phoneAddAnother")) { adding = true }
        }
        FormError(work)
    }
}
