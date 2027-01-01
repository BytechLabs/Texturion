package com.loonext.android.features.tasks

import androidx.activity.ComponentActivity
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextReplacement
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class FieldTextTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val stored = mutableStateOf("Bring the ladder")
    private val saves = mutableListOf<Pair<String, String>>()

    private fun show() = compose.setContent {
        MaterialTheme {
            FieldText(stored.value, onSave = { text, was -> saves += text to was }, label = "Details", maxLength = 200)
        }
    }

    private val field get() = compose.onNode(hasSetTextAction())

    @Test
    fun `what is being typed stays when a colleague saves, and says what it was written over`() {
        show()
        field.performTextReplacement("Bring the ladder and a torch")
        compose.runOnIdle { stored.value = "Bring the long ladder" }
        field.assertTextContains("Bring the ladder and a torch")
        field.performImeAction()
        compose.runOnIdle { assertEquals(listOf("Bring the ladder and a torch" to "Bring the ladder"), saves) }

        compose.runOnIdle { stored.value = "Bring the long ladder and a torch" }
        field.assertTextContains("Bring the long ladder and a torch")
        field.performTextReplacement("Bring a torch")
        field.performImeAction()
        compose.runOnIdle { assertEquals("Bring a torch" to "Bring the long ladder and a torch", saves.last()) }
    }
}
