package com.loonext.android.features.compose

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.fakes.RoboCursor

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class NoteFilesTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    private fun pick(name: String): Uri {
        val uri = Uri.parse("content://files/$name")
        val row = RoboCursor().apply {
            setColumnNames(listOf("_display_name", "_size"))
            setResults(arrayOf(arrayOf<Any>(name, 1_000L)))
        }
        shadowOf(context.contentResolver).setCursor(uri, row)
        return uri
    }

    @Test
    fun `a saved note takes files up to its limit and says so once`() {
        val picked = (1..4).map { pick("photo$it.jpg") }
        val staged = stageNoteFiles(context, picked, alreadyOnNote = 8, locale = "en")
        assertEquals(listOf("photo1.jpg", "photo2.jpg"), staged.files.map { it.name })
        assertEquals(listOf("Notes can carry up to 10 files."), staged.problems)
    }

    @Test
    fun `a file that can't be read is named as a problem and the rest still go`() {
        val missing = Uri.fromFile(File("/nowhere/gone.pdf"))
        val staged = stageNoteFiles(context, listOf(missing, pick("spec.pdf")), alreadyOnNote = 0, locale = "en")
        assertEquals(listOf("spec.pdf"), staged.files.map { it.name })
        assertTrue(staged.problems.single().isNotBlank())
    }
}
