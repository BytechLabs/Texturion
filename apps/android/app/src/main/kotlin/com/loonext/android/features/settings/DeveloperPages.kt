package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.SecondaryButton

/** The page's margin, for what sits between the cards. */
internal val DeveloperPageMargin = Modifier.padding(horizontal = 16.dp)

/** What the page is for, and the public page that tells a developer how it works. */
@Composable
internal fun DeveloperIntro(text: String) {
    val context = LocalContext.current
    val page = t("webhooks.developerGuidePage")
    Column(DeveloperPageMargin) {
        ReadOnlyLine(text)
        LinkButton(onClick = { openExternal(context, page) }) { Text(t("webhooks.developerGuide")) }
    }
}

/** A page's way to add another, and why it can't when [limit] is reached. */
@Composable
internal fun AddAnotherButton(label: String, limit: String?, onClick: () -> Unit) {
    SecondaryButton(onClick = onClick, modifier = DeveloperPageMargin, enabled = limit == null) { Text(label) }
    if (limit != null) ReadOnlyLine(limit, DeveloperPageMargin)
}

@Composable
internal fun CheckRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .toggleable(checked, role = Role.Checkbox, onValueChange = onCheckedChange)
            .heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Checkbox(checked = checked, onCheckedChange = null)
        Text(label, style = MaterialTheme.typography.bodyMedium)
    }
}
