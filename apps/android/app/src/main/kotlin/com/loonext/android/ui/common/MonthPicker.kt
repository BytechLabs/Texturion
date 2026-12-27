package com.loonext.android.ui.common

import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerState
import androidx.compose.material3.DisplayMode
import androidx.compose.material3.SelectableDates
import androidx.compose.runtime.Composable
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.LocalConfiguration
import com.loonext.android.core.i18n.LocalAppLocale
import java.util.Locale

/**
 * [locale] with weeks that start on Monday, as they do in the Planner. Dates are still written the
 * way [locale] writes them. Older phones don't know "fw" and take the week of the region in "rg".
 */
internal fun mondayFirst(locale: Locale): Locale = Locale.Builder()
    .setLocale(locale.stripExtensions())
    .setUnicodeLocaleKeyword("fw", "mon")
    .setUnicodeLocaleKeyword("rg", "gbzzzz")
    .build()

/**
 * The state of every month somebody picks a day in, in place of Material's own: the week starts on
 * Monday and the month is in the app's language. The millis are midnight UTC of a day.
 */
@Composable
internal fun rememberMonthState(
    initialSelectedDateMillis: Long?,
    initialDisplayedMonthMillis: Long? = initialSelectedDateMillis,
    selectableDates: SelectableDates = DatePickerDefaults.AllDates,
): DatePickerState {
    val phone = LocalConfiguration.current.locales[0]
    val app = Locale.forLanguageTag(LocalAppLocale.current)
    val locale = mondayFirst(if (phone.language == app.language) phone else app)
    return rememberSaveable(
        locale,
        saver = listSaver(
            save = { listOf(it.selectedDateMillis, it.displayedMonthMillis, if (it.displayMode == DisplayMode.Input) 1L else 0L) },
            restore = { (day, month, typing) ->
                DatePickerState(
                    locale = locale,
                    initialSelectedDateMillis = day,
                    initialDisplayedMonthMillis = month,
                    initialDisplayMode = if (typing == 1L) DisplayMode.Input else DisplayMode.Picker,
                    selectableDates = selectableDates,
                )
            },
        ),
    ) {
        DatePickerState(
            locale = locale,
            initialSelectedDateMillis = initialSelectedDateMillis,
            initialDisplayedMonthMillis = initialDisplayedMonthMillis,
            selectableDates = selectableDates,
        )
    }
}
