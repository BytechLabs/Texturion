package com.loonext.android.features.tasks

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.SearchField
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

private const val CUSTOMER_SEARCH_DEBOUNCE_MS = 200L

/** Pick one customer by name or number. */
@Composable
internal fun CustomerPickerSheet(
    search: suspend (query: String) -> List<Contact>,
    onPick: (Contact) -> Unit,
    onDismiss: () -> Unit,
) {
    var query by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<Contact>?>(null) }
    val locale = LocalAppLocale.current
    var failure by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(query) {
        if (query.isNotEmpty()) delay(CUSTOMER_SEARCH_DEBOUNCE_MS)
        try {
            found = search(query.trim())
            failure = null
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            failure = cause.userMessage(locale)
        }
    }
    val customers = found.orEmpty()

    AppSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(Modifier.fillMaxWidth()) {
            SearchField(
                value = query,
                onValueChange = { query = it },
                placeholder = t("contactsTasks.searchCustomers"),
                maxLength = 80,
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 8.dp),
            )
            val message = failure ?: t("contactsTasks.noCustomerFound").takeIf { found?.isEmpty() == true }
            if (message != null) {
                Text(
                    message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 14.dp),
                )
            }
            LazyColumn(Modifier.weight(1f, fill = false), contentPadding = PaddingValues(bottom = 16.dp)) {
                items(customers, key = Contact::id) { contact ->
                    Text(
                        customerChoice(contact, customers),
                        style = MaterialTheme.typography.bodyLarge,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(role = Role.Button) { onPick(contact) }
                            .heightIn(min = 48.dp)
                            .padding(horizontal = 20.dp, vertical = 12.dp),
                    )
                }
            }
        }
    }
}

/** The number joins the name only when two customers share it. */
private fun customerChoice(contact: Contact, among: List<Contact>): String {
    val name = contact.name?.ifBlank { null } ?: return formatPhone(contact.phone_e164)
    val shared = among.count { it.name == name } > 1
    return if (shared) "$name, ${formatPhone(contact.phone_e164)}" else name
}
