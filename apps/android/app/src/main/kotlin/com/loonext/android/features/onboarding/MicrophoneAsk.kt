package com.loonext.android.features.onboarding

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.loonext.android.push.PushPrefs

/**
 * Asks for the microphone once, before the first call instead of during it. Android can't
 * show the question over a locked screen, so a first call answered there would connect
 * without one and the caller would hear nothing.
 *
 * It waits for the notification question, so the two never stand on top of each other. A
 * No is kept: answering a call asks again, at the moment it is needed.
 *
 * @param suppressed true while something else is open or being asked.
 */
@Composable
fun MicrophoneAsk(canBeCalled: Boolean, suppressed: Boolean) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}

    if (!canBeCalled || suppressed) return
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            if (!shouldAskForMicrophone(context)) return@repeatOnLifecycle
            // Recorded first, so an app that dies under the question doesn't ask twice.
            PushPrefs.setMicrophoneRequested(context)
            launcher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
}

private fun shouldAskForMicrophone(context: Context): Boolean {
    fun granted(permission: String) =
        context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    val notificationsAnswered = Build.VERSION.SDK_INT < 33 ||
        granted(Manifest.permission.POST_NOTIFICATIONS) || PushPrefs.permissionRequested(context)
    return notificationsAnswered && !granted(Manifest.permission.RECORD_AUDIO) &&
        !PushPrefs.microphoneRequested(context)
}
