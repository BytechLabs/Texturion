package com.loonext.android.features.shell

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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

@Composable
internal fun PhoneLineMenu(
    numbers: List<PhoneNumberSummary>,
    selected: PhoneNumberSummary?,
    allowAll: Boolean,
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
            val number = formatPhone(line.number_e164)
            val label = line.label?.trim()?.takeIf { it.isNotEmpty() }
            val title = label?.let { "$it · $number" } ?: number
            add(SelectOption(line.id, title, copyValue = line.number_e164.takeIf { allowCopy }))
        }
    }
    SelectField(options = options, selected = selected?.id, onSelect = onSelect, label = t(labelKey))
}

@Composable
internal fun ConversationsHeader(
    numbers: List<PhoneNumberSummary>,
    selected: PhoneNumberSummary?,
    onSelectLine: (String?) -> Unit,
    tab: ShellTab,
    onSelectTab: (ShellTab) -> Unit,
) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 4.dp)) {
        PhoneLineMenu(numbers, selected, allowAll = false, onSelect = onSelectLine)
        SegmentedControl(
            segments = listOf(Segment(ShellTab.Inbox, t("shell.navInbox")), Segment(ShellTab.Calls, t("shell.navCalls"))),
            selected = tab,
            onSelect = onSelectTab,
            size = SegmentedSize.Sm,
            fill = true,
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
