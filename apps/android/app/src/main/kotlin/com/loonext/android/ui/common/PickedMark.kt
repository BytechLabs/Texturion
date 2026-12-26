package com.loonext.android.ui.common

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp

/**
 * The start of a row while rows are being picked: a box, filled with a tick when picked. It takes
 * the place and the [size] of what the row shows there, so picking moves nothing.
 */
@Composable
fun PickedMark(isPicked: Boolean, size: Dp, modifier: Modifier = Modifier) {
    Box(modifier.size(size), contentAlignment = Alignment.Center) {
        Checkbox(checked = isPicked, onCheckedChange = null)
    }
}

/** Leaves the space and takes away the rest: a button that steps aside while rows are being picked. */
fun Modifier.stepsAside(isPicking: Boolean): Modifier = if (isPicking) {
    clearAndSetSemantics {}
        .focusProperties { canFocus = false }
        .layout { measurable, constraints ->
            val room = measurable.measure(constraints)
            layout(room.width, room.height) {}
        }
} else {
    this
}

/** What lies behind a row of any list that can be picked from. */
@Composable
fun pickedRowColor(isPicked: Boolean, otherwise: Color = MaterialTheme.colorScheme.surface): Color =
    if (isPicked) MaterialTheme.colorScheme.secondaryContainer else otherwise
