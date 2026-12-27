package com.loonext.android.features.contacts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ContactAddress
import com.loonext.android.ui.common.LineAction

/**
 * The other places this customer is, in the Edit form. The main one says so, because
 * which address the van goes to is what somebody looks for here.
 *
 * `address-parity.test.ts` keeps the words the same as the web and iOS lists.
 */
@Composable
internal fun AddressList(
    addresses: List<ContactAddress>,
    onAdd: suspend (label: String?, address: String) -> Unit,
    onMakePrimary: suspend (String) -> Unit,
    onRemove: suspend (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val work = rememberFormWork()
    var adding by remember { mutableStateOf(false) }
    var draftLabel by remember { mutableStateOf("") }
    var draftAddress by remember { mutableStateOf("") }

    fun stopAdding() {
        adding = false
        draftLabel = ""
        draftAddress = ""
    }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        for (entry in addresses) {
            FormEntry(
                label = entry.label?.ifBlank { null } ?: t("contactsTasks.address"),
                value = entry.address,
                menuLabel = t("contactsTasks.addressActions"),
                note = if (entry.is_primary) t("contactsTasks.addressPrimary") else null,
                actions = listOfNotNull(
                    if (entry.is_primary) {
                        null
                    } else {
                        LineAction(t("contactsTasks.addressMakePrimary")) { work.run { onMakePrimary(entry.id) } }
                    },
                    LineAction(
                        t("contactsTasks.removeNamed", "name" to entry.address),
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
                placeholder = { Text(t("contactsTasks.addressLabelPlaceholder")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = draftAddress,
                onValueChange = { draftAddress = it.take(CONTACT_ADDRESS_MAX) },
                label = { Text(t("contactsTasks.address")) },
                placeholder = { Text(t("contactsTasks.addressPlaceholder")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            FormAdding(
                isReady = draftAddress.isNotBlank() && !work.isBusy,
                onAdd = {
                    val address = draftAddress.trim()
                    val label = draftLabel.trim().ifEmpty { null }
                    work.run(onSaved = ::stopAdding) { onAdd(label, address) }
                },
                onCancel = ::stopAdding,
            )
        } else {
            FormAddButton(t("contactsTasks.addressAddAnother")) { adding = true }
        }
        FormError(work)
    }
}
