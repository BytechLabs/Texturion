package com.loonext.android.ui.common

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent

/** Opens the phone's share sheet with [text] in it. */
fun Context.shareText(text: String) {
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    try {
        startActivity(Intent.createChooser(send, null))
    } catch (_: ActivityNotFoundException) {
        // A stripped tablet can have no app that takes text.
    }
}
