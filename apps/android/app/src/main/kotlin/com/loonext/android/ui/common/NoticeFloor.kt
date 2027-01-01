package com.loonext.android.ui.common

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.positionInRoot
import kotlin.math.roundToInt

/** Where something that stays at the foot of the screen begins, in pixels from the top. Null when nothing does. */
class NoticeFloor {
    var top by mutableStateOf<Float?>(null)
}

val LocalNoticeFloor = staticCompositionLocalOf { NoticeFloor() }

/** Lifts a notice off what [NoticeFloor] says is under it, so neither covers the other. */
fun Modifier.aboveNoticeFloor(): Modifier = composed {
    val floor = LocalNoticeFloor.current
    layout { measurable, constraints ->
        val notice = measurable.measure(constraints)
        layout(notice.width, notice.height) {
            val foot = coordinates?.let { it.positionInRoot().y + notice.height }
            val top = floor.top
            val covered = if (foot == null || top == null || notice.height == 0) 0f else (foot - top).coerceAtLeast(0f)
            notice.place(0, -covered.roundToInt())
        }
    }
}
