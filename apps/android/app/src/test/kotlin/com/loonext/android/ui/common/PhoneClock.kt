package com.loonext.android.ui.common

import java.util.TimeZone

/** Runs [test] on a phone whose own clock is in [zone]. */
internal fun onAPhoneIn(zone: String, test: () -> Unit) {
    val before = TimeZone.getDefault()
    TimeZone.setDefault(TimeZone.getTimeZone(zone))
    try {
        test()
    } finally {
        TimeZone.setDefault(before)
    }
}
