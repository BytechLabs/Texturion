package com.loonext.android.features.compose

import android.content.Context
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class NoteVideoTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    @Test
    fun `a video always fits a note, and gets smaller as it gets longer`() {
        for (seconds in 1..180) {
            val size = noteVideoSize(seconds * 1000L, 1920, 1080)!!
            val bytes = (size.bitsPerSecond + 160_000L) * seconds / 8
            assertTrue("$seconds s is $bytes bytes", bytes <= MAX_NOTE_FILE_BYTES * 9 / 10)
        }
        assertEquals(VideoSize(720, 4_000_000), noteVideoSize(20_000, 3840, 2160))
        assertEquals(720, noteVideoSize(60_000, 1080, 1920)!!.shortSide)
        assertEquals(480, noteVideoSize(150_000, 1920, 1080)!!.shortSide)
    }

    @Test
    fun `a small picture is never made bigger`() {
        assertEquals(360, noteVideoSize(20_000, 640, 360)!!.shortSide)
    }

    @Test
    fun `one that is too long, or says no length, is refused`() {
        assertNull(noteVideoSize(200_000, 1920, 1080))
        assertNull(noteVideoSize(0, 1920, 1080))
    }

    private fun pick(name: String, type: String): Uri {
        shadowOf(MimeTypeMap.getSingleton()).addExtensionMimeTypeMapping(name.substringAfterLast('.'), type)
        return captureUri(context, newCapture(context, name)!!)
    }

    @Test
    fun `only the videos are made smaller, and a refused one leaves the rest`() = runTest {
        val photo = pick("roof.jpg", "image/jpeg")
        val pump = pick("pump.mp4", "video/mp4")
        val film = pick("film.mp4", "video/mp4")
        val small = Uri.parse("content://small")
        val states = mutableListOf<Boolean>()
        val (ready, problems) = prepareNoteFiles(context, listOf(photo, pump, film), "en", states::add) { _, uri, _ ->
            if (uri == pump) NoteVideoResult.Ready(small) else NoteVideoResult.Rejected("too long")
        }
        assertEquals(listOf(photo, small), ready)
        assertEquals(listOf("too long"), problems)
        assertEquals(listOf(true, false), states)
        // The camera's own recordings are large, and nothing needs them any more.
        assertEquals(listOf("roof.jpg"), File(context.cacheDir, "camera-captures").walk().filter { it.isFile }.map { it.name }.toList())

        // Photos alone wait for nothing.
        assertEquals(listOf(photo), prepareNoteFiles(context, listOf(photo), "en", states::add).first)
        assertEquals(2, states.size)
    }

    @Test
    fun `what the camera fills has a name to read`() {
        assertEquals("video.mp4", newCapture(context, "video.mp4")!!.name)
        assertEquals("video.mp4", newCapture(context, "video.mp4")!!.name)
    }
}
