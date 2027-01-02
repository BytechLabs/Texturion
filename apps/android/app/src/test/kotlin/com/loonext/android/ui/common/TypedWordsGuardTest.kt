package com.loonext.android.ui.common

import org.junit.Test

/**
 * D356: a press beside a form leaves it open once something is typed in it. Fails on a file
 * that has both a text field and a sheet or dialog of its own, and never says when a touch may
 * close it, unless the roster names it. [ConfirmDialog] does it by itself.
 */
class TypedWordsGuardTest {
    private val form = "form a stray touch can close"
    private val fields = Regex("""\b(?:OutlinedTextField|BasicTextField)\(""")
    private val holders = Regex("""\b(?:AppSheet|SettingSheet|AlertDialog|DatePickerDialog)\(""")
    private val guarded = Regex("""\b(?:closesOnTouch|dismissOnClickOutside)\b""")

    private val guard = PatternGuard(
        name = "TypedWordsGuardTest",
        home = setOf("ui/common/ImeContract.kt"),
        rules = listOf(
            GuardRule(form) { source ->
                if (listOf(fields, holders).all { it.containsMatchIn(source.text) } && !guarded.containsMatchIn(source.text)) 1 else 0
            },
        ),
        roster = listOf(
            GuardException("features/compose/Composer.kt", form, 1, "The text is on the page and kept as a draft. Its sheets are lists to pick from."),
            GuardException("features/inbox/InboxTab.kt", form, 1, "The name of a saved view, suggested already."),
            GuardException("ui/common/ListFilterHeader.kt", form, 1, "The name of a saved view."),
            GuardException("features/settings/ApiKeysSection.kt", form, 1, "The name is on the page. The sheet shows a key."),
            GuardException("features/settings/DeleteAccountRow.kt", form, 1, "The field is in a ConfirmDialog. The sheet explains."),
            GuardException("features/settings/GreetingRecorderControls.kt", form, 1, "One phone number."),
            GuardException("features/settings/NumberPicker.kt", form, 1, "A search for numbers."),
            GuardException("features/settings/NumbersSection.kt", form, 1, "The field is in a ConfirmDialog. The sheet lists what a number can do."),
            GuardException("features/settings/TextEnableCards.kt", form, 1, "A code from a phone call, or a number in a ConfirmDialog."),
            GuardException("features/settings/TwoFactorRow.kt", form, 1, "A code of six digits."),
            GuardException("features/settings/WorkspaceSection.kt", form, 1, "The name is on the page. The sheet shows what is registered."),
            GuardException("features/tasks/TaskPlanningUi.kt", form, 1, "Two digits of a repeat, and a search for labels."),
            GuardException("features/thread/TagSheet.kt", form, 1, "A search for tags that can also make one."),
        ),
    )

    @Test fun `G-0 the scan walked real source`() = guard.scansRealSource()
    @Test fun `G-1 no form is lost to a stray touch`() = guard.noUnlistedCopies()
    @Test fun `G-2 every named exception still matches`() = guard.rosterIsClosed()
    @Test fun `G-3 every exception gives a reason`() = guard.everyExceptionGivesAReason()
}
