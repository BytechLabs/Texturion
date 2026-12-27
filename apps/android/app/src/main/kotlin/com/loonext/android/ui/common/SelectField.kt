package com.loonext.android.ui.common

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.t

/**
 * One choice in a [SelectField]. [description] is one line under the label in the
 * open list only: the closed field shows the label and nothing else.
 */
data class SelectOption<T>(
    val value: T,
    val label: String,
    val description: String? = null,
    val enabled: Boolean = true,
    val copyValue: String? = null,
)

/** Something to do from the same menu, under the choices. */
class SelectAction(val label: String, val description: String? = null, val onSelect: () -> Unit)

/**
 * #746: the one simple select, for a short list of single choices. The closed
 * field is an outline button holding the chosen label and a chevron; the open
 * list is a menu with an optional description under each label and a check on
 * the chosen one. [selected] that is not in [options] shows [placeholder].
 *
 * A long list found by typing (time zones, countries, teammates) is
 * [SearchablePicker]; a few options with consequences each are [ChoiceCards].
 * `SelectFieldGuardTest` fails on a hand-built dropdown elsewhere. The web twin
 * is `apps/web/src/components/ui/simple-select.tsx`.
 *
 * [label] is the question the field answers, spoken with the answer
 * ("Role: Member") for a screen reader.
 * [triggerIcon] uses a paper button for choices in a screen header.
 * [quiet] is the words and the arrow alone, for a list with one on every row.
 */
@Composable
fun <T> SelectField(
    options: List<SelectOption<T>>,
    selected: T?,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    placeholder: String = "",
    label: String? = null,
    fillWidth: Boolean = false,
    triggerIcon: ImageVector? = null,
    quiet: Boolean = false,
    action: SelectAction? = null,
) {
    var open by remember { mutableStateOf(false) }
    val chosen = options.firstOrNull { it.value == selected }
    val text = chosen?.label ?: placeholder
    Box(modifier) {
        if (triggerIcon != null) {
            PaperIconButton(
                icon = triggerIcon,
                contentDescription = if (label == null) text else "$label: $text",
                enabled = enabled,
                onClick = { open = true },
            )
        } else if (quiet) {
            QuietTrigger(text, label, enabled) { open = true }
        } else {
            SelectTrigger(
                text = text,
                label = label,
                enabled = enabled,
                fillWidth = fillWidth,
                copyValue = chosen?.copyValue?.takeIf { enabled },
                onClick = { open = true },
            )
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { option ->
                val choose = {
                    open = false
                    if (option.value != selected) onSelect(option.value)
                }
                DropdownMenuItem(
                    text = {
                        MenuText(
                            option.label,
                            option.description,
                            Modifier.copyPhoneNumberOnHold(option.copyValue?.takeIf { option.enabled }, choose),
                        )
                    },
                    trailingIcon = if (option.value == selected) {
                        {
                            Icon(
                                Icons.Outlined.Check,
                                contentDescription = t("contactsTasks.selected"),
                                modifier = Modifier.size(IconSize.Default),
                            )
                        }
                    } else {
                        null
                    },
                    enabled = option.enabled,
                    modifier = Modifier.heightIn(min = 48.dp),
                    onClick = choose,
                )
            }
            if (action != null) {
                HorizontalDivider()
                DropdownMenuItem(
                    text = { MenuText(action.label, action.description) },
                    modifier = Modifier.heightIn(min = 48.dp),
                    onClick = {
                        open = false
                        action.onSelect()
                    },
                )
            }
        }
    }
}

@Composable
private fun MenuText(label: String, description: String?, labelModifier: Modifier = Modifier) {
    Column {
        Text(label, modifier = labelModifier)
        if (description != null) {
            Text(description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun QuietTrigger(text: String, label: String?, enabled: Boolean, onClick: () -> Unit) {
    val ink = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier
            .clip(MaterialTheme.shapes.small)
            .clickable(enabled = enabled, onClick = onClick)
            .semantics(mergeDescendants = true) {
                role = Role.DropdownList
                if (label != null) contentDescription = "$label: $text"
            }
            .heightIn(min = 48.dp)
            .padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(text, style = MaterialTheme.typography.bodyMedium, color = ink)
        Icon(Icons.Outlined.ExpandMore, contentDescription = null, tint = ink, modifier = Modifier.size(IconSize.Default))
    }
}

/** The closed field both [SelectField] and [SearchablePicker] draw, so they read as one control. */
@Composable
internal fun SelectTrigger(
    text: String,
    label: String?,
    enabled: Boolean,
    fillWidth: Boolean,
    copyValue: String? = null,
    /** Pressing it goes to where this is changed, and opens no list. */
    goesElsewhere: Boolean = false,
    onClick: () -> Unit,
) {
    SecondaryButton(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier
            .heightIn(min = 48.dp)
            .then(if (fillWidth) Modifier.fillMaxWidth() else Modifier)
            .semantics {
                role = if (goesElsewhere) Role.Button else Role.DropdownList
                if (label != null) contentDescription = "$label: $text"
            },
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text,
                // A second line, so large text in French is not cut off.
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = fillWidth).copyPhoneNumberOnHold(copyValue, onClick),
            )
            Spacer(Modifier.width(8.dp))
            Icon(
                if (goesElsewhere) Icons.AutoMirrored.Outlined.KeyboardArrowRight else Icons.Outlined.ExpandMore,
                contentDescription = null,
                modifier = Modifier.size(IconSize.Default),
            )
        }
    }
}
