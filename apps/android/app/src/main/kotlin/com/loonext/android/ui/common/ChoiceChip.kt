package com.loonext.android.ui.common

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp

/**
 * #726: one option in a row of choices.
 *
 * A chosen chip is filled and carries a check; an unchosen one looks like any
 * other [SecondaryButton], so a single option is never mistaken for the answer.
 * The one chip every single-choice row on the phone uses: language, lead
 * source, work phase, the photo tool, contact filters.
 */
@Composable
fun ChoiceChip(
    label: String,
    chosen: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    /** A sign after the words, said as [markDescription]. */
    mark: ImageVector? = null,
    markDescription: String? = null,
) {
    FilterChip(
        selected = chosen,
        onClick = onClick,
        enabled = enabled,
        modifier = modifier,
        label = { Text(label) },
        leadingIcon = if (chosen) {
            {
                Icon(
                    Icons.Outlined.Check,
                    contentDescription = null,
                    modifier = Modifier.size(FilterChipDefaults.IconSize),
                )
            }
        } else {
            null
        },
        trailingIcon = mark?.let { { Icon(it, contentDescription = markDescription, modifier = Modifier.size(FilterChipDefaults.IconSize)) } },
        shape = CircleShape,
        border = null,
        colors = FilterChipDefaults.filterChipColors(
            containerColor = MaterialTheme.colorScheme.onSurface.copy(alpha = BUTTON_FILL_ALPHA),
            labelColor = MaterialTheme.colorScheme.onSurface,
            selectedContainerColor = MaterialTheme.colorScheme.primary,
            selectedLabelColor = MaterialTheme.colorScheme.onPrimary,
            selectedLeadingIconColor = MaterialTheme.colorScheme.onPrimary,
            selectedTrailingIconColor = MaterialTheme.colorScheme.onPrimary,
        ),
    )
}

/** A chip among choices that adds something instead of choosing it. */
@Composable
fun AddChip(label: String, onClick: () -> Unit, enabled: Boolean = true) {
    SecondaryButton(onClick = onClick, enabled = enabled, compact = true) {
        Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(IconSize.Small))
        Spacer(Modifier.width(6.dp))
        Text(label)
    }
}
