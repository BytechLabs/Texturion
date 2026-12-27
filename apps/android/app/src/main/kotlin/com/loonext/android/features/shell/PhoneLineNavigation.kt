package com.loonext.android.features.shell

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Me
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.features.settings.LouSection
import com.loonext.android.ui.common.ScreenTitle
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.SegmentedSize
import com.loonext.android.ui.common.formatPhone

internal fun availableLines(numbers: List<PhoneNumberSummary>): List<PhoneNumberSummary> =
    numbers.filter { it.status == "active" && !it.number_e164.isNullOrBlank() }

internal fun selectedPhoneLine(numbers: List<PhoneNumberSummary>, rememberedId: String?): PhoneNumberSummary? {
    val lines = availableLines(numbers)
    return lines.firstOrNull { it.id == rememberedId } ?: lines.firstOrNull()
}

/** The workspace's number when it has just the one, so there is nothing to choose. */
internal fun onlyLine(numbers: List<PhoneNumberSummary>): PhoneNumberSummary? = availableLines(numbers).singleOrNull()

/** "Main office, (415) 556-0100", or only the number until somebody names it. */
internal fun phoneLineName(line: PhoneNumberSummary): String {
    val number = formatPhone(line.number_e164)
    return line.label?.trim()?.ifEmpty { null }?.let { "$it, $number" } ?: number
}

@Composable
internal fun PhoneLineMenu(
    numbers: List<PhoneNumberSummary>,
    selected: PhoneNumberSummary?,
    allowAll: Boolean = false,
    onSelect: (String?) -> Unit,
    labelKey: String = "shell.phoneLine",
    allowCopy: Boolean = true,
    allNumbersKey: String = "shell.allPhoneLines",
) {
    val lines = availableLines(numbers)
    if (lines.isEmpty()) return
    val all = t(allNumbersKey)
    val options = buildList<SelectOption<String?>> {
        if (allowAll) add(SelectOption(null, all))
        lines.forEach { line ->
            add(SelectOption(line.id, phoneLineName(line), copyValue = line.number_e164.takeIf { allowCopy }))
        }
    }
    SelectField(options = options, selected = selected?.id, onSelect = onSelect, label = t(labelKey))
}

private enum class ConversationsPart { Inbox, Calls, Scheduled }

@Composable
internal fun ConversationsHeader(
    numbers: List<PhoneNumberSummary>,
    selected: PhoneNumberSummary?,
    onSelectLine: (String?) -> Unit,
    tab: ShellTab,
    onSelectTab: (ShellTab) -> Unit,
    /** The texts waiting to send open over the inbox, so this is a third part and not a third tab. */
    scheduledOpen: Boolean,
    onOpenScheduled: () -> Unit,
) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (onlyLine(numbers) == null) PhoneLineMenu(numbers, selected, allowAll = false, onSelect = onSelectLine)
        SegmentedControl(
            segments = listOf(
                Segment(ConversationsPart.Inbox, t("shell.navInbox")),
                Segment(ConversationsPart.Calls, t("shell.navCalls")),
                Segment(ConversationsPart.Scheduled, t("inbox.scheduledTitle")),
            ),
            selected = when {
                scheduledOpen -> ConversationsPart.Scheduled
                tab == ShellTab.Calls -> ConversationsPart.Calls
                else -> ConversationsPart.Inbox
            },
            onSelect = {
                when (it) {
                    ConversationsPart.Inbox -> onSelectTab(ShellTab.Inbox)
                    ConversationsPart.Calls -> onSelectTab(ShellTab.Calls)
                    ConversationsPart.Scheduled -> onOpenScheduled()
                }
            },
            size = SegmentedSize.Sm,
            fill = true,
            byLabel = true,
            labelLines = 2,
        )
    }
}

@Composable
internal fun LouTab(graph: AppGraph, companyId: String, me: Me, modifier: Modifier) {
    val role = me.memberships.firstOrNull { it.company_id == companyId }?.role
    Column(modifier.verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 24.dp)) {
        ScreenTitle(t("shell.navLou"), Modifier.padding(horizontal = 18.dp))
        LouSection(graph, companyId, role)
    }
}
