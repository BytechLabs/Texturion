package com.loonext.android.ui.common

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/** How strongly a button is filled with its label's own colour. */
internal const val BUTTON_FILL_ALPHA = 0.1f
private const val DISABLED_ALPHA = 0.4f
internal val COMPACT_HEIGHT = 32.dp
internal val COMPACT_PADDING = PaddingValues(horizontal = 12.dp, vertical = 6.dp)

/**
 * The button for everything but a view's one main action, drawn like the iPhone's: a wash of
 * the label's own [color], so it shows on a card, a sheet and the page.
 */
@Composable
fun SecondaryButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = MaterialTheme.colorScheme.onSurface,
    /** The small size, for a row in a list or an action beside text. The touch area stays 48dp. */
    compact: Boolean = false,
    shape: Shape = ButtonDefaults.filledTonalShape,
    contentPadding: PaddingValues = if (compact) COMPACT_PADDING else ButtonDefaults.ContentPadding,
    content: @Composable RowScope.() -> Unit,
) {
    FilledTonalButton(
        onClick = onClick,
        modifier = if (compact) {
            modifier.touchTarget().defaultMinSize(minWidth = COMPACT_HEIGHT, minHeight = COMPACT_HEIGHT)
        } else {
            modifier
        },
        enabled = enabled,
        shape = shape,
        colors = ButtonDefaults.filledTonalButtonColors(
            containerColor = color.copy(alpha = BUTTON_FILL_ALPHA),
            contentColor = color,
            disabledContainerColor = color.copy(alpha = BUTTON_FILL_ALPHA * DISABLED_ALPHA),
            disabledContentColor = color.copy(alpha = DISABLED_ALPHA),
        ),
        elevation = null,
        contentPadding = contentPadding,
    ) {
        // A label that needs two lines stays in the middle.
        ProvideTextStyle(TextStyle(textAlign = TextAlign.Center)) { content() }
    }
}
