package com.loonext.android.ui.common

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/**
 * One thing in a list: who it is, a line about it, one figure and one state.
 * There is no slot for a button. Pressing the row opens what can be done with the
 * thing, so a list never repeats the same actions on every line. A row with nothing
 * to open leaves out [onOpen] and draws no arrow. One that unfolds what is under it says in
 * [isExpanded] whether that shows now. One that leaves the app sets [isExternal]. A row about a phone number passes it as [copyValue],
 * so holding the row copies it. With large text the figure stands under the name, which would
 * otherwise be squeezed to a few letters on each line.
 */
@Composable
fun ItemRow(
    title: String,
    modifier: Modifier = Modifier,
    copyValue: String? = null,
    detail: TimedText? = null,
    detailLines: Int = 2,
    value: String? = null,
    /** What a screen reader says for a [value] that is a compact time. */
    valueSpoken: String? = null,
    enabled: Boolean = true,
    leading: (@Composable () -> Unit)? = null,
    state: (@Composable () -> Unit)? = null,
    isExpanded: Boolean? = null,
    isExternal: Boolean = false,
    onOpen: (() -> Unit)? = null,
) {
    val pressable = when {
        enabled && !copyValue.isNullOrBlank() -> modifier.copyPhoneNumberOnHold(copyValue, onOpen)
            .semantics { if (onOpen != null) role = Role.Button }
        onOpen != null -> modifier.clickable(enabled = enabled, role = Role.Button, onClick = onOpen)
            .semantics {
                when (isExpanded) {
                    true -> collapse { onOpen(); true }
                    false -> expand { onOpen(); true }
                    null -> Unit
                }
            }
        else -> modifier
    }
    val largeText = isLargeText()
    Row(
        pressable.fillMaxWidth().heightIn(min = 48.dp).padding(vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        leading?.invoke()
        Column(Modifier.weight(1f)) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(title, style = MaterialTheme.typography.bodyLarge)
                state?.invoke()
            }
            if (detail != null) {
                Text(
                    detail.visible,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = detailLines,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.spokenAs(detail),
                )
            }
            if (value != null && largeText) {
                RowValue(value, valueSpoken, MaterialTheme.typography.bodySmall, MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (value != null && !largeText) RowValue(value, valueSpoken, MaterialTheme.typography.bodyLarge)
        if (onOpen != null) {
            val turn by animateFloatAsState(if (isExpanded == true) 180f else 0f)
            Icon(
                when {
                    isExternal -> Icons.AutoMirrored.Outlined.OpenInNew
                    isExpanded == null -> Icons.AutoMirrored.Outlined.KeyboardArrowRight
                    else -> Icons.Outlined.ExpandMore
                },
                contentDescription = null,
                tint = MaterialTheme.colorScheme.outline,
                modifier = Modifier.size(IconSize.Default).rotate(turn),
            )
        }
    }
}

@Composable
private fun RowValue(value: String, spoken: String?, style: TextStyle, color: Color = Color.Unspecified) = Text(
    value,
    style = style,
    color = color,
    modifier = Modifier.spokenAs(TimedText(value, spoken ?: value)),
)
