package com.loonext.android.a11y

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.features.inbox.GettingStartedCard
import com.loonext.android.features.inbox.GroupedRow
import com.loonext.android.features.inbox.StartedAudience
import com.loonext.android.features.inbox.StartedStep
import com.loonext.android.features.settings.roleLabelIn
import com.loonext.android.features.tasks.DoneCircle
import com.loonext.android.features.tasks.FieldButton
import com.loonext.android.features.tasks.FieldText
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.ListPicker
import com.loonext.android.ui.common.ListViews
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenuItems
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.ViewsMenuEntry
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.cappedAtLargeText
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The second emulator TalkBack pass (2026-11-11): sign up and reset, bulk selection, the
 * message menu and the new-task sheet, task detail, French, and text at 200%. Each assertion
 * pins something TalkBack said or a screen drew wrongly; each failed before its fix.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TalkBackFlowsSemanticsTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun show(content: @Composable () -> Unit) = compose.setContent { LoonextTheme { content() } }

    private fun hasRole(role: Role) =
        SemanticsMatcher("has role $role") { it.config.getOrNull(SemanticsProperties.Role) == role }

    private fun selectedIs(value: Boolean) = SemanticsMatcher.expectValue(SemanticsProperties.Selected, value)

    private val isHeading = SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading)

    private val hasNoSelectedState = SemanticsMatcher("has no selected state") {
        !it.config.contains(SemanticsProperties.Selected)
    }

    /** Runs [content] at the given text scale. */
    @Composable
    private fun AtFontScale(scale: Float, content: @Composable () -> Unit) {
        val density = LocalDensity.current
        CompositionLocalProvider(LocalDensity provides Density(density.density, scale)) { content() }
    }

    // Bulk selection

    @Test fun `a row says whether it is selected once a selection is open`() {
        show {
            Column {
                GroupedRow(first = true, last = false, onClick = {}, selected = true, selecting = true) {
                    Text("Picked row")
                }
                GroupedRow(first = false, last = true, onClick = {}, selected = false, selecting = true) {
                    Text("Other row")
                }
            }
        }
        compose.onNode(hasText("Picked row")).assert(selectedIs(true))
        compose.onNode(hasText("Other row")).assert(selectedIs(false))
    }

    @Test fun `a row says nothing about selection when none is open`() {
        show {
            GroupedRow(first = true, last = true, onClick = {}, onLongClick = {}) { Text("Plain row") }
        }
        compose.onNode(hasText("Plain row")).assert(hasNoSelectedState)
    }

    @Test fun `the selection count is a live region`() {
        show { Text("2 selected", Modifier.announcesChanges()) }
        val config = compose.onNode(hasText("2 selected")).fetchSemanticsNode().config
        assertTrue(config.contains(SemanticsProperties.LiveRegion))
    }

    @Test fun `a task done box says whether it is checked`() {
        show {
            Column {
                DoneCircle(done = true, onToggle = {}, modifier = Modifier.testTag("done"))
                DoneCircle(done = false, onToggle = {}, modifier = Modifier.testTag("open"))
            }
        }
        compose.onNodeWithTag("done").assert(hasRole(Role.Checkbox))
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, ToggleableState.On))
        compose.onNodeWithTag("open")
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.ToggleableState, ToggleableState.Off))
        // One name for both states: the state says the rest.
        compose.onNodeWithTag("done").assert(hasContentDescription(AppStrings.translate("en", "contactsTasks.markDone")))
    }

    // The message menu

    @Test fun `a menu state is a check box`() {
        show {
            Column {
                RecordMenuItems(
                    actions = listOf(
                        RecordAction("done", "recordMenu.done", ActionGroup.STATE, checked = false),
                        RecordAction("pin", "recordMenu.pin", ActionGroup.STATE, checked = true),
                    ),
                    onDismiss = {},
                    onSelect = { _, _ -> },
                )
            }
        }
        val toggles = compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.ToggleableState))
            .fetchSemanticsNodes()
        assertEquals(2, toggles.size)
        toggles.forEach { assertEquals(Role.Checkbox, it.config.getOrNull(SemanticsProperties.Role)) }
    }

    // A task's rows

    @Test fun `a task's row says what it is, what it holds and that it opens something`() {
        show {
            Column {
                FieldButton("High", onClick = {}, label = "Priority")
                FieldButton("Add a due date", onClick = {}, empty = true)
            }
        }
        compose.onNode(hasContentDescription("Priority: High") and hasClickAction()).assert(hasRole(Role.Button))
        compose.onNode(hasText("Add a due date") and hasClickAction()).assert(hasRole(Role.Button))
    }

    @Test fun `text edited in place says which field it is, full or empty`() {
        show {
            Column {
                FieldText("14 Birch Lane", onSave = { _, _ -> }, label = "Address", maxLength = 200)
                FieldText("", onSave = { _, _ -> }, label = "Notes", maxLength = 200, placeholder = "Add notes")
            }
        }
        for (name in listOf("Address", "Notes")) {
            compose.onNode(hasContentDescription(name) and hasSetTextAction()).assertExists()
        }
    }

    // The list picker and the checklist

    private val listViews = ListViews(
        entries = listOf(ViewsMenuEntry("v1", "Mine")), activeId = null, canSaveCurrent = false,
        canShare = false, onApply = {}, onSaveCurrent = {}, onDefault = {},
        onRename = { _, _ -> }, onShare = { _, _ -> }, onDelete = {},
    )

    private fun picker(views: ListViews?) = show {
        ListPicker("Inbox", listOf(SelectOption(1, "Open"), SelectOption(2, "All")), selected = 1, onSelect = {}, views = views)
    }

    @Test fun `the list picker is the heading, and says what is listed`() {
        picker(listViews)
        compose.onNode(isHeading and hasClickAction()).assert(hasContentDescription("Inbox: Open"))
    }

    @Test fun `the list picker names the saved view that is on`() {
        picker(ListViews(
            entries = listViews.entries, activeId = "v1", canSaveCurrent = false, canShare = false, onApply = {}, onSaveCurrent = {},
            onDefault = {}, onRename = { _, _ -> }, onShare = { _, _ -> }, onDelete = {},
        ))
        compose.onNode(hasClickAction()).assert(hasContentDescription("Inbox: Mine"))
    }

    @Test fun `with no saved views the list picker offers nothing about them`() {
        picker(ListViews(
            entries = emptyList(), activeId = null, canSaveCurrent = false, canShare = false, onApply = {}, onSaveCurrent = {},
            onDefault = {}, onRename = { _, _ -> }, onShare = { _, _ -> }, onDelete = {},
        ))
        compose.onNode(hasClickAction()).performClick()
        compose.onNode(hasText("All")).assertExists()
        compose.onNode(hasText("Save these filters")).assertDoesNotExist()
        compose.onNode(hasText("Manage views")).assertDoesNotExist()
    }

    @Test fun `once only inviting is left the card leads there, and can be put away at once`() {
        val opened = mutableListOf<String>()
        show {
            GettingStartedCard(
                title = "Getting started",
                steps = listOf(
                    StartedStep("a", done = true, label = "Send your first reply"),
                    StartedStep("b", done = false, label = "Invite a teammate"),
                ),
                companyId = "co-test",
                kind = StartedAudience.SETUP,
                actionFor = { step -> { opened += step.key } },
            )
        }
        compose.onNode(hasText("Invite a teammate")).assert(hasRole(Role.Button)).performClick()
        assertEquals(listOf("b"), opened)
        compose.onNode(hasClickAction() and hasContentDescription("Dismiss", substring = true)).assert(hasRole(Role.Button)).performClick()
        compose.onNode(hasText("Invite a teammate")).assertDoesNotExist()
    }

    @Test fun `the getting started card is one line that opens the list`() {
        val opened = mutableListOf<String>()
        show {
            GettingStartedCard(
                title = "Getting started",
                steps = listOf(
                    StartedStep("a", done = true, label = "Set your workspace up"),
                    StartedStep("b", done = false, label = "Send your first reply"),
                    StartedStep("c", done = false, label = "Invite a teammate"),
                ),
                companyId = "co-test",
                kind = StartedAudience.SETUP,
                actionFor = { step -> { opened += step.key }.takeIf { step.key != "b" } },
            )
        }
        compose.onNode(hasContentDescription("Set your workspace up", substring = true)).assertDoesNotExist()
        compose.onNode(hasText("Next: Send your first reply")).assert(hasRole(Role.Button)).performClick()
        compose.onNode(hasText("Getting started")).assert(hasRole(Role.Button))
        compose.onNode(hasContentDescription("Set your workspace up, done")).assert(hasClickAction().not())
        compose.onNode(hasContentDescription("Send your first reply, not done yet")).assert(hasClickAction().not())
        compose.onNode(hasContentDescription("Invite a teammate, not done yet")).assert(hasRole(Role.Button)).performClick()
        assertEquals(listOf("c"), opened)
        compose.onNode(hasClickAction() and hasContentDescription("Dismiss", substring = true))
            .assert(hasRole(Role.Button))
            .performClick()
        compose.onNode(hasText("Getting started")).assertDoesNotExist()
    }

    // French

    @Test fun `the account sheet says the role in French`() {
        assertEquals("Propriétaire", roleLabelIn("fr-CA", "owner"))
        assertNotEquals("Owner", roleLabelIn("fr-CA", "owner"))
        assertEquals("Owner", roleLabelIn("en", "owner"))
    }

    // Text at 200%

    @Test fun `a header above a list holds to a share of the screen at 200 percent`() {
        lateinit var limitPx: () -> Float
        show {
            val config = LocalConfiguration.current
            val density = LocalDensity.current
            limitPx = { config.screenHeightDp * 0.3f * density.density }
            AtFontScale(2f) {
                Box(Modifier.testTag("header").fillMaxWidth().cappedAtLargeText()) {
                    Column { repeat(60) { Text("Line $it", Modifier.height(40.dp)) } }
                }
            }
        }
        val height = compose.onNodeWithTag("header").fetchSemanticsNode().size.height
        assertTrue("$height px is over the share", height <= limitPx() + 1f)
    }

    @Test fun `a header is left whole at the default text size`() {
        lateinit var limitPx: () -> Float
        show {
            val config = LocalConfiguration.current
            val density = LocalDensity.current
            limitPx = { config.screenHeightDp * 0.3f * density.density }
            Box(Modifier.testTag("header").fillMaxWidth().cappedAtLargeText()) {
                Column { repeat(6) { Text("Line $it", Modifier.height(60.dp)) } }
            }
        }
        val height = compose.onNodeWithTag("header").fetchSemanticsNode().size.height
        assertTrue("$height px was capped at 100%", height > limitPx())
    }

    @Test fun `no scroll action is added at the default text size`() {
        show { Box(Modifier.testTag("header").cappedAtLargeText()) { Text("Short") } }
        val config = compose.onNodeWithTag("header").fetchSemanticsNode().config
        assertNull(config.getOrNull(SemanticsActions.ScrollBy))
    }
}
