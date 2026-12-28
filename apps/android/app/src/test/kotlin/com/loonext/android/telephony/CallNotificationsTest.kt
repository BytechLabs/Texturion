package com.loonext.android.telephony

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import com.loonext.android.push.ChannelIds
import com.loonext.android.push.ensureChannels
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * The incoming ring repeats like a phone's until a teardown cancels it, on a channel whose
 * sound and vibration were set for that. A plain Application keeps the app's own startup
 * from creating channels before each test does.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class CallNotificationsTest {
    private val context: Application = RuntimeEnvironment.getApplication()
    private val manager: NotificationManager = context.getSystemService(NotificationManager::class.java)

    @Before
    fun grantNotifications() {
        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun posted(session: String): Notification? =
        manager.activeNotifications.singleOrNull { it.tag == "call:$session" }?.notification

    @Test
    fun `the incoming ring repeats until cancelled, on the v2 calls channel`() {
        assertTrue(CallNotifier(context).showIncoming("s1", "Sam", "+15551230000"))

        val ring = requireNotNull(posted("s1")) { "no ring posted" }
        assertTrue("FLAG_INSISTENT", ring.flags and Notification.FLAG_INSISTENT != 0)
        assertEquals("incoming_calls_v2", ring.channelId)
    }

    @Test
    fun `the v2 calls channel rings with the ringtone and buzzes a second on, a second off`() {
        ensureChannels(context)

        val channel = requireNotNull(manager.getNotificationChannel("incoming_calls_v2")) { "no v2 channel" }
        assertEquals(NotificationManager.IMPORTANCE_HIGH, channel.importance)
        assertEquals(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), channel.sound)
        assertEquals(AudioAttributes.USAGE_NOTIFICATION_RINGTONE, channel.audioAttributes.usage)
        assertTrue(channel.shouldVibrate())
        assertArrayEquals(longArrayOf(0, 1000, 1000), channel.vibrationPattern)
    }

    @Test
    fun `the old calls channel is gone after ensureChannels`() {
        manager.createNotificationChannel(
            NotificationChannel("incoming_calls", "Incoming calls", NotificationManager.IMPORTANCE_HIGH),
        )

        ensureChannels(context)

        assertNull(manager.getNotificationChannel("incoming_calls"))
        assertNotNull(manager.getNotificationChannel("incoming_calls_v2"))
    }

    @Test
    fun `a member's choices on the old calls channel carry over`() {
        manager.createNotificationChannel(
            NotificationChannel("incoming_calls", "Incoming calls", NotificationManager.IMPORTANCE_LOW).apply {
                setSound(null, null)
                enableVibration(false)
            },
        )

        ensureChannels(context)

        val channel = requireNotNull(manager.getNotificationChannel("incoming_calls_v2")) { "no v2 channel" }
        assertEquals(NotificationManager.IMPORTANCE_LOW, channel.importance)
        assertNull("the member silenced it", channel.sound)
        assertFalse("the member turned vibration off", channel.shouldVibrate())
    }

    @Test
    fun `a blocked ring channel does not report that a ring was shown`() {
        manager.createNotificationChannel(
            NotificationChannel(ChannelIds.INCOMING_CALLS, "Incoming calls", NotificationManager.IMPORTANCE_NONE),
        )

        assertFalse(CallNotifier(context).showIncoming("blocked", "Sam", "+15551230000"))
        assertNull(posted("blocked"))
    }

    @Test
    fun `the silent connecting notice for an outbound dial does not repeat`() {
        CallNotifier(context).showConnecting("s2", "Sam")

        val connecting = requireNotNull(posted("s2")) { "no connecting notice posted" }
        assertEquals(0, connecting.flags and Notification.FLAG_INSISTENT)
    }

    @Test
    fun `Decline on the ring stops it`() {
        CallNotifier(context).showIncoming("s3", "Sam", "+15551230000")
        assertNotNull(posted("s3"))

        CallActionReceiver().onReceive(
            context,
            Intent(CallNotifier.ACTION_DECLINE).putExtra(CallNotifier.EXTRA_SESSION, "s3"),
        )

        assertNull(posted("s3"))
    }

    @Test
    fun `a ring is titled with the name, else the number as people write it`() {
        val notifier = CallNotifier(context)
        notifier.showIncoming("named", "Sam", "+14155550134")
        notifier.showIncoming("number", "+14155550134", "+14155550134")
        notifier.showIncoming("hidden", "", "")

        assertEquals("Sam", title("named"))
        assertEquals("(415) 555-0134", title("number"))
        assertEquals("Incoming call", title("hidden"))
    }

    @Test
    fun `learning the name changes the ring that is showing and keeps it ringing`() {
        val notifier = CallNotifier(context)
        notifier.showIncoming("s4", "", "+14155550134")
        notifier.updateIncoming("s4", "Sam", "+14155550134")

        assertEquals("Sam", title("s4"))
        val flags = posted("s4")!!.flags
        assertTrue("still rings until it is answered", flags and Notification.FLAG_INSISTENT != 0)
        assertEquals("Android silences an insistent ring whose update may not alert", 0, flags and Notification.FLAG_ONLY_ALERT_ONCE)

        notifier.cancelIncoming("s4")
        notifier.updateIncoming("s4", "Sam Again", "+14155550134")
        assertNull("a ring that ended does not come back", posted("s4"))
    }

    @Test
    fun `the call you are in uses the system's call notice with Hang up`() {
        val service = Robolectric.buildService(CallForegroundService::class.java)
        CallForegroundService.start(context, title = "Sam", sinceMs = 1_000L, ongoing = true)
        val request = shadowOf(context).nextStartedService
        service.create().get().onStartCommand(request, 0, 1)

        val notice = shadowOf(service.get()).lastForegroundNotification
        assertEquals("android.app.Notification\$CallStyle", notice.extras.getString(Notification.EXTRA_TEMPLATE))
        assertEquals(2, notice.extras.getInt(Notification.EXTRA_CALL_TYPE))
        assertEquals("ongoing_calls", notice.channelId)
        assertTrue(notice.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER))
        assertNotNull("a tap goes back to the call", notice.contentIntent)
        val hangUp = notice.extras.getParcelable(Notification.EXTRA_HANG_UP_INTENT, PendingIntent::class.java)
        assertEquals(CallNotifier.ACTION_HANG_UP, shadowOf(hangUp).savedIntent.action)
    }

    private fun title(session: String): String? =
        posted(session)?.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()
}
