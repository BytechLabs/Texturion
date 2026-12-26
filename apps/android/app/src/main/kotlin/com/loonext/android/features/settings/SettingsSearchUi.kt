package com.loonext.android.features.settings

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider

/** #719: the longest search a person is offered a field for. */
internal const val SETTINGS_SEARCH_MAX = 60

/** The section a setting is in, or that section's group when the setting has the section's own name. */
internal fun settingPlace(label: String, section: String, group: String): String? =
    listOf(section, group).firstOrNull { !it.equals(label, ignoreCase = true) }

/**
 * What the search found: each setting with where it lives.
 * A tap opens the section scrolled to the setting.
 */
@Composable
internal fun SettingsSearchResults(
    query: String,
    role: String?,
    onOpen: (SettingsSection, anchor: String) -> Unit,
) {
    val locale = LocalAppLocale.current
    val results = searchPhoneSettings(query, locale, role)
    if (results.isEmpty()) {
        Text(
            t("settingsMore.searchEmpty", "query" to query.trim()),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 4.dp, vertical = 8.dp),
        )
        return
    }
    PaperCard(Modifier.fillMaxWidth()) {
        results.forEachIndexed { index, result ->
            if (index > 0) RowDivider()
            ItemRow(
                title = result.label,
                modifier = Modifier.padding(horizontal = 15.dp),
                detail = settingPlace(result.label, t(result.section.titleKey), t(result.group.titleKey))
                    ?.let(::plain),
                onOpen = { onOpen(result.section, result.entry.anchor) },
            )
        }
    }
}
