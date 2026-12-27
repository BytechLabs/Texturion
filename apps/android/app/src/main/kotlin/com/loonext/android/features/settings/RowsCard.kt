package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.common.PaperCard

/** One card of rows with a line between them. A null row is left out, and with none there is no card. */
@Composable
internal fun RowsCard(vararg rows: (@Composable () -> Unit)?) {
    val shown = rows.filterNotNull()
    if (shown.isEmpty()) return
    PaperCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
            shown.forEachIndexed { index, row ->
                if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                row()
            }
        }
    }
}
