package com.loonext.android.a11y

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.CallEnd
import androidx.compose.material.icons.outlined.Dialpad
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.ContactSummary
import com.loonext.android.core.model.ConversationListItem
import com.loonext.android.core.model.ConversationSnippet
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.model.NotificationItem
import com.loonext.android.core.model.NotificationType
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.Task
import com.loonext.android.features.auth.AuthFrontDoorPreviewBody
import com.loonext.android.features.auth.AuthScreen
import com.loonext.android.features.calls.CallerAvatar
import com.loonext.android.features.calls.ControlCircle
import com.loonext.android.features.calls.EndCallPill
import com.loonext.android.features.calls.RingActionCircle
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.ComposerState
import com.loonext.android.features.compose.ThreadComposer
import com.loonext.android.features.contacts.ContactRow
import com.loonext.android.features.inbox.InboxAuditBody
import com.loonext.android.features.notifications.NotificationGroup
import com.loonext.android.features.notifications.NotificationRow
import com.loonext.android.features.settings.DayForm
import com.loonext.android.features.settings.SettingsIndex
import com.loonext.android.features.settings.WeekdayRow
import com.loonext.android.features.shell.ConversationsHeader
import com.loonext.android.features.shell.ShellTab
import com.loonext.android.features.tasks.TaskListRow
import com.loonext.android.features.tasks.noTaskRowActions
import com.loonext.android.features.tasks.taskWhen
import com.loonext.android.features.thread.MessageBubble
import com.loonext.android.features.thread.PendingBubble
import com.loonext.android.features.thread.PendingSend
import com.loonext.android.features.thread.PickedMention
import com.loonext.android.features.thread.TimeHeadingLine
import com.loonext.android.ui.common.PreviewHarness
import com.loonext.android.ui.common.previewCompany
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import java.io.File
import java.time.ZoneOffset
import java.time.ZonedDateTime
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The primary flows (sign in, inbox, thread and composer, call controls, tasks,
 * settings) through [SemanticsAudit], drawn from the shipping composables with
 * fixture data, at the default text size and at Android's largest (200%). Fails
 * on a nameless control, a target under 44dp, a control off the screen,
 * text under WCAG contrast, or text cut off. At 200% each surface is also saved
 * to build/screenshots for a person to look at. Not TalkBack: spoken output
 * stays a manual pass.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h1400dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class AccessibilityAuditTest(private val fontScale: Float) {

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "font scale {0}")
        fun fontScales() = listOf(arrayOf<Any>(1f), arrayOf<Any>(2f))
    }

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    /** One row by itself: what it says is whole and named. Its height is its list's business. */
    private fun words(surface: String, content: @Composable () -> Unit) =
        audit(surface, setOf("WordBroken", "TextClipped", "SpeakableTextPresent", "RoleMissing"), content)

    private fun audit(surface: String, checks: Set<String>? = null, content: @Composable () -> Unit) {
        show {
            LoonextTheme {
                Box(Modifier.width(360.dp).background(MaterialTheme.colorScheme.background)) { content() }
            }
        }
        report(surface, checks)
    }

    /** Sets the content at this run's text size. */
    private fun show(content: @Composable () -> Unit) {
        compose.setContent {
            val density = LocalDensity.current.density
            CompositionLocalProvider(LocalDensity provides Density(density, fontScale)) { content() }
        }
    }

    private fun report(name: String, checks: Set<String>? = null) {
        compose.waitForIdle()
        val surface = if (fontScale == 1f) name else "$name-fontscale" + fontScale.toInt()
        if (fontScale != 1f) writePng(compose.onRoot().captureToImage().asAndroidBitmap(), "a11y-$surface")
        val failures = SemanticsAudit.audit(compose).failures.filter { checks == null || it.check in checks }
        println("A11Y-AUDIT $surface: ${failures.size} failures")
        failures.forEach { println("A11Y-AUDIT   FAIL $it") }
        assertTrue("$surface:\n" + failures.joinToString("\n"), failures.isEmpty())
    }

    // --- sign in -------------------------------------------------------------

    @Test fun `sign in`() = audit("sign-in") { AuthFrontDoorPreviewBody(AuthScreen.Login) }

    @Test fun `sign up`() = audit("sign-up") { AuthFrontDoorPreviewBody(AuthScreen.SignUp) }

    @Test fun `forgot password`() = audit("forgot") { AuthFrontDoorPreviewBody(AuthScreen.Forgot) }

    @Test fun `code from the email`() = audit("email-code") { AuthFrontDoorPreviewBody(AuthScreen.SignUpCode) }

    // --- inbox -----------------------------------------------------------------

    @Test fun `inbox list`() = audit("inbox") {
        InboxAuditBody(
            listOf(
                conversation("c1", "Dana Whitcomb", unread = true, snippet = "Can you come by Tuesday morning?"),
                conversation("c2", null, unread = false, snippet = "Thanks, payment sent.", closed = true),
            ),
        )
    }

    @Test fun `compact inbox list`() {
        show {
            LoonextTheme {
                InboxAuditBody(listOf(conversation("c1", "Dana Whitcomb", true, "Can you come by Tuesday morning?")))
            }
        }
        compose.onNode(hasContentDescription("Display options", substring = true) and hasClickAction()).performClick()
        compose.onNode(hasText("Compact") and hasClickAction()).performClick()
        report("compact-inbox")
    }

    @Test fun `the list picker says what is listed`() {
        show {
            LoonextTheme { InboxAuditBody(listOf(conversation("c1", "Dana Whitcomb", true, "Hi"))) }
        }
        val status = compose.onNode(hasContentDescription("Inbox: Open") and hasClickAction())
        status.performClick()
        compose.onNode(hasText("Closed") and hasClickAction()).assertExists()
    }

    @Test fun `the parts of the inbox`() = partsOfTheInbox("inbox-parts", MessageLocale.EN)

    @Test fun `the parts of the inbox in French`() = partsOfTheInbox("inbox-parts-fr", MessageLocale.FR_CA)

    private fun partsOfTheInbox(name: String, locale: String) = words(name) {
        CompositionLocalProvider(LocalAppLocale provides locale) {
            ConversationsHeader(emptyList(), null, {}, ShellTab.Inbox, {}, scheduledOpen = false, onOpenScheduled = {})
        }
    }

    // --- rows with a name, a number and a time -----------------------------------

    @Test fun `a contact's number and time`() = words("contact-row") {
        ContactRow(
            Contact(
                id = "p1",
                phone_e164 = "+14155550134",
                name = "Dana Whitcomb",
                last_activity_at = "2026-07-15T12:00:00Z",
                created_at = "2026-07-14T12:00:00Z",
                updated_at = "2026-07-15T12:00:00Z",
            ),
            onClick = {},
            onHold = {},
        )
    }

    @Test fun `a notification and its time`() = words("notification-row") {
        NotificationRow(
            NotificationGroup(
                NotificationItem(
                    id = "n1",
                    type = NotificationType.MISSED_CALL,
                    created_at = "2026-07-15T12:00:00Z",
                    contact = ContactSummary(id = "p1", name = null, phone_e164 = "+14155550134"),
                ),
            ),
            onTap = {},
        )
    }

    @Test fun `a day's business hours`() = words("weekday-row") {
        WeekdayRow(DayForm("wed", enabled = true, open = "08:00", close = "17:00"), enabled = true) {}
    }

    // --- thread and composer ---------------------------------------------------

    @Test fun `thread messages`() = audit("thread") {
        Column(Modifier.fillMaxWidth()) {
            TimeHeadingLine("Today 8:27 AM")
            bubble(message("m1", MessageDirection.INBOUND, "Can you come by Tuesday?"))
            bubble(message("m2", MessageDirection.OUTBOUND, "Yes, 9am works.", MessageStatus.DELIVERED))
            bubble(message("m3", MessageDirection.OUTBOUND, "On my way.", MessageStatus.FAILED))
            bubble(message("m4", MessageDirection.NOTE, "Gate code is 4411."))
            PendingBubble(
                PendingSend("p1", "Sending this", 0, "2026-07-15T12:02:00Z", "k1", queued = true),
            )
        }
    }

    @Test fun composer() = audit("composer") {
        ThreadComposer(
            state = ComposerState("audit", NoDrafts),
            noteOnly = false,
            banner = null,
            contactName = "Dana Whitcomb",
            businessName = "Loonext Fencing",
            loadTemplates = { emptyList() },
            onSendText = { _, _, _, _ -> true },
            onSaveNote = { _, _, _, _ -> },
            onNotice = {},
        )
    }

    // --- calls -------------------------------------------------------------------

    @Test fun `answer or decline a ringing call`() = audit("ringing") {
        Column(
            Modifier.fillMaxWidth().padding(22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            CallerAvatar("Jordan Lee", size = 96.dp, ringing = true)
            Spacer(Modifier.height(24.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                RingActionCircle(
                    icon = Icons.Outlined.CallEnd,
                    label = t("contactsTasks.decline"),
                    container = MaterialTheme.colorScheme.error,
                    content = MaterialTheme.colorScheme.onError,
                    labelColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    labelWeight = FontWeight.SemiBold,
                    size = 64.dp,
                    onClick = {},
                )
                RingActionCircle(
                    icon = Icons.Outlined.Call,
                    label = t("contactsTasks.answer"),
                    container = MaterialTheme.colorScheme.tertiary,
                    content = MaterialTheme.colorScheme.onTertiary,
                    labelColor = MaterialTheme.colorScheme.onBackground,
                    labelWeight = FontWeight.Bold,
                    size = 64.dp,
                    onClick = {},
                )
            }
        }
    }

    @Test fun `in-call controls`() = audit("in-call") {
        Column(
            Modifier.fillMaxWidth().padding(22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            CallerAvatar("Jordan Lee", size = 96.dp, badge = true)
            Spacer(Modifier.height(24.dp))
            Row(Modifier.fillMaxWidth()) {
                ControlCircle(
                    Icons.Outlined.Mic,
                    t("contactsTasks.mute"),
                    onClick = {},
                    contentDescription = t("contactsTasks.mute"),
                    modifier = Modifier.weight(1f),
                )
                ControlCircle(
                    Icons.Outlined.Dialpad,
                    t("contactsTasks.keypad"),
                    onClick = {},
                    contentDescription = t("contactsTasks.keypad"),
                    modifier = Modifier.weight(1f),
                )
                ControlCircle(
                    Icons.Outlined.Pause,
                    t("contactsTasks.hold"),
                    onClick = {},
                    contentDescription = t("contactsTasks.hold"),
                    active = true,
                    modifier = Modifier.weight(1f),
                )
            }
            Spacer(Modifier.height(18.dp))
            EndCallPill(onClick = {}, label = t("contactsTasks.endCall"), modifier = Modifier.fillMaxWidth())
        }
    }

    // --- tasks -------------------------------------------------------------------

    @Test fun `complete a task`() = audit("tasks") {
        Column(Modifier.fillMaxWidth()) {
            val now = ZonedDateTime.of(2026, 7, 15, 12, 0, 0, 0, ZoneOffset.UTC)
            for (task in listOf(
                task("t1", "Measure the back fence before the quote", due = "2026-07-16T15:00:00Z"),
                task("t2", "Send the invoice", done = true),
            )) {
                TaskListRow(task, time = taskWhen(task, now), now = now, actions = noTaskRowActions)
            }
        }
    }

    // --- settings ----------------------------------------------------------------

    @Test fun `settings index`() {
        show {
            PreviewHarness {
                SettingsIndex(
                    company = previewCompany(),
                    me = previewMe(),
                    role = "owner",
                    onHandOver = {},
                    unsentCount = { 0 },
                    onOpen = {},
                )
            }
        }
        report("settings")
    }

    // --- fixtures ------------------------------------------------------------------

    private fun writePng(bitmap: Bitmap, name: String) {
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun task(id: String, title: String, due: String? = null, done: Boolean = false) = Task(
        id = id,
        company_id = "co",
        message_id = "m-$id",
        conversation_id = "c1",
        title = title,
        assigned_user_id = if (done) null else "u1",
        due_at = due,
        created_by_user_id = "u1",
        created_at = "2026-07-15T12:00:00Z",
        updated_at = "2026-07-15T12:00:00Z",
        done = done,
        status = if (done) "done" else "open",
    )

    private object NoDrafts : ComposerDrafts {
        override suspend fun load(conversationId: String) = ""
        override suspend fun save(conversationId: String, text: String) = Unit
        override suspend fun clear(conversationId: String) = Unit
        override suspend fun loadMentions(conversationId: String) = emptyList<PickedMention>()
        override suspend fun saveMentions(conversationId: String, mentions: List<PickedMention>) = Unit
    }

    private fun message(id: String, direction: String, body: String, status: String? = null) = Message(
        id = id,
        conversation_id = "c1",
        direction = direction,
        body = body,
        status = status,
        created_at = "2026-07-15T12:00:00Z",
    )

    @Composable
    private fun bubble(message: Message) {
        MessageBubble(
            message = message,
            authorName = "Dana",
            onPress = {},
            onRetry = {},
            mintAttachmentUrl = { "" },
            onOpenAttachment = {},
        )
    }

    private fun conversation(
        id: String,
        name: String?,
        unread: Boolean,
        snippet: String,
        closed: Boolean = false,
    ) = ConversationListItem(
        id = id,
        company_id = "co",
        contact_id = "p-$id",
        phone_number_id = "n1",
        status = if (closed) "closed" else "open",
        is_spam = false,
        last_message_at = "2026-07-15T12:00:00Z",
        created_at = "2026-07-14T12:00:00Z",
        updated_at = "2026-07-15T12:00:00Z",
        contact = ContactSummary(id = "p-$id", name = name, phone_e164 = "+14155550134"),
        tags = if (unread) listOf(Tag(id = "t1", name = "Estimate", color = "#66801F")) else emptyList(),
        unread = unread,
        last_message = ConversationSnippet(
            id = "m-$id",
            direction = "inbound",
            body = snippet,
            created_at = "2026-07-15T12:00:00Z",
            has_attachments = false,
        ),
    )
}
