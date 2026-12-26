package com.loonext.android.push

import android.app.Application
import android.app.KeyguardManager
import android.app.NotificationManager
import androidx.test.core.app.ApplicationProvider
import com.google.firebase.messaging.RemoteMessage
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class PushActionsTest {
    private val app: Application = ApplicationProvider.getApplicationContext()
    private val notifications = app.getSystemService(NotificationManager::class.java)
    private val company = "a0000000-0000-4000-8000-000000000001"
    private val user = "b0000000-0000-4000-8000-000000000002"
    private val thread = "c0000000-0000-4000-8000-000000000003"
    private val record = "d0000000-0000-4000-8000-000000000004"

    private val message = mapOf(
        "title" to "Dana",
        "body" to "Hello",
        "url" to "/inbox/$thread",
        "thread_action" to "message",
        "action_company_id" to company,
        "action_user_id" to user,
        "action_conversation_id" to thread,
        "action_message_id" to record,
        "action_sender" to "Dana",
        "can_reply" to "true",
    )

    @Before
    fun setUp() = ensureChannels(app)

    @After
    fun tearDown() = PushPrefs.clearRegistration(app)

    @Test
    fun `reply, mark read and claim wait for the phone to be unlocked`() {
        postPushNotification(app, parsePush(message))
        postPushNotification(
            app,
            parsePush(message - "thread_action" + ("alert_id" to record) + ("url" to "/calls") + ("tag" to "alert")),
        )

        val actions = notifications.activeNotifications.flatMap { it.notification.actions.orEmpty().toList() }
        assertEquals(3, actions.size)
        assertTrue(actions.all { it.isAuthenticationRequired })
    }

    @Test
    fun `an older phone is unlocked in the app before an action runs`() {
        val keyguard = shadowOf(app.getSystemService(KeyguardManager::class.java))
        val link = "$APP_ORIGIN/inbox/$thread"

        keyguard.setIsDeviceLocked(false)
        assertFalse(app.opensAppToUnlock(link, sdk = 30))
        assertNull(shadowOf(app).nextStartedActivity)

        keyguard.setIsDeviceLocked(true)
        assertTrue(app.opensAppToUnlock(link, sdk = 30))
        assertEquals(link, shadowOf(app).nextStartedActivity.dataString)

        assertFalse("the system asks from Android 12", app.opensAppToUnlock(link, sdk = 31))
    }

    @Test
    fun `a phone with nobody signed in shows no message`() {
        val service = Robolectric.buildService(LoonextMessagingService::class.java).create().get()
        val push = RemoteMessage.Builder("test").setData(message).build()

        service.onMessageReceived(push)
        assertEquals(0, notifications.activeNotifications.size)

        PushPrefs.saveCompanyId(app, company)
        service.onMessageReceived(push)
        assertEquals(1, notifications.activeNotifications.size)
    }
}
