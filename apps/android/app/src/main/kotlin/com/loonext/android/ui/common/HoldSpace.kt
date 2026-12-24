package com.loonext.android.ui.common

import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.clearAndSetSemantics

/**
 * While [isHeld], the content takes its space without being drawn, pressed or read out, so
 * nothing below it moves when it appears.
 */
fun Modifier.holdSpace(isHeld: Boolean): Modifier = if (!isHeld) {
    this
} else {
    clearAndSetSemantics {}.layout { measurable, constraints ->
        val content = measurable.measure(constraints)
        layout(content.width, content.height) {}
    }
}
