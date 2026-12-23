package com.loonext.android.features.settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.compose.Nanp
import com.loonext.android.ui.common.PickerOption
import com.loonext.android.ui.common.SearchablePicker

/**
 * Every time zone a US or Canadian number can be in, by name, plus the one
 * already stored if it is somewhere else. [stored] is empty until it loads.
 */
internal fun timezoneOptions(stored: String, locale: String?): List<PickerOption<String>> =
    (Nanp.TIMEZONES + stored)
        .filter { it.isNotEmpty() }
        .distinct()
        .map { PickerOption(it, TimestampFormat.timezoneLabel(it, locale)) }
        .sortedBy { it.label }

/** The time zone field for a business, a number and a contact. The web twin is `timezone-select.tsx`. */
@Composable
fun TimezoneSelect(
    value: String,
    onSelect: (String) -> Unit,
    enabled: Boolean = true,
) {
    val locale = LocalAppLocale.current
    SearchablePicker(
        options = remember(value, locale) { timezoneOptions(value, locale) },
        selected = value,
        onSelect = onSelect,
        enabled = enabled,
        placeholder = t("settingsMore.chooseTimezone"),
        label = t("settingsMore.timezone"),
        title = t("settingsMore.chooseTimezone"),
        fillWidth = true,
    )
}
