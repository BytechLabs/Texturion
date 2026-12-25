package com.loonext.android.ui.common

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

private const val DOT_RADIUS = 1.7f

private val DOTS = listOf(
    12f to 2.6f,
    18.6f to 5.4f,
    21.4f to 12f,
    18.6f to 18.6f,
    12f to 21.4f,
    5.4f to 18.6f,
    2.6f to 12f,
    5.4f to 5.4f,
)

/** Lou's mark, the ring of dots [AiOrb] draws, for menus and lists that take an icon. */
val LouIcon: ImageVector = ImageVector.Builder(
    name = "Lou",
    defaultWidth = 24.dp,
    defaultHeight = 24.dp,
    viewportWidth = 24f,
    viewportHeight = 24f,
).apply {
    DOTS.forEach { (x, y) ->
        path(fill = SolidColor(Color.Black)) {
            moveTo(x - DOT_RADIUS, y)
            arcToRelative(DOT_RADIUS, DOT_RADIUS, 0f, isMoreThanHalf = true, isPositiveArc = true, dx1 = 2 * DOT_RADIUS, dy1 = 0f)
            arcToRelative(DOT_RADIUS, DOT_RADIUS, 0f, isMoreThanHalf = true, isPositiveArc = true, dx1 = -2 * DOT_RADIUS, dy1 = 0f)
            close()
        }
    }
}.build()
