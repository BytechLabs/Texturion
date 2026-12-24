package com.loonext.android.features.tasks

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ContactSummary
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.SearchField
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

private const val CONTACT_SEARCH_DEBOUNCE_MS = 200L

/** Pick one customer by name or number; a null pick means nobody. */
@Composable
internal fun ContactPickerSheet(
    repo: ReferenceRepository,
    companyId: String,
    onPick: (ContactSummary?) -> Unit,
    onDismiss: () -> Unit,
) {
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<ContactSummary>>(emptyList()) }
    LaunchedEffect(query) {
        if (query.isBlank()) {
            results = emptyList()
            return@LaunchedEffect
        }
        delay(CONTACT_SEARCH_DEBOUNCE_MS)
        try {
            results = repo.search(companyId, query, 10).contacts.map {
                ContactSummary(id = it.id, name = it.name, phone_e164 = it.phone_e164)
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            results = emptyList()
        }
    }
    AppSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp)) {
            Text(t("taskViews.pickCustomer"), style = MaterialTheme.typography.titleMedium)
            SearchField(
                value = query,
                onValueChange = { query = it },
                placeholder = t("taskViews.searchCustomers"),
                maxLength = 80,
                modifier = Modifier.padding(vertical = 10.dp),
            )
            Column(Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState())) {
                TextButton(onClick = { onPick(null) }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(t("taskViews.noCustomer"))
                }
                results.forEach { contact ->
                    Text(
                        contact.name?.ifBlank { null } ?: contact.phone_e164,
                        style = MaterialTheme.typography.bodyMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .clickable(role = Role.Button) { onPick(contact) }
                            .padding(vertical = 14.dp),
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}
