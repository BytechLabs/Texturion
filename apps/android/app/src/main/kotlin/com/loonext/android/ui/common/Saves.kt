package com.loonext.android.ui.common

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.remember
import com.loonext.android.AppGraph
import com.loonext.android.features.tasks.TaskNotice
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Sends the changes of one screen, also when it closes right after the press. What a change
 * has to say then goes on the screen behind it.
 */
@Stable
class Saves(private val graph: AppGraph) {
    var isOpen = true
        internal set

    fun launch(change: suspend CoroutineScope.() -> Unit) {
        graph.appScope.launch(Dispatchers.Main.immediate, block = change)
    }

    /** [show] puts it on this screen. */
    fun say(message: String, show: (String) -> Unit) {
        if (isOpen) show(message) else graph.taskNotices.tryEmit(TaskNotice(message))
    }

    fun sayUndoable(message: String, undo: () -> Unit, show: (String, () -> Unit) -> Unit) {
        if (isOpen) show(message, undo) else graph.taskNotices.tryEmit(TaskNotice(message, undo = undo::invoke))
    }
}

@Composable
fun rememberSaves(graph: AppGraph): Saves {
    val saves = remember(graph) { Saves(graph) }
    DisposableEffect(saves) {
        saves.isOpen = true
        onDispose { saves.isOpen = false }
    }
    return saves
}
