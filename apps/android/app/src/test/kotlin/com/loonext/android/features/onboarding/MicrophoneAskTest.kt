package com.loonext.android.features.onboarding

import android.Manifest
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import com.loonext.android.push.PushPrefs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MicrophoneAskTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private var canBeCalled by mutableStateOf(true)
    private var suppressed by mutableStateOf(false)

    private fun open() {
        compose.setContent { MicrophoneAsk(canBeCalled, suppressed) }
        compose.waitForIdle()
    }

    private fun asked(): List<String>? =
        shadowOf(compose.activity).lastRequestedPermission?.requestedPermissions?.toList()

    @Test
    fun `it asks once, after the notification question has its answer`() {
        open()
        assertNull("notifications come first", asked())

        PushPrefs.setPermissionRequested(compose.activity)
        suppressed = true
        compose.waitForIdle()
        assertNull("not over something else", asked())

        suppressed = false
        compose.waitForIdle()
        assertEquals(listOf(Manifest.permission.RECORD_AUDIO), asked())
        assertEquals(true, PushPrefs.microphoneRequested(compose.activity))
    }

    @Test
    fun `somebody whose phone can't ring is left alone`() {
        PushPrefs.setPermissionRequested(compose.activity)
        canBeCalled = false
        open()
        assertNull(asked())
    }

    @Test
    fun `a no is not asked again`() {
        PushPrefs.setPermissionRequested(compose.activity)
        PushPrefs.setMicrophoneRequested(compose.activity)
        open()
        assertNull(asked())
    }
}
