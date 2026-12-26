package com.loonext.android.ui.common

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.CheckBox
import androidx.compose.material.icons.outlined.CheckBoxOutlineBlank
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat

/**
 * #712: the one renderer for a record's action list, as a menu anchored to the row.
 *
 * It draws exactly what [visible] returns, in that order, with a divider where the
 * group changes and the destructive group last in the error colour. A record with
 * nothing allowed draws nothing at all, so a caller can open it unconditionally.
 *
 * [onSelect] gets the action id and, for an action with choices, the chosen
 * sub-action id. The caller dispatches on the ids in `RecordActions.kt`.
 *
 * [exactTime] is the record's exact time with its zone (#720). A row that opens
 * this menu on long-press cannot also pop the tooltip from the same press, so the
 * time is the menu's first line instead.
 */
@Composable
fun RecordMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    actions: List<RecordAction>,
    onSelect: (actionId: String, subId: String?) -> Unit,
    exactTime: String? = null,
) {
    if (actions.visible().isEmpty()) return
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        RecordMenuItems(actions, onDismiss, onSelect, exactTime)
    }
}

/**
 * What the menu holds, apart from the popup that floats it, so a screenshot can
 * draw the same items without a window of their own.
 */
@Composable
internal fun ColumnScope.RecordMenuItems(
    actions: List<RecordAction>,
    onDismiss: () -> Unit,
    onSelect: (actionId: String, subId: String?) -> Unit,
    exactTime: String? = null,
) {
    val shown = actions.visible()
    var openedId by remember { mutableStateOf<String?>(null) }
    val locale = LocalAppLocale.current
    val opened = shown.firstOrNull { it.id == openedId }
    val pick = { actionId: String, subId: String? ->
        onDismiss()
        onSelect(actionId, subId)
    }
    if (opened != null) {
        DropdownMenuItem(
            text = { Text(t(opened.labelKey), fontWeight = FontWeight.SemiBold) },
            leadingIcon = {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = null, modifier = Modifier.size(IconSize.Default))
            },
            onClick = { openedId = null },
        )
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        opened.inside.forEach { action -> ActionItem(action) { pick(action.id, null) } }
        opened.submenu.forEach { choice ->
            DropdownMenuItem(
                text = { Text(choice.label ?: choice.labelKey?.let { AppStrings.translate(locale, it) } ?: choice.id) },
                trailingIcon = choice.trailing?.let { trailing ->
                    {
                        Text(
                            trailing,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                },
                onClick = { pick(opened.id, choice.id) },
            )
        }
        return
    }

    if (exactTime != null) {
        Text(
            AppStrings.translate(locale, "recordMenu.exactTime", mapOf("time" to exactTime)),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
        )
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    }
    shown.forEachIndexed { index, action ->
        if (index > 0 && shown[index - 1].group != action.group) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        ActionItem(action) { if (action.opens) openedId = action.id else pick(action.id, null) }
    }
}

/** One action of the list. A line with more behind it has an arrow, and the menu shows that in its own place. */
@Composable
private fun ActionItem(action: RecordAction, onClick: () -> Unit) {
    if (action.note) {
        Text(
            t(action.labelKey),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
        )
        return
    }
    DropdownMenuItem(
        text = {
            Text(
                if (action.count == null) t(action.labelKey) else t(action.labelKey, "count" to "${action.count}"),
                color = if (action.destructive) MaterialTheme.colorScheme.error else Color.Unspecified,
            )
        },
        enabled = action.enabled,
        modifier = if (action.checked != null) {
            // A state with no role read "not checked, Done, double-tap to toggle":
            // nothing said it was a check box.
            Modifier.semantics {
                toggleableState = ToggleableState(action.checked)
                role = Role.Checkbox
            }
        } else {
            Modifier
        },
        // #465: a state shows its box in BOTH positions, so an unchecked
        // "Pinned" never reads like a plain verb.
        trailingIcon = when {
            action.opens -> {
                {
                    Icon(
                        Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
            }
            action.checked != null -> {
                {
                    Icon(
                        if (action.checked) Icons.Outlined.CheckBox else Icons.Outlined.CheckBoxOutlineBlank,
                        contentDescription = null,
                        tint = if (action.checked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                        modifier = Modifier.size(IconSize.Default),
                    )
                }
            }
            else -> null
        },
        onClick = onClick,
    )
}

/** The exact time line a record menu leads with, from the record's own ISO instant. */
@Composable
fun rememberExactTime(iso: String?): String? {
    val locale = LocalAppLocale.current
    return remember(iso, locale) {
        iso?.let { TimestampFormat.exact(it, locale) }?.takeIf { it.isNotBlank() }
    }
}
