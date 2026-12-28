package com.loonext.android.push

import com.loonext.android.core.model.MessageLocale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PushPayloadTest {
    @Test
    fun `only a fully scoped page offers acknowledgement`() {
        val data = mapOf(
            "kind" to PushKind.MISSED_CALL,
            "alert_id" to "aaaaaaaa-1111-2222-3333-444455556666",
            "action_company_id" to "bbbbbbbb-1111-2222-3333-444455556666",
            "action_user_id" to "cccccccc-1111-2222-3333-444455556666",
            "action_locale" to MessageLocale.FR_CA,
        )

        assertEquals(
            OnCallPushAction(
                data.getValue("alert_id"),
                data.getValue("action_company_id"),
                data.getValue("action_user_id"),
                MessageLocale.FR_CA,
            ),
            parsePush(data).onCallAction,
        )
        assertNull(parsePush(data - "action_user_id").onCallAction)
        assertNull(parsePush(data + ("alert_id" to "1-1-1-1-1")).onCallAction)

        val missedCall = parsePush(data + mapOf(
            "thread_action" to "missed_call",
            "action_conversation_id" to "dddddddd-1111-2222-3333-444455556666",
            "action_callback_number" to "+16135551000",
        ))
        assertEquals(parsePush(data).onCallAction, missedCall.onCallAction)
        assertEquals("+16135551000", (missedCall.threadActions as ThreadPushActions.MissedCall).number)
    }

    @Test
    fun `reply requires both a scoped message and explicit permission`() {
        val payload = mapOf(
            "thread_action" to "message",
            "action_company_id" to "aaaaaaaa-1111-2222-3333-444455556666",
            "action_user_id" to "bbbbbbbb-1111-2222-3333-444455556666",
            "action_conversation_id" to "cccccccc-1111-2222-3333-444455556666",
            "action_message_id" to "dddddddd-1111-2222-3333-444455556666",
            "action_sender" to "Dana",
        )
        assertFalse((parsePush(payload).threadActions as ThreadPushActions.Message).canReply)
        assertTrue((parsePush(payload + ("can_reply" to "true")).threadActions as ThreadPushActions.Message).canReply)
        assertNull(parsePush(payload - "action_user_id").threadActions)
    }

    // --- parsePush ---

    @Test
    fun `only the open conversation suppresses customer messages`() {
        val message = parsePush(mapOf("url" to "/inbox/c1"))
        val mention = parsePush(mapOf("url" to "/inbox/c1?message=m1", "tag" to "mention:m1"))
        val missed = parsePush(mapOf("url" to "/inbox/c1", "kind" to PushKind.MISSED_CALL))

        assertTrue(isMessageForOpenConversation(message, "c1"))
        assertFalse(isMessageForOpenConversation(message, "c2"))
        assertFalse(isMessageForOpenConversation(message, null))
        assertFalse(isMessageForOpenConversation(mention, "c1"))
        assertFalse(isMessageForOpenConversation(missed, "c1"))
    }

    @Test
    fun `message push lands on the messages channel with a conversation tag`() {
        val content = parsePush(
            mapOf(
                "title" to "New text from Dana",
                "body" to "Can you come by Thursday?",
                "url" to "$APP_ORIGIN/inbox/1f0f7a5e-1111-2222-3333-444455556666",
            ),
        )

        assertEquals(ChannelIds.MESSAGES, content.channelId)
        assertEquals("conversation:1f0f7a5e-1111-2222-3333-444455556666", content.tag)
        assertEquals("New text from Dana", content.title)
        assertEquals("Can you come by Thursday?", content.body)
        assertNull(content.kind)
    }

    @Test
    fun `call push is high-urgency channel with a per-session tag and session id`() {
        val content = parsePush(
            mapOf(
                "kind" to "call",
                "title" to "Incoming call",
                "body" to "(415) 555-0134",
                "url" to "/calls?call=50000000-0000-4000-8000-000000000004",
            ),
        )

        assertTrue(content.isCall)
        assertEquals(ChannelIds.INCOMING_CALLS, content.channelId)
        assertEquals("call:50000000-0000-4000-8000-000000000004", content.tag)
        assertEquals("50000000-0000-4000-8000-000000000004", content.callSessionId)
        assertEquals("$APP_ORIGIN/calls?call=50000000-0000-4000-8000-000000000004", content.url)
    }

    @Test
    fun `call push says who is calling, and says nothing when nobody knows`() {
        val known = parsePush(
            mapOf(
                "title" to "Incoming call",
                "body" to "+14155550134",
                "url" to "/calls?call=s1",
                "kind" to "call",
                "caller_name" to "Dana Fix-It",
                "caller_number" to "+14155550134",
            ),
        )
        assertEquals("Dana Fix-It", known.callerName)
        assertEquals("+14155550134", known.callerNumber)

        val hidden = parsePush(mapOf("title" to "Incoming call", "url" to "/calls?call=s1", "kind" to "call"))
        assertNull(hidden.callerName)
        assertNull(hidden.callerNumber)
    }

    @Test
    fun `a call rings under whatever name the server gave it`() {
        for (session in listOf("v3:leg-1_a", "sess.2")) {
            val link = "/calls?call=${java.net.URLEncoder.encode(session, "UTF-8")}"
            for (kind in listOf(PushKind.CALL, PushKind.CALL_END)) {
                val content = parsePush(mapOf("kind" to kind, "url" to link))
                assertEquals(session, content.callSessionId)
                assertEquals("call:$session", content.tag)
            }
        }
    }

    @Test
    fun `transfer wake keeps the session tag and exposes the transfer id`() {
        val transferId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        val content = parsePush(mapOf(
            "kind" to "call",
            "title" to "Transfer from Sam",
            "url" to "/calls?call=50000000-0000-4000-8000-000000000004&transfer=$transferId",
        ))

        assertEquals("call:50000000-0000-4000-8000-000000000004", content.tag)
        assertEquals("50000000-0000-4000-8000-000000000004", content.callSessionId)
        assertEquals(transferId, content.transferId)
    }

    @Test
    fun `call_end shares the call's session tag and channel but is a revocation`() {
        val content = parsePush(
            mapOf(
                "kind" to "call_end",
                "url" to "/calls?call=50000000-0000-4000-8000-000000000004",
            ),
        )

        // calls-v3 §9.2: the tag IS the revocation key — a call_end cancels
        // the `call:<session>` tray entry by matching this exact tag.
        assertTrue(content.isCallEnd)
        assertFalse(content.isCall)
        assertEquals("call:50000000-0000-4000-8000-000000000004", content.tag)
        assertEquals(ChannelIds.INCOMING_CALLS, content.channelId)
        assertEquals("50000000-0000-4000-8000-000000000004", content.callSessionId)
    }

    @Test
    fun `a call and its call_end resolve to the exact same coalescing tag`() {
        val ring = parsePush(mapOf("kind" to "call", "url" to "/calls?call=sess-9"))
        val end = parsePush(mapOf("kind" to "call_end", "url" to "/calls?call=sess-9"))

        assertEquals(ring.tag, end.tag)
    }

    @Test
    fun `two concurrent calls get two distinct tags`() {
        val first = parsePush(mapOf("kind" to "call", "url" to "/calls?call=sess-1"))
        val second = parsePush(mapOf("kind" to "call", "url" to "/calls?call=sess-2"))

        assertTrue(first.tag != second.tag)
    }

    @Test
    fun `missed_call kind routes to the missed calls channel`() {
        val content = parsePush(
            mapOf(
                "kind" to "missed_call",
                "title" to "Missed call from Dana",
                "body" to "We sent them a text.",
                "url" to "/inbox/conv-9",
            ),
        )

        assertEquals(ChannelIds.MISSED_CALLS, content.channelId)
        assertEquals("conversation:conv-9", content.tag)
    }

    @Test
    fun `on-call pages and escalations route to the urgent channel`() {
        val page = parsePush(mapOf(
            "kind" to "missed_call",
            "alert_id" to "alert-1",
            "url" to "/inbox/conv-9",
        ))
        val escalation = parsePush(mapOf(
            "kind" to "escalation",
            "alert_id" to "alert-1",
            "url" to "/inbox/conv-9",
        ))
        assertEquals(ChannelIds.EMERGENCY, page.channelId)
        assertEquals(ChannelIds.EMERGENCY, escalation.channelId)
    }

    @Test
    fun `task_due kind routes to the task reminders channel`() {
        // A busy inbox is the first thing someone mutes, and a due-date
        // reminder is time-critical in a way an inbox notification is not.
        val content = parsePush(
            mapOf(
                "kind" to "task_due",
                "title" to "Replace the outdoor tap",
                "body" to "Due in 30 min",
                "url" to "/inbox/conv-4",
            ),
        )

        assertEquals(ChannelIds.TASK_REMINDERS, content.channelId)
    }

    @Test
    fun `saved voicemail uses the calls channel and the thread tag`() {
        val content = parsePush(mapOf("kind" to "voicemail", "url" to "/inbox/conv-9"))
        assertEquals(ChannelIds.MISSED_CALLS, content.channelId)
        assertEquals("conversation:conv-9", content.tag)
    }

    @Test
    fun `being handed work routes to the assignments channel`() {
        // #515. Separate from Messages for the same reason task reminders are:
        // the inbox is the first thing a busy crew silences, and somebody
        // putting a job on your name is the alert that must survive that.
        val thread = parsePush(
            mapOf(
                "kind" to "conversation_assigned",
                "title" to "Sam assigned you a conversation",
                "body" to "Dana Reyes",
                "url" to "/inbox/conv-4",
            ),
        )
        val task = parsePush(
            mapOf(
                "kind" to "task_assigned",
                "title" to "Sam assigned you a task",
                "body" to "Re-pipe the basement",
                "url" to "/tasks/task-2",
            ),
        )

        assertEquals(ChannelIds.ASSIGNMENTS, thread.channelId)
        assertEquals(ChannelIds.ASSIGNMENTS, task.channelId)
    }

    @Test
    fun `a change to a followed task rides the assignments channel and opens the task`() {
        // #689 D: the same channel as being handed work, so a crew that mutes the
        // inbox keeps hearing that a job they follow was finished.
        val update = parsePush(
            mapOf(
                "kind" to "task_update",
                "title" to "Dana finished a task",
                "body" to "Re-pipe the basement",
                "url" to "/tasks/task-2",
                "tag" to "task-update:task-2:completed",
            ),
        )

        assertEquals(ChannelIds.ASSIGNMENTS, update.channelId)
        assertEquals("$APP_ORIGIN/tasks/task-2", update.url)
        assertEquals("task-update:task-2:completed", update.tag)
    }

    @Test
    fun `an urgent text routes to its own channel, not Messages`() {
        // #564: it used to land on Messages at ordinary importance — buzzing no
        // louder than "on my way?" and silenced by the same switch — while the
        // reply we send that customer says the crew has been alerted.
        val content = parsePush(
            mapOf(
                "kind" to "emergency",
                "title" to "EMERGENCY from Maria Alvarez",
                "body" to "URGENT no heat",
                "url" to "/inbox/conv-9",
            ),
        )

        assertEquals(ChannelIds.EMERGENCY, content.channelId)
        assertEquals(PushKind.EMERGENCY, content.kind)
    }

    @Test
    fun `money moving routes to Payments, whichever way it moved`() {
        // #607 option B. All three outcomes share one kind because they share
        // one destination: a refund on a channel the deposit is not would be a
        // switch somebody could silence without ever knowing they had.
        val paid = parsePush(
            mapOf(
                "kind" to "payment",
                "title" to "Maria Alvarez paid \$250",
                "body" to "Deposit for the driveway",
                "url" to "/inbox/conv-9",
                "tag" to "payment:paid:req-1",
            ),
        )
        val disputed = parsePush(
            mapOf(
                "kind" to "payment",
                "title" to "Maria Alvarez's bank pulled back \$250",
                "body" to "Deposit for the driveway",
                "url" to "/inbox/conv-9",
                "tag" to "payment:disputed:req-1",
            ),
        )

        assertEquals(ChannelIds.PAYMENTS, paid.channelId)
        assertEquals(ChannelIds.PAYMENTS, disputed.channelId)
        assertEquals(PushKind.PAYMENT, paid.kind)
        // The server's per-outcome tag survives: a refund must not replace the
        // "paid" alert it followed, because both are facts the crew needs.
        assertEquals("payment:paid:req-1", paid.tag)
        assertEquals("payment:disputed:req-1", disputed.tag)
    }

    @Test
    fun `an ordinary text stays on Messages`() {
        // The other half of the pairing. Everything on the loud channel is a
        // channel everybody mutes, which tells nobody anything.
        val content = parsePush(
            mapOf(
                "title" to "Maria Alvarez",
                "body" to "on my way?",
                "url" to "/inbox/conv-9",
            ),
        )

        assertEquals(ChannelIds.MESSAGES, content.channelId)
        assertNull(content.kind)
    }

    @Test
    fun `the urgent channel is not the ringing channel`() {
        // Borrowing INCOMING_CALLS would give a text a ringtone, and would mean
        // somebody who silences ringing silences this too.
        assertNotEquals(ChannelIds.EMERGENCY, ChannelIds.INCOMING_CALLS)
        assertNotEquals(ChannelIds.EMERGENCY, ChannelIds.MESSAGES)
    }

    @Test
    fun `a hand-off keeps the server's collapse identity, not the url's`() {
        // The server keys a hand-off per THING (`assigned:conversation:<id>`)
        // so a re-assignment replaces its own earlier alert — and, critically,
        // so it never collides with an incoming text on the same thread, whose
        // tag is `conversation:<id>`.
        val handoff = parsePush(
            mapOf(
                "kind" to "conversation_assigned",
                "url" to "/inbox/conv-7",
                "tag" to "assigned:conversation:conv-7",
            ),
        )
        val text = parsePush(mapOf("title" to "Dana", "url" to "/inbox/conv-7"))

        assertEquals("assigned:conversation:conv-7", handoff.tag)
        assertEquals("conversation:conv-7", text.tag)
    }

    @Test
    fun `a task reminder never replaces a text from the same customer`() {
        // The reminder deep-links to the job over its customer's thread, so a
        // conversation-keyed tag would let the two cancel each other out.
        val reminder = parsePush(
            mapOf(
                "kind" to "task_due",
                "title" to "Replace the outdoor tap",
                "body" to "Due in 30 min",
                "url" to "/inbox/conv-7?task=task-3",
            ),
        )
        val text = parsePush(
            mapOf("title" to "Dana", "body" to "On my way", "url" to "/inbox/conv-7"),
        )

        assertEquals("task:task-3", reminder.tag)
        assertEquals("conversation:conv-7", text.tag)
    }

    @Test
    fun `an unknown kind still lands somewhere rather than being dropped`() {
        // A newer server than this build: render it on the general channel.
        val content = parsePush(
            mapOf("kind" to "something_new", "title" to "Hi", "url" to "/inbox/c"),
        )

        assertEquals(ChannelIds.MESSAGES, content.channelId)
        assertEquals("Hi", content.title)
    }

    @Test
    fun `empty payload degrades to a calm generic notice, never dropped`() {
        val content = parsePush(emptyMap())

        assertEquals("Loonext", content.title)
        assertEquals("You have a new notification.", content.body)
        assertNull(content.url)
        assertEquals(ChannelIds.MESSAGES, content.channelId)
    }

    @Test
    fun `call push with no url still rings with a fallback tag`() {
        val content = parsePush(mapOf("kind" to "call"))

        assertTrue(content.isCall)
        assertEquals("Incoming call", content.title)
        assertEquals(ChannelIds.INCOMING_CALLS, content.channelId)
        assertEquals("call:$FALLBACK_DEEP_LINK", content.tag)
        assertNull(content.callSessionId)
    }

    @Test
    fun `blank title and body fall back without touching a valid url`() {
        val content = parsePush(mapOf("title" to "  ", "body" to "", "url" to "/inbox/c1"))

        assertEquals("Loonext", content.title)
        assertEquals("You have a new notification.", content.body)
        assertEquals("$APP_ORIGIN/inbox/c1", content.url)
    }

    @Test
    fun `missing push copy follows the reader locale`() {
        val generic = parsePush(emptyMap(), MessageLocale.FR_CA)
        val call = parsePush(mapOf("kind" to PushKind.CALL), MessageLocale.FR_CA)

        assertEquals("Vous avez une nouvelle notification.", generic.body)
        assertEquals("Appel entrant", call.title)
        assertEquals("Quelqu'un appelle votre numéro d'affaires.", call.body)
    }

    // --- normalizeDeepLink ---

    @Test
    fun `relative paths resolve against the app origin`() {
        assertEquals(
            "$APP_ORIGIN/inbox/abc",
            normalizeDeepLink("/inbox/abc"),
        )
    }

    @Test
    fun `legacy conversations paths normalize to inbox`() {
        assertEquals(
            "$APP_ORIGIN/inbox/abc",
            normalizeDeepLink("$APP_ORIGIN/conversations/abc"),
        )
        assertEquals(
            "$APP_ORIGIN/inbox/abc",
            normalizeDeepLink("/conversations/abc"),
        )
    }

    @Test
    fun `query strings survive for the calls wake link`() {
        assertEquals(
            "$APP_ORIGIN/calls?call=sess-1",
            normalizeDeepLink("$APP_ORIGIN/calls?call=sess-1"),
        )
    }

    @Test
    fun `foreign origins do not navigate`() {
        assertNull(normalizeDeepLink("https://evil.example.com/inbox/x"))
        assertNull(normalizeDeepLink("http://$APP_HOST/inbox/x"))
        assertNull(normalizeDeepLink("//evil.example.com/inbox/x"))
    }

    @Test
    fun `garbage and blanks do not navigate`() {
        assertNull(normalizeDeepLink(null))
        assertNull(normalizeDeepLink("   "))
        assertNull(normalizeDeepLink("::not a url::"))
        assertNull(normalizeDeepLink(APP_ORIGIN))
    }

    // --- coalescingTag ---

    @Test
    fun `repeat pushes for one thread coalesce on one tag`() {
        val url = requireNotNull(normalizeDeepLink("/inbox/conv-1"))

        assertEquals(coalescingTag(null, url), coalescingTag("missed_call", url))
    }

    @Test
    fun `non-thread links tag per deep link`() {
        val tag = coalescingTag(null, "https://app.loonext.com/tasks")

        assertEquals("notice:https://app.loonext.com/tasks", tag)
    }

    @Test
    fun `the server's tag wins, so a mention is not erased by the thread`() {
        // The server keys a mention on the NOTE (#266): two asks in one thread
        // are two separate asks. Deriving the tag from the url collapsed them
        // onto the conversation, so the second replaced the first — and the
        // customer's next text replaced the mention entirely.
        val url = "$APP_ORIGIN/inbox/conv-1"
        val first = parsePush(mapOf("url" to url, "tag" to "mention:note-1"))
        val second = parsePush(mapOf("url" to url, "tag" to "mention:note-2"))
        val text = parsePush(mapOf("url" to url, "tag" to "conversation:conv-1"))

        assertEquals("mention:note-1", first.tag)
        assertEquals("mention:note-2", second.tag)
        assertNotEquals(first.tag, text.tag)
        // Repeat texts in one thread still collapse — that key is per thread.
        assertEquals(text.tag, parsePush(mapOf("url" to url, "tag" to "conversation:conv-1")).tag)
    }

    @Test
    fun `a call keeps its session tag whatever the server sends`() {
        // `call:<session>` is the key call_end cancels by (§9.2); overriding it
        // would leave the ring on screen after the call is over.
        val ring = parsePush(
            mapOf("kind" to "call", "url" to "/calls?call=sess-A", "tag" to "conversation:conv-1"),
        )

        assertEquals("call:sess-A", ring.tag)
    }

    @Test
    fun `a blank server tag falls back to the url-derived one`() {
        val url = "$APP_ORIGIN/inbox/conv-1"

        assertEquals("conversation:conv-1", parsePush(mapOf("url" to url, "tag" to "  ")).tag)
        assertEquals("conversation:conv-1", parsePush(mapOf("url" to url)).tag)
    }

    // --- queryParam ---

    @Test
    fun `queryParam reads the first value and decodes it`() {
        assertEquals("a b", queryParam("https://app.loonext.com/x?call=a%20b&other=1", "call"))
        assertNull(queryParam("https://app.loonext.com/x?other=1", "call"))
        assertNull(queryParam("https://app.loonext.com/x?call=", "call"))
    }
}
