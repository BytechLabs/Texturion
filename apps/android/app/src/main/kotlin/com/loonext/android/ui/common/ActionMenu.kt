package com.loonext.android.ui.common

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** Something to do about one line of a list. */
class LineAction(
    val label: String,
    /** What it says under a button that already says the rest, such as "Cash". */
    val short: String = label,
    val destructive: Boolean = false,
    val onSelect: () -> Unit,
)

/** After the words of a button that opens a menu. */
@Composable
fun MenuArrow(modifier: Modifier = Modifier) {
    Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = null, modifier = modifier.size(IconSize.Small))
}

/** What can be done with one line or one row, as a menu. */
@Composable
fun ActionMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    actions: List<LineAction>,
    /** Over the actions, when choosing one of them does it at once. */
    heading: String? = null,
    /** To read before the actions. Not to press. */
    facts: (@Composable () -> Unit)? = null,
    /** Something else to do, which the heading doesn't speak of. */
    instead: LineAction? = null,
    label: (LineAction) -> String = { it.label },
) {
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        heading?.let {
            Text(it, Modifier.padding(horizontal = 12.dp), style = MaterialTheme.typography.titleSmall)
        }
        facts?.let {
            it()
            if (actions.isNotEmpty()) HorizontalDivider(Modifier.padding(vertical = 8.dp), color = MaterialTheme.colorScheme.outlineVariant)
        }
        actions.forEach { ActionItem(it, label(it), onDismiss) }
        if (instead != null) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ActionItem(instead, instead.label, onDismiss)
        }
    }
}

@Composable
private fun ActionItem(action: LineAction, label: String, onDismiss: () -> Unit) = DropdownMenuItem(
    text = { Text(label, color = if (action.destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface) },
    onClick = {
        onDismiss()
        action.onSelect()
    },
)
