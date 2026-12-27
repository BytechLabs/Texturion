package com.loonext.android.ui.common

import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.unit.dp
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ListAtTopTest {
    @get:Rule val compose = createComposeRule()

    private var rows by mutableStateOf((1..40).map { "row $it" })

    private fun show() = compose.setContent {
        val shown = rows
        LazyColumn(Modifier.height(300.dp).testTag("list"), state = rememberListFromTop(shown.firstOrNull())) {
            items(shown, key = { it }) { Text(it, Modifier.height(50.dp)) }
        }
    }

    @Test
    fun `a new first row shows while somebody is at the top`() {
        show()
        rows = listOf("new text") + rows
        compose.onNodeWithText("new text").assertIsDisplayed()
        // An old row that goes to the top, as a conversation does with every text.
        rows = listOf("row 5") + rows.filter { it != "row 5" }
        compose.onNodeWithText("row 5").assertIsDisplayed()
        compose.onNodeWithText("new text").assertIsDisplayed()
    }

    @Test
    fun `further down the list keeps its place`() {
        show()
        compose.onNodeWithTag("list").performScrollToIndex(20)
        rows = listOf("new text") + rows
        compose.onNodeWithText("row 21").assertIsDisplayed()
        compose.onNodeWithText("new text").assertDoesNotExist()
    }
}
