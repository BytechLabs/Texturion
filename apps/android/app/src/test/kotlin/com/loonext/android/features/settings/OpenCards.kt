package com.loonext.android.features.settings

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo

/** The one line a shut card shows. */
internal val shutCard = SemanticsMatcher.keyIsDefined(SemanticsActions.Expand)

/** Opens the first card that is shut, the way a press on its line does. */
internal fun ComposeTestRule.openCard() {
    onAllNodes(shutCard).onFirst().performScrollTo().performClick()
}
