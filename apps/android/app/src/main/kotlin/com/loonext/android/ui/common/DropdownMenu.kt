package com.loonext.android.ui.common

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.theme.isDarkTheme
import androidx.compose.material3.DropdownMenu as MaterialMenu

/**
 * Material's menu, with an edge of its own. Material draws it in the grey of an
 * opened list, where "Paid in cash" read as part of the next customer's row.
 */
@Composable
fun DropdownMenu(
    expanded: Boolean,
    onDismissRequest: () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    MaterialMenu(
        expanded = expanded,
        onDismissRequest = onDismissRequest,
        modifier = modifier,
        containerColor = if (isDarkTheme()) colors.surfaceContainerHigh else colors.surface,
        border = BorderStroke(1.dp, colors.outline),
        content = content,
    )
}
