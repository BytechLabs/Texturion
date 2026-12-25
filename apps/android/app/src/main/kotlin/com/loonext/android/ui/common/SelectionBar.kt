package com.loonext.android.ui.common

import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loonext.android.features.shell.LocalShellPageActive

/** Whether a tab has a bar at its foot. The shell draws its fade and main action over that spot. */
class ShellFoot {
    var isTaken by mutableStateOf(false)
}

val LocalShellFoot = compositionLocalOf { ShellFoot() }

/**
 * What can be done to the picked rows of a list. It lies over the foot of the list, so picking the
 * first row moves nothing. [onHeight] is the room to leave under the last row and any message; it
 * goes back to zero with the bar.
 */
@Composable
fun BoxScope.SelectionBar(
    onHeight: (Dp) -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val density = LocalDensity.current
    val canvas = MaterialTheme.colorScheme.background
    val report by rememberUpdatedState(onHeight)
    val foot = LocalShellFoot.current
    val isOnScreen = LocalShellPageActive.current
    DisposableEffect(foot, isOnScreen) {
        if (isOnScreen) foot.isTaken = true
        onDispose { if (isOnScreen) foot.isTaken = false }
    }
    DisposableEffect(Unit) { onDispose { report(0.dp) } }
    Surface(
        color = MaterialTheme.colorScheme.secondaryContainer,
        shape = RoundedCornerShape(22.dp),
        shadowElevation = 6.dp,
        modifier = modifier
            .align(Alignment.BottomCenter)
            .onSizeChanged { report(with(density) { it.height.toDp() }) }
            // No slivers of rows between the bar and what is under it.
            .drawBehind { drawRect(canvas, topLeft = Offset(0f, size.height / 2)) }
            .padding(vertical = 8.dp)
            // Read before the list, which can be long.
            .semantics {
                isTraversalGroup = true
                traversalIndex = -1f
            },
    ) {
        Column(
            Modifier.fillMaxWidth().cappedAtLargeText().padding(horizontal = 12.dp, vertical = 8.dp),
            content = content,
        )
    }
}
