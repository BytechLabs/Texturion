package com.loonext.android.features.inbox

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.loonext.android.core.model.SearchTaskHit
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w400dp-h800dp")
class SearchTaskRowTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun `a task says the line it was found by, and nothing more when its title says it`() {
        val opened = mutableListOf<String>()
        val tasks = listOf(
            SearchTaskHit("furnace", "Service the furnace", matched_at = "", done = true, matched_line = "Model GX-4471, ask for the seal at the counter"),
            SearchTaskHit("seal", "Order the GX-4471 seal", matched_at = ""),
        )
        compose.setContent {
            LoonextTheme {
                // Under the title bar of the window.
                PaperCard(Modifier.padding(top = 72.dp)) {
                    Column {
                        tasks.forEachIndexed { index, task ->
                            SearchTaskRow(task, onClick = { opened += task.id })
                            if (index != tasks.lastIndex) RowDivider()
                        }
                    }
                }
            }
        }
        compose.keepPicture("search-task-notes")
        compose.onNodeWithText("Order the GX-4471 seal").assertIsDisplayed()
        compose.onNodeWithText("Open task").assertDoesNotExist()
        compose.onNodeWithText("Model GX-4471, ask for the seal at the counter", useUnmergedTree = true).performClick()
        assertEquals(listOf("furnace"), opened)
    }
}
