package com.loonext.android.ui.common

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class DebouncedTextSaveTest {
    @Test
    fun `flushing before the timer saves the newest draft once`() = runTest {
        val writes = mutableListOf<String>()
        val autosave = DebouncedTextSave(this, "old") { text, _ ->
            writes.add(text)
            true
        }
        autosave.schedule("first edit")
        autosave.schedule(" newest edit ")
        autosave.flush()
        autosave.flush()
        advanceUntilIdle()
        assertEquals(listOf("newest edit"), writes)
    }

    @Test
    fun `a flush during a request waits and saves the next draft in order`() = runTest {
        val writes = mutableListOf<String>()
        val finishFirst = CompletableDeferred<Unit>()
        val autosave = DebouncedTextSave(this, "old") { text, _ ->
            writes.add(text)
            if (writes.size == 1) finishFirst.await()
            true
        }
        autosave.schedule("first edit")
        autosave.flush()
        runCurrent()
        autosave.schedule("latest")
        autosave.flush()
        assertEquals(listOf("first edit"), writes)
        finishFirst.complete(Unit)
        advanceUntilIdle()
        assertEquals(listOf("first edit", "latest"), writes)
    }

    @Test
    fun `a text that did not save is kept and goes with the next try`() = runTest {
        val writes = mutableListOf<String>()
        var signal = false
        val autosave = DebouncedTextSave(this, "old") { text, _ ->
            writes.add(text)
            signal
        }
        autosave.schedule("gate code 0110")
        assertFalse(autosave.finish())
        advanceUntilIdle()
        assertEquals(listOf("gate code 0110"), writes)
        assertFalse(autosave.acceptServerValue("old"))

        signal = true
        assertTrue(autosave.finish())
        assertEquals(listOf("gate code 0110", "gate code 0110"), writes)
        assertTrue(autosave.finish())
        assertEquals(2, writes.size)
    }

    @Test
    fun `finishing waits for the save on its way and does not repeat it`() = runTest {
        val answer = CompletableDeferred<Boolean>()
        var writes = 0
        val autosave = DebouncedTextSave(this, "old") { _, _ ->
            writes++
            answer.await()
        }
        autosave.schedule("new")
        autosave.flush()
        runCurrent()
        val finished = async { autosave.finish() }
        runCurrent()
        assertFalse(finished.isCompleted)
        answer.complete(false)
        assertFalse(finished.await())
        assertEquals(1, writes)
    }

    @Test
    fun `each save says what it was written over, and a lost one doesn't count`() = runTest {
        val writes = mutableListOf<Pair<String, String>>()
        val autosave = DebouncedTextSave(this, "old") { text, was ->
            writes.add(text to was)
            writes.size != 2
        }
        for (text in listOf("one", "two", "three")) {
            autosave.schedule(text)
            autosave.finish()
        }
        assertEquals(listOf("one" to "old", "two" to "one", "three" to "one"), writes)
    }
}
