package com.loonext.android.ui.common

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember

/**
 * The scroll of a list whose newest rows come on top. [first] is what its first row stands for.
 *
 * A lazy list holds on to the row it starts with, so a text that arrives while somebody looks at
 * the top of the inbox would sit hidden above it. At the top this shows the new row. Further down
 * the list keeps its place, because somebody is reading there.
 *
 * Read the rows before the list and not inside it, so this hears of a new one before it is laid out.
 */
@Composable
internal fun rememberListFromTop(first: Any?): LazyListState {
    val state = rememberLazyListState()
    val seen = remember { arrayOf(first) }
    SideEffect {
        if (seen[0] != first) {
            seen[0] = first
            if (state.firstVisibleItemIndex == 0 && state.firstVisibleItemScrollOffset == 0) state.requestScrollToItem(0)
        }
    }
    return state
}
