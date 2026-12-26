package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp")
class WhatsNewSectionTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun `the latest five show, and the rest on request`() {
        val titles = WHATS_NEW.map { AppStrings.translate("en", it.title) }
        compose.setContent {
            LoonextTheme { Column(Modifier.verticalScroll(rememberScrollState())) { WhatsNewSection() } }
        }
        titles.take(5).forEach { compose.onNodeWithText(it).assertExists() }
        titles.drop(5).forEach { compose.onAllNodesWithText(it).assertCountEquals(0) }

        compose.onNodeWithText("Show older").performScrollTo().performClick()
        titles.forEach { compose.onNodeWithText(it).assertExists() }
        compose.onAllNodesWithText("Show older").assertCountEquals(0)
    }
}
