package com.loonext.android.ui.common

import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable

/** Something to do about one line of a list. */
class LineAction(
    val label: String,
    val destructive: Boolean = false,
    val onSelect: () -> Unit,
)

/** What can be done with one line or one row, as a menu. */
@Composable
fun ActionMenu(expanded: Boolean, onDismiss: () -> Unit, actions: List<LineAction>) {
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        actions.forEach { action ->
            DropdownMenuItem(
                text = {
                    Text(
                        action.label,
                        color = if (action.destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                    )
                },
                onClick = {
                    onDismiss()
                    action.onSelect()
                },
            )
        }
    }
}
