package com.loonext.android.ui.common

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Saves a text a moment after the last keystroke. One that doesn't go through is kept, for the next try. */
internal class DebouncedTextSave(
    private val scope: CoroutineScope,
    initial: String,
    /** `was` is the text it was written over. */
    private val save: suspend (text: String, was: String) -> Boolean,
) {
    private var saved = initial.trim()
    private var pending: String? = null
    private var timer: Job? = null

    /** The save on its way, and what it carries. */
    private var sending: String? = null
    private var sent: Deferred<Boolean>? = null

    fun schedule(value: String) {
        pending = value.trim()
        timer?.cancel()
        timer = scope.launch {
            delay(800)
            flush()
        }
    }

    fun flush() {
        stopTimer()
        if (pending != null) scope.launch { send() }
    }

    /** Saves what is waiting and stays for the answer. False when it didn't go through. */
    suspend fun finish(): Boolean {
        do {
            stopTimer()
            if (!send()) return false
        } while (pending != null)
        return true
    }

    fun acceptServerValue(value: String): Boolean {
        if (sent != null || pending != null) return false
        saved = value.trim()
        return true
    }

    private fun stopTimer() {
        timer?.cancel()
        timer = null
    }

    private suspend fun send(): Boolean {
        while (true) {
            val before = sent ?: break
            val text = sending
            // The one that just failed isn't tried twice for one press.
            if (!before.await() && pending == text) return false
            // Typed since, so its own timer sends it.
            if (timer != null) return true
        }
        val value = pending ?: return true
        if (value == saved) {
            pending = null
            return true
        }
        val answer = CompletableDeferred<Boolean>()
        sending = value
        sent = answer
        scope.launch {
            var isSaved = false
            try {
                isSaved = withContext(NonCancellable) { save(value, saved) }
            } finally {
                if (isSaved) {
                    saved = value
                    if (pending == value) pending = null
                }
                sent = null
                answer.complete(isSaved)
            }
        }
        return answer.await()
    }
}

/** The fields of one form that save by themselves, so that closing it can wait for all of them. */
internal class FormSaves {
    /** [finish] saves what the field still holds, and is false when it can't. [show] brings the field into view. */
    class Field(val show: suspend () -> Unit, val finish: suspend () -> Boolean)

    private val fields = linkedMapOf<String, Field>()

    fun join(name: String, show: suspend () -> Unit, finish: suspend () -> Boolean) {
        fields[name] = Field(show, finish)
    }

    /** Saves every field. The first one that couldn't be is the answer. */
    suspend fun finish(): Field? = fields.values.toList().filterNot { it.finish() }.firstOrNull()
}

/** [onLost] runs when the form is gone and something typed in it couldn't be saved. */
@Composable
internal fun rememberFormSaves(appScope: CoroutineScope, onLost: () -> Unit): FormSaves {
    val saves = remember { FormSaves() }
    val currentOnLost by rememberUpdatedState(onLost)
    DisposableEffect(saves) {
        onDispose {
            appScope.launch(Dispatchers.Main.immediate) { if (saves.finish() != null) currentOnLost() }
        }
    }
    return saves
}

/** [onLost] runs when the field is gone and what was typed in it couldn't be saved. A form's [FormSaves] says it instead. */
@Composable
internal fun rememberDebouncedTextSave(
    fieldKey: String,
    appScope: CoroutineScope,
    initial: String,
    onLost: () -> Unit = {},
    save: suspend (text: String, was: String) -> Boolean,
): DebouncedTextSave = key(fieldKey, appScope) {
    val currentSave = rememberUpdatedState(save)
    val currentOnLost by rememberUpdatedState(onLost)
    val autosave = remember {
        val scope = CoroutineScope(appScope.coroutineContext + Dispatchers.Main.immediate)
        DebouncedTextSave(scope, initial) { text, was -> currentSave.value(text, was) }
    }
    DisposableEffect(autosave) {
        onDispose {
            appScope.launch(Dispatchers.Main.immediate) { if (!autosave.finish()) currentOnLost() }
        }
    }
    autosave
}
