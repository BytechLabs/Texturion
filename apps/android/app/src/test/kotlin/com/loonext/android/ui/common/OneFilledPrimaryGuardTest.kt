package com.loonext.android.ui.common

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * #733: a view has one filled primary. On the phones a "view" is one composable
 * function: a screen, a card, a dialog or a sheet each own a single filled
 * button (or the [MainActionButton] circle), and an empty state's action is a
 * [SecondaryButton], never a filled one. A material3 `Button(` is filled;
 * [SecondaryButton] and [LinkButton] are not.
 *
 * Fails on a function that draws a second filled button, or an [EmptyState]
 * whose action is filled, unless the roster says why the two never show at the
 * same time. A roster entry that no longer matches fails too. The web twin is
 * `page-header.test.ts`.
 */
class OneFilledPrimaryGuardTest {
    private val perFunction = "second filled button in one function"
    private val emptyAction = "filled button in an empty state's action"

    private val filled = Regex("""(?<![A-Za-z])(?:Button|FilledTonalButton|ElevatedButton|MainActionButton)\(""")
    private val functionStart = Regex("""^(?:@\w+\s+)*(?:private |internal |public )?(?:inline )?fun\s""", RegexOption.MULTILINE)

    private val guard = PatternGuard(
        name = "OneFilledPrimaryGuardTest",
        home = setOf("ui/common/MainAction.kt"),
        rules = listOf(
            GuardRule(perFunction) { source ->
                val starts = functionStart.findAll(source.text).map { it.range.first }.toList() + source.text.length
                starts.zipWithNext().sumOf { (from, to) ->
                    (filled.findAll(source.text.substring(from, to)).count() - 1).coerceAtLeast(0)
                }
            },
            GuardRule(emptyAction) { source ->
                MainSourceScan.calls(source.text, "EmptyState").count { Regex("""(?<![A-Za-z])Button\(""").containsMatchIn(it) }
            },
        ),
        roster = listOf(
            GuardException("features/settings/PortCards.kt", perFunction, 1, "Check and Create are two steps of one dialog."),
            GuardException("features/settings/RegistrationForm.kt", perFunction, 1, "Edit details is what shows before the form opens; Save is what shows after. They never share the screen."),
            GuardException("features/settings/GreetingRecorderControls.kt", perFunction, 2, "Stop and Save are two states of one recorder, and Call me is in the dialog over it."),
            GuardException("features/compose/SendLater.kt", perFunction, 1, "The date and the time are two steps of one picker."),
            GuardException("features/settings/TextEnableCards.kt", perFunction, 1, "Call me shows filled until a code is sent; after that it is a secondary button, and Verify is the filled one."),
            GuardException("features/settings/WebsiteWidgetCard.kt", perFunction, 1, "Copy stays while the inline confirmation to rotate the snippet shows; the confirmation is the step the person is on."),
        ),
    )

    @Test fun `G-0 the scan walked real source`() = guard.scansRealSource()
    @Test fun `G-1 no second filled primary and no filled empty-state action`() = guard.noUnlistedCopies()
    @Test fun `G-2 every named exception still matches`() = guard.rosterIsClosed()
    @Test fun `G-3 every exception gives a reason`() = guard.everyExceptionGivesAReason()

    /** Material's own have a grey label inside a hairline, or nothing around the label at all. */
    @Test fun `outlined, tonal and text buttons are the app's own`() {
        val own = setOf("ui/common/SecondaryButton.kt", "ui/common/ConfirmDialog.kt")
        val material = Regex("""import androidx\.compose\.material3\.(Outlined|FilledTonal|Elevated|Text)Button""")
        val others = MainSourceScan.files
            .filter { source -> source.path !in own && source.imports.any(material::matches) }
            .map { it.path }
        assertEquals("use SecondaryButton from ui.common", emptyList<String>(), others)
    }

    @Test fun `underlined links only follow a sentence, and an action is a button`() {
        val linked = MainSourceScan.files.filter { Regex("""(?<!fun )\bLinkButton\(""").containsMatchIn(it.text) }.map { it.path }
        assertEquals(
            listOf(
                "features/compose/Composer.kt",
                "features/settings/BillingSection.kt",
                "features/settings/CloseWorkspaceCard.kt",
                "features/settings/DeveloperPages.kt",
                "features/settings/GreetingRecorderControls.kt",
                "features/settings/UsageSection.kt",
                "features/setup/InvitedStep.kt",
                "features/setup/PlanStep.kt",
            ),
            linked.sorted(),
        )
    }

    @Test fun `words that can be pressed look like a button`() {
        val pressable = Regex("""\.(?:clickable|combinedClickable)\b""")
        val bare = MainSourceScan.files.associate { source ->
            source.path to MainSourceScan.calls(source.text, "Text").count { call ->
                pressable.containsMatchIn(call) && !call.contains("fillMaxWidth") && !call.contains(".background(")
            }
        }.filterValues { it > 0 }
        assertEquals(WORDS_THAT_OPEN_THEMSELVES, bare)
    }

    private companion object {
        /** The file's name opens the photo's markup, a photo that failed retries, and a transcript belongs to its row. */
        val WORDS_THAT_OPEN_THEMSELVES = mapOf(
            "features/compose/Composer.kt" to 1,
            "features/thread/MessageBubbles.kt" to 1,
            "ui/common/VoicemailTranscript.kt" to 1,
        )
    }
}
