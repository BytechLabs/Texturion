package com.loonext.android.core.diag

import android.content.Context
import android.provider.Settings

/**
 * Whether Google's Test Lab runs this phone. Google Play opens every uploaded build there and lets a
 * robot press everything.
 * https://firebase.google.com/docs/test-lab/android/android-studio
 */
fun isTestPhone(context: Context): Boolean =
    Settings.System.getString(context.contentResolver, "firebase.test.lab") == "true"
