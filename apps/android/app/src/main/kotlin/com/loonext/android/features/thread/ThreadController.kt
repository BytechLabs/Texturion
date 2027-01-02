package com.loonext.android.features.thread

import android.content.Context
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.oncall.OnCall
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.data.MeRepository
import com.loonext.android.core.data.StoreCache
import com.loonext.android.core.model.OutboundMedia
import com.loonext.android.core.model.Attachment
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.model.BlockedSender
import com.loonext.android.core.snooze.DeferralKind
import com.loonext.android.core.snooze.SnoozeLead
import com.loonext.android.core.snooze.snoozeReturnLabel
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.ConversationStatus
import com.loonext.android.core.model.Contact
import com.loonext.android.core.model.Conversation
import com.loonext.android.core.model.ConversationDetail
import com.loonext.android.core.model.LeadSource
import com.loonext.android.core.model.ConversationEvent
import com.loonext.android.core.model.ConversationListItem
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.MessageTaskLink
import com.loonext.android.core.model.ScheduledMessage
import com.loonext.android.core.scheduled.ScheduledSend
import com.loonext.android.features.compose.ScheduleOutcome
import com.loonext.android.core.model.Tag
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.ThreadSummary
import com.loonext.android.core.model.standing
import com.loonext.android.core.model.Usage
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.realtime.RealtimeEvent
import com.loonext.android.features.tasks.TextQuestion
import com.loonext.android.features.compose.StagedFile
import com.loonext.android.features.compose.StagedPhoto
import com.loonext.android.features.compose.forOutbox
import com.loonext.android.features.tasks.VisitOffer
import com.loonext.android.features.tasks.whoOptedOut
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.userMessage
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** One-shot snackbar payload (id makes repeats re-fire the effect). */
data class ThreadNotice(
    val id: Long,
    val text: String,
    val actionLabel: String? = null,
    val action: (() -> Unit)? = null,
    /** #710: a delete notice's second action, "View Trash". Null on every other notice. */
    val trashLabel: String? = null,
)

internal fun quietHoursOutcome(cause: Exception): ScheduleOutcome.NeedsQuietHoursConfirm? {
    val error = cause as? ApiException ?: return null
    if (error.code != ApiErrorCode.QUIET_HOURS_CONFIRMATION_REQUIRED) return null
    val hour = error.messageVars["hour"]?.toIntOrNull()?.takeIf { it in 0..23 }
    return ScheduleOutcome.NeedsQuietHoursConfirm(hour)
}

/**
 * The reopen-instantly snapshot (#176): everything the header + timeline need
 * to paint in the first frame, cached under [CacheKeys.thread]. Session-local
 * state (pending sends, drafts, contact-panel lists, per-note files) stays out
 * on purpose — pending sends resolve against the live process, and the panel
 * refreshes on every open by design.
 */
private data class ThreadSnapshot(
    val conversation: ConversationDetail,
    val messages: List<Message>,
    val messagesCursor: String?,
    val allMessagesLoaded: Boolean,
    val events: List<ConversationEvent>,
    val eventsCursor: String?,
    val eventsExhausted: Boolean,
    val pinnedMessages: List<Message>,
    val notes: List<Message>,
    val tasks: List<Task>?,
    val offers: List<VisitOffer>,
    val members: List<Member>,
    val contact: Contact?,
    val company: CompanyView?,
    val usage: Usage?,
)

/**
 * State + mutations for one conversation thread. Realtime payloads are treated
 * as ID-only routing hints — every update refetches through the authed API.
 */
@Stable
class ThreadController(
    private val repo: MessagingRepository,
    private val meRepo: MeRepository,
    private val appContext: Context,
    private val cache: StoreCache,
    val companyId: String,
    val conversationId: String,
    private val meUserId: String,
    private val scope: CoroutineScope,
    private val outboxCoordinator: OutboxCoordinator,
    /** What is dealt with here is no longer asked about at the foot of the app. */
    private val textQuestion: TextQuestion = TextQuestion(),
) {
    /**
     * #228 — the reader's language, for the sentences this controller writes
     * itself.
     *
     * A plain `var` kept current by the screen rather than a constructor
     * argument: the controller is remembered across recompositions on
     * (company, conversation), so a language changed in Settings while a thread
     * is open would otherwise keep speaking the old one until the thread was
     * closed and reopened. Null is English, which is what every non-UI caller
     * and every test gets.
     */
    var locale: String? = null

    var load by mutableStateOf<LoadState<Unit>>(LoadState.Loading)
        private set
    var conversation by mutableStateOf<ConversationDetail?>(null)
        private set
    var messages by mutableStateOf<List<Message>>(emptyList())
        private set
    /**
     * #691: this conversation went to the Trash from here. The screen keeps its
     * place and offers the Undo, because the thread is the one surface that
     * outlives the delete long enough for an Undo to be reachable.
     */
    var conversationDeleted by mutableStateOf(false)
        private set
    var messagesCursor by mutableStateOf<String?>(null)
        private set
    var allMessagesLoaded by mutableStateOf(false)
        private set
    var loadingOlder by mutableStateOf(false)
        private set

    /**
     * #718: the cursor toward newer messages. Non-null only while the loaded
     * window was opened around a message and ends below the newest one; null
     * means the list reaches the newest message, as it always did.
     */
    var newerCursor by mutableStateOf<String?>(null)
        private set
    var loadingNewer by mutableStateOf(false)
        private set

    /** The loaded window stops short of the newest message (opened at an older one). */
    val awayFromNewest: Boolean
        get() = newerCursor != null
    var events by mutableStateOf<List<ConversationEvent>>(emptyList())
        private set
    var pinnedMessages by mutableStateOf<List<Message>>(emptyList())
        private set

    /**
     * #247 — Lou's catch-up for this thread, once somebody has asked for one.
     *
     * Null until asked, and it stays null on its own: this is the largest input
     * the product sends, so it is never fetched speculatively when a thread
     * opens. NOT persisted in the snapshot either — a catch-up restored from
     * disk could describe a thread as it was before messages the reader can see
     * on screen, and a stale summary is the one failure this feature cannot
     * afford.
     */
    var summary by mutableStateOf<ThreadSummary?>(null)
        private set
    private var summaryHidden by mutableStateOf(false)
    val visibleSummary: ThreadSummary? get() = if (summaryHidden) null else summary
    var summarizing by mutableStateOf(false)
        private set
    var pendingSends by mutableStateOf<List<PendingSend>>(emptyList())
        private set

    /** The ids of notes whose files are still uploading. */
    var notesGettingFiles by mutableStateOf<Set<String>>(emptySet())
        private set

    /**
     * #233: texts written for this thread that have not gone yet.
     *
     * Kept OUT of [messages] and out of the reopen snapshot on purpose. A
     * scheduled message has no delivery status and may never become a message
     * at all, so anything that reads the timeline must not be able to see one —
     * showing an unsent message as sent is the worst failure this feature has.
     * It is also cheap to refetch, and a stale one restored from disk would
     * offer to cancel something that already went out.
     */
    var scheduled by mutableStateOf<List<ScheduledMessage>>(emptyList())
        private set

    /** The text this reader has just put off, until the screen has shown it and read it out. */
    var justScheduled by mutableStateOf<ScheduledMessage?>(null)

    var quoteChangedTick by mutableStateOf(0)
        private set

    /** Goes up when a text here failed, or went out after all: a quote or a payment request may have been in it. */
    var deliveryTick by mutableStateOf(0)
        private set

    /** Goes up when a task of this conversation changes, so On my way can look again. */
    var taskChangedTick by mutableStateOf(0)
        private set

    private data class ScheduleAttempt(
        val body: String,
        val media: List<OutboundMedia>,
        val sendAt: String,
        val key: String,
    )
    private var scheduleAttempt: ScheduleAttempt? = null

    private val outbox = outboxCoordinator.store
    var members by mutableStateOf<List<Member>>(emptyList())
        private set
    var contact by mutableStateOf<Contact?>(null)
        private set
    val threadOptedOut: Boolean? get() = conversation?.opted_out ?: contact?.opted_out
    val threadOptOutSource: String?
        get() = if (conversation?.opted_out != null) conversation?.opt_out_source else contact?.opt_out_source
    var company by mutableStateOf<CompanyView?>(null)
        private set

    /** #696: this thread's number on the block list, or null when it is not. */
    var blockedSender by mutableStateOf<BlockedSender?>(null)
        private set
    private var checkedSenderPhone by mutableStateOf<String?>(null)
    private val blockedSenderLock = Any()
    private var blockedSenderRevision = 0
    var usage by mutableStateOf<Usage?>(null)
        private set
    var notice by mutableStateOf<ThreadNotice?>(null)
        private set

    /** Bumps when an inbound message lands while this thread is open. */
    var newInboundTick by mutableStateOf(0)
        private set

    // --- Contact panel state (#165) — loaded lazily when the sheet opens. ---

    /** Prior conversations with this contact (current thread excluded). */
    var otherConversations by mutableStateOf<LoadState<List<ConversationListItem>>?>(null)
        private set

    /** The conversation's task checklist (T5.2). */
    var conversationTasks by mutableStateOf<LoadState<List<Task>>?>(null)
        private set

    /** D277: the times they were texted for those tasks, read with them. */
    internal var visitOffers by mutableStateOf<List<VisitOffer>>(emptyList())
        private set

    /** The time they picked is being booked. */
    internal var bookingPicked by mutableStateOf(false)
        private set

    private var loadedNotes by mutableStateOf<List<Message>>(emptyList())

    /** The crew's notes, newest first, whether or not the texts go back that far. */
    val notes: List<Message> by derivedStateOf {
        (messages.filter { it.direction == MessageDirection.NOTE } + loadedNotes)
            .distinctBy { it.id }
            .sortedByDescending { it.created_at }
    }

    /** When this member last had it open before now, so what was new then stays new until they leave. */
    var seenUntil by mutableStateOf<String?>(null)
        private set
    private var opened = false
    private var eventsCursor: String? = null
    var eventsExhausted by mutableStateOf(false)
        private set
    var loadingEvents by mutableStateOf(false)
        private set
    private var started = false
    private var noticeSeq = 0L
    private var convRefreshJob: Job? = null

    // #176 cache-first: reopening a conversation this process has already
    // loaded paints the timeline in the first frame — [start]'s initialLoad
    // then runs as a silent revalidation instead of a Loading gate. (This init
    // block must stay below every field it writes.)
    init {
        cache.flowOf<ThreadSnapshot>(CacheKeys.thread(companyId, conversationId)).value
            ?.let { restoreFromSnapshot(it) }
    }

    val newestMessageId: String?
        get() = messages.firstOrNull()?.id

    private fun notify(
        text: String,
        actionLabel: String? = null,
        trashLabel: String? = null,
        action: (() -> Unit)? = null,
    ) {
        notice = ThreadNotice(++noticeSeq, text, actionLabel, action, trashLabel)
    }

    /** Says what happened, with the way back beside it. */
    fun offerUndo(text: String, undo: () -> Unit) = notify(text, say("thread.undo"), action = undo)

    /** The question at the foot of the app was answered, and the text may be one of these. */
    suspend fun refreshAnswered() {
        runCatching { refreshScheduled() }
    }

    /** Work they said yes to got a day or was finished, or that was taken back. */
    fun workChanged() {
        taskChangedTick++
        scope.launch { refreshTasks() }
    }

    /** They were texted the times they can pick from. */
    fun offered(news: String) {
        notify(news)
        taskChangedTick++
        refreshAfterReconnect()
    }

    /** Books the time they answered with, when that couldn't happen by itself. */
    fun bookPicked(offerId: String) {
        if (bookingPicked) return
        bookingPicked = true
        scope.launch {
            try {
                val booked = repo.visitOffers(companyId).book(offerId)
                textQuestion.ask(companyId, setOf(booked.task_id), booked.offers, null)
                if (booked.offers.all { it.opted_out }) {
                    notify(whoOptedOut(booked.offers, locale ?: MessageLocale.EN) ?: say("contactsTasks.offerBooked"))
                }
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
            taskChangedTick++
            refreshTasks()
            bookingPicked = false
        }
    }

    /** One of our own sentences, in the reader's language. See [locale]. */
    private fun say(key: String, vararg vars: Pair<String, String>): String =
        AppStrings.translate(locale, key, vars.toMap())

    /**
     * #228 — a failure's sentence, in the reader's language.
     *
     * Every `catch` in this controller ends in a snackbar, and a snackbar is
     * read by the person holding the phone. `userMessage` defaults to English
     * because most of its callers are coroutines with no reader; this one HAS
     * one ([locale]), so it is passed rather than dropped. Null stays English,
     * which is what every test and every non-UI caller already gets.
     */
    private fun Throwable.userMessageForReader(): String =
        userMessage(locale ?: MessageLocale.EN)

    // --- Loading -------------------------------------------------------------

    fun start() {
        if (started) return
        started = true
        scope.launch { initialLoad() }
    }

    fun retryInitialLoad() {
        scope.launch { initialLoad() }
    }

    private suspend fun initialLoad() {
        // Seeded from a cached snapshot: keep painting it while this runs as a
        // silent revalidation — a miss must never cover data with an error.
        val seeded = load is LoadState.Ready
        if (!seeded) load = LoadState.Loading
        val detail = try {
            repo.detail(companyId, conversationId)
        } catch (cause: Exception) {
            if (!seeded) {
                load = LoadState.Failed(
                    cause.userMessageForReader(),
                    (cause as? ApiException)?.code,
                )
            }
            return
        }
        conversation = detail
        if (!opened) {
            seenUntil = detail.last_read_at
            opened = true
        }
        if (seeded) {
            // Merge page 1 instead of trimming — the snapshot may hold pages
            // the user had already scrolled back through.
            if (!awayFromNewest) {
                messages = mergeMessagesFirstPage(messages, detail.messages.data)
                val cursor = detail.messages.next_cursor
                if (messagesCursor == null && cursor != null && !allMessagesLoaded) {
                    messagesCursor = cursor
                }
            }
        } else {
            messages = detail.messages.data
            messagesCursor = detail.messages.next_cursor
            allMessagesLoaded = detail.messages.next_cursor == null
            load = LoadState.Ready(Unit)
        }
        persistSnapshot()

        markRead()
        scope.launch { restoreQueued() }

        // Secondary loads — quiet failures; they gate niceties, not the thread.
        scope.launch { runCatching { refreshEvents() } }
        scope.launch { runCatching { refreshPinned() } }
        scope.launch { refreshTasks() }
        scope.launch { runCatching { refreshNotes() } }
        scope.launch {
            runCatching { members = repo.members(companyId).data }
            persistSnapshot()
        }
        scope.launch { runCatching { refreshContact() } }
        scope.launch {
            runCatching { company = meRepo.me(companyId).company }
            persistSnapshot()
        }
        scope.launch {
            runCatching { usage = repo.usage(companyId) }
            persistSnapshot()
        }
        scope.launch { runCatching { refreshScheduled() } }
        scope.launch { runCatching { refreshBlocked() } }
    }

    private fun threadPhone(): String? =
        contact?.phone_e164 ?: conversation?.contact?.phone_e164

    val canLinkMessagePhones: Boolean
        get() = checkedSenderPhone != null && checkedSenderPhone == threadPhone() && blockedSender == null

    private suspend fun refreshBlocked() {
        val phone = threadPhone() ?: return
        val revision = synchronized(blockedSenderLock) { blockedSenderRevision }
        val sender = repo.blockedSenders(companyId, phone).firstOrNull { it.phone_e164 == phone }
        synchronized(blockedSenderLock) {
            if (revision != blockedSenderRevision) return
            blockedSender = sender
            checkedSenderPhone = phone
        }
    }

    private fun applyBlockChange(phone: String, sender: BlockedSender?) {
        synchronized(blockedSenderLock) {
            blockedSenderRevision++
            blockedSender = sender
            checkedSenderPhone = phone
        }
    }

    /** #696: future texts and calls from this number go straight to spam. */
    fun blockNumber() {
        val phone = threadPhone() ?: return
        scope.launch {
            try {
                applyBlockChange(phone, repo.blockSender(companyId, phone))
                notify(say("thread.numberBlocked"))
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    /** #694: mute for [duration] ("1h", "8h", "1w" or "forever"). */
    fun mute(duration: String) {
        val id = conversation?.id ?: return
        scope.launch {
            try {
                val state = repo.muteConversation(companyId, id, duration)
                applyMemberState(state.muted, state.muted_until, state.followed)
                notify(say("thread.mutedToast"))
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    fun unmute() {
        val current = conversation ?: return
        scope.launch {
            try {
                repo.unmuteConversation(companyId, current.id)
                applyMemberState(false, null, current.followed)
                notify(say("thread.unmutedToast"))
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    fun setFollowed(follow: Boolean) {
        val current = conversation ?: return
        scope.launch {
            try {
                repo.setFollowing(companyId, current.id, follow)
                applyMemberState(current.muted, current.muted_until, follow)
                notify(say(if (follow) "thread.followedToast" else "thread.unfollowedToast"))
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    private fun applyMemberState(muted: Boolean, mutedUntil: String?, followed: Boolean) {
        conversation = conversation?.copy(
            muted = muted,
            muted_until = mutedUntil,
            followed = followed,
        )
    }

    fun unblockNumber() {
        val blocked = blockedSender ?: return
        scope.launch {
            try {
                repo.unblockSender(companyId, blocked.id)
                applyBlockChange(blocked.phone_e164, null)
                notify(say("thread.numberUnblocked"))
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    /**
     * #233: what this thread still has queued.
     *
     * Live rows only — the finished ones are history, and the strip is about
     * what is coming. Re-read after every inbound, because the server HOLDS a
     * scheduled message the moment the customer replies, and a screen still
     * saying "Sending Tue, 8:00 AM" would be telling the crew something that
     * stopped being true.
     */
    private suspend fun refreshScheduled() {
        scheduled = repo.scheduledMessages(companyId, conversationId).scheduled_messages
    }

    /**
     * #233: queue [body] for [sendAtIso].
     *
     * Returns what the API said rather than notifying and swallowing it,
     * because a quiet-hours 409 is a QUESTION: the composer has to be able to
     * ask it and retry with the flag, which is #225 ask 2 — warned, never
     * blocked. Everything else is reported here in the API's own words.
     */
    suspend fun scheduleSend(
        body: String,
        sendAtIso: String,
        quietHoursConfirmed: Boolean,
        media: List<OutboundMedia> = emptyList(),
    ): ScheduleOutcome {
        val attempt = scheduleAttempt?.takeIf { it.body == body && it.media == media && it.sendAt == sendAtIso }
            ?: ScheduleAttempt(body, media, sendAtIso, UUID.randomUUID().toString()).also { scheduleAttempt = it }
        val row = try {
            repo.scheduleMessage(companyId, conversationId, body, sendAtIso, quietHoursConfirmed, attempt.key, media)
        } catch (cause: ApiDecodeException) {
            // A decode failure follows a successful write.
            null
        } catch (cause: Exception) {
            return quietHoursOutcome(cause) ?: run {
                notify(cause.userMessageForReader())
                ScheduleOutcome.Failed
            }
        }
        if (scheduleAttempt == attempt) scheduleAttempt = null
        runCatching { refreshScheduled() }
        justScheduled = row ?: scheduled.maxByOrNull { it.created_at.orEmpty() }
        return ScheduleOutcome.Scheduled
    }

    /** D317: sends one nobody had sent yet. It waits for the morning by itself, so there is no late hour to confirm. */
    suspend fun sendOffered(id: String) {
        try {
            repo.sendOffers(companyId, mapOf(id to null))
            textQuestion.settle(listOf(id))
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            notify(say("contactsTasks.askTextFailed"))
        }
        runCatching { refreshScheduled() }
    }

    suspend fun updateScheduled(id: String, change: ScheduledTextChange): ScheduleOutcome = try {
        repo.changeScheduledMessage(companyId, id, change)
        textQuestion.settle(listOf(id))
        runCatching { refreshScheduled() }
        ScheduleOutcome.Scheduled
    } catch (cause: ApiDecodeException) {
        runCatching { refreshScheduled() }
        ScheduleOutcome.Scheduled
    } catch (cause: Exception) {
        quietHoursOutcome(cause) ?: run {
            runCatching { refreshScheduled() }
            notify(say("thread.scheduledUpdateFailed"))
            ScheduleOutcome.Failed
        }
    }

    /**
     * #233: call one off.
     *
     * Removed from the strip before the round trip, then reconciled. Cancelling
     * something that has not gone is reversible in the only sense that matters
     * — you can schedule it again — so it confirms rather than asking.
     */
    fun cancelScheduled(id: String) {
        val before = scheduled
        scheduled = before.filterNot { it.id == id }
        scope.launch {
            try {
                val receipt = repo.cancelScheduledWithReceipt(companyId, id)
                textQuestion.settle(listOf(id))
                notify(ScheduledSend.copy("canceled_confirmation", locale), actionLabel = say("thread.undo")) {
                    restoreScheduled(id, receipt.canceled_at)
                }
                runCatching { refreshScheduled() }
            } catch (cause: Exception) {
                // It is still queued. Putting it back is the only honest state:
                // a row that vanished from the strip while still being due to
                // send is the silent disappearance DECISIONS.md rules out.
                scheduled = before
                notify(cause.userMessageForReader())
            }
        }
    }

    private fun restoreScheduled(id: String, canceledAt: String) {
        scope.launch {
            try {
                repo.restoreScheduledMessage(companyId, id, canceledAt)
            } catch (cause: Exception) {
                notify(say("thread.scheduledRestoreFailed"))
            }
            runCatching { refreshScheduled() }
        }
    }

    /**
     * #244 — "I have this."
     *
     * Clears the banner before the round trip: the whole value of tapping it is
     * that everybody else stops assuming somebody will, and a strip that
     * lingers while a request is in flight is the same ambiguity for another
     * second. Put back on failure, because a banner that vanished while the
     * alert was still open would be worse than one that never appeared.
     */
    fun acknowledgeAlert(alertId: String) {
        val before = conversation
        conversation = before?.copy(open_alert = null)
        scope.launch {
            try {
                val result = repo.acknowledgeAlert(companyId, alertId)
                notify(
                    if (result.outcome == "already_acknowledged") {
                        OnCall.alertTakenLine(say("domain.onCallSomebodyElse"), locale)
                    } else {
                        say(OnCall.BANNER_YOURS_KEY)
                    },
                )
            } catch (cause: Exception) {
                conversation = before
                notify(cause.userMessageForReader())
            }
        }
    }

    private fun restoreFromSnapshot(snapshot: ThreadSnapshot) {
        conversation = snapshot.conversation
        messages = snapshot.messages
        messagesCursor = snapshot.messagesCursor
        allMessagesLoaded = snapshot.allMessagesLoaded
        events = snapshot.events
        eventsCursor = snapshot.eventsCursor
        eventsExhausted = snapshot.eventsExhausted
        pinnedMessages = snapshot.pinnedMessages
        loadedNotes = snapshot.notes
        conversationTasks = snapshot.tasks?.let { LoadState.Ready(it) }
        visitOffers = snapshot.offers
        members = snapshot.members
        contact = snapshot.contact
        company = snapshot.company
        usage = snapshot.usage
        load = LoadState.Ready(Unit)
    }

    /** Write-back after any state change worth surviving a reopen (#176). */
    private fun persistSnapshot() {
        // A window opened around an old message has a hole above it; a reopen
        // restoring it would show the hole as if it were the thread.
        if (awayFromNewest) return
        val detail = conversation ?: return
        cache.put(
            CacheKeys.thread(companyId, conversationId),
            ThreadSnapshot(
                conversation = detail,
                messages = messages,
                messagesCursor = messagesCursor,
                allMessagesLoaded = allMessagesLoaded,
                events = events,
                eventsCursor = eventsCursor,
                eventsExhausted = eventsExhausted,
                pinnedMessages = pinnedMessages,
                notes = loadedNotes,
                tasks = (conversationTasks as? LoadState.Ready)?.value,
                offers = visitOffers,
                members = members,
                contact = contact,
                company = company,
                usage = usage,
            ),
        )
    }

    fun loadOlderMessages() {
        val cursor = messagesCursor ?: return
        if (loadingOlder) return
        loadingOlder = true
        scope.launch {
            try {
                val page = repo.messages(companyId, conversationId, cursor)
                messages = appendPage(messages, page.data) { it.id }
                messagesCursor = page.next_cursor
                if (page.next_cursor == null) allMessagesLoaded = true
                ensureEventsCoverMessages()
                persistSnapshot()
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            } finally {
                loadingOlder = false
            }
        }
    }

    private suspend fun refreshMessagesFirstPage() {
        // Merging the newest page into a window that stops short of it would
        // leave a gap; the reader pages down, or jumps to the latest.
        if (awayFromNewest) return
        val page = repo.messages(companyId, conversationId)
        messages = mergeMessagesFirstPage(messages, page.data)
        if (messagesCursor == null && page.next_cursor != null && !allMessagesLoaded) {
            messagesCursor = page.next_cursor
        }
        persistSnapshot()
    }

    /**
     * Re-walk the pages the user already loaded (bounded) so a done/pin toggle
     * on a deep-history message lands without trusting the broadcast payload.
     */
    private suspend fun refetchLoadedWindow() {
        if (awayFromNewest) return
        val target = messages.size
        var acc = emptyList<Message>()
        var cursor: String? = null
        var pages = 0
        do {
            val page = repo.messages(companyId, conversationId, cursor)
            acc = appendPage(acc, page.data) { it.id }
            cursor = page.next_cursor
            pages++
        } while (cursor != null && acc.size < target && pages < 12)
        messages = acc
        messagesCursor = cursor
        allMessagesLoaded = cursor == null
        persistSnapshot()
    }

    private suspend fun refreshEvents() {
        val page = repo.events(companyId, conversationId)
        events = mergeFirstPage(events, page.data, { it.id }, { it.created_at })
        if (eventsCursor == null && !eventsExhausted) {
            eventsCursor = page.next_cursor
            eventsExhausted = page.next_cursor == null
        }
        ensureEventsCoverMessages()
        persistSnapshot()
    }

    /**
     * Events interleave only once message history is at least as deep, so keep
     * paging the audit trail until it covers the oldest loaded message.
     */
    private suspend fun ensureEventsCoverMessages() {
        val oldestMessageAt = messages.lastOrNull()?.created_at ?: return
        var guard = 0
        while (!eventsExhausted && guard < 6) {
            val oldestEventAt = events.lastOrNull()?.created_at
            if (oldestEventAt != null && oldestEventAt <= oldestMessageAt) return
            val cursor = eventsCursor
            val page = repo.events(companyId, conversationId, cursor)
            events = appendPage(events, page.data) { it.id }
            eventsCursor = page.next_cursor
            if (page.next_cursor == null) {
                eventsExhausted = true
                return
            }
            guard++
        }
    }

    /** An older page of what happened, for its list. */
    fun loadOlderEvents() {
        if (eventsExhausted || loadingEvents) return
        loadingEvents = true
        scope.launch {
            try {
                val page = repo.events(companyId, conversationId, eventsCursor)
                events = appendPage(events, page.data) { it.id }
                eventsCursor = page.next_cursor
                eventsExhausted = page.next_cursor == null
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            } finally {
                loadingEvents = false
            }
        }
    }

    private suspend fun refreshNotes() {
        loadedNotes = repo.notes(companyId, conversationId).data
        persistSnapshot()
    }

    fun retryTasks() {
        scope.launch { refreshTasks() }
    }

    private fun hasTaskFrom(messageId: String) =
        (conversationTasks as? LoadState.Ready)?.value?.any { it.message_id == messageId } == true

    private suspend fun refreshTasks() = coroutineScope {
        // Both are shown at once, so a task never says one thing and then the other.
        val offers = async { runCatching { repo.visitOffers(companyId).ofConversation(conversationId) }.getOrNull() }
        try {
            val tasks = repo.conversationTasks(companyId, conversationId).data
            visitOffers = offers.await() ?: visitOffers
            conversationTasks = LoadState.Ready(tasks)
            persistSnapshot()
        } catch (cause: Exception) {
            // What was read before is still the best there is to show.
            if (conversationTasks !is LoadState.Ready) conversationTasks = LoadState.Failed(cause.userMessageForReader())
        }
    }

    private suspend fun refreshPinned() {
        pinnedMessages = repo.pinnedMessages(companyId, conversationId).data
        persistSnapshot()
    }

    private suspend fun refreshConversationDetail() {
        val detail = repo.detail(companyId, conversationId)
        conversation = detail
        messages = mergeMessagesFirstPage(messages, detail.messages.data)
        persistSnapshot()
    }

    private suspend fun refreshContact() {
        val contactId = conversation?.contact_id ?: return
        contact = repo.contact(companyId, contactId)
        persistSnapshot()
    }

    /** Whether a text can go: the opt-out, the subscription and this month's use. */
    fun refreshGates() {
        scope.launch { runCatching { refreshContact() } }
        scope.launch {
            runCatching { company = meRepo.me(companyId).company }
            persistSnapshot()
        }
        scope.launch {
            runCatching { usage = repo.usage(companyId) }
            persistSnapshot()
        }
    }

    /**
     * Reconnect / foreground resync: refetch everything active (SPEC §8) and
     * MERGE page 1 into the timeline. This is the ON_RESUME target (#215) and
     * foregrounding is frequent, so it must NOT replace — a user who scrolled
     * back would lose every loaded page on each pause/resume (and on each socket
     * re-JOIN). Merging keeps the loaded scrollback while still healing a
     * page-1 message that a dropped/late frame missed.
     */
    fun refreshAfterReconnect() {
        scope.launch {
            runCatching {
                val detail = repo.detail(companyId, conversationId)
                conversation = detail
                if (!awayFromNewest) {
                    messages = mergeMessagesFirstPage(messages, detail.messages.data)
                    // Only adopt the fresh cursor from a blank slate; when the user
                    // has already paged deeper, the existing cursor still points to
                    // the oldest UNloaded message and the merge kept the rest.
                    if (messagesCursor == null && detail.messages.next_cursor != null &&
                        !allMessagesLoaded
                    ) {
                        messagesCursor = detail.messages.next_cursor
                    }
                }
            }
            // MERGE page 1, don't REPLACE with it. Assigning `events = page.data`
            // discarded every audit line the user had already paged back to — a
            // reconnect while scrolled into history silently erased the system
            // events from the visible thread (and reset the cursor, so paging
            // back re-fetched from the top). refreshEvents() is the same call
            // with the merge + cursor guard + ensureEventsCoverMessages that the
            // messages arm above already uses.
            runCatching { refreshEvents() }
            runCatching { refreshPinned() }
            refreshTasks()
            runCatching { refreshNotes() }
            refreshGates()
            runCatching { refreshBlocked() }
            if (scheduled.isNotEmpty()) runCatching { refreshScheduled() }
            persistSnapshot()
        }
    }

    // --- Realtime ----------------------------------------------------------------

    private fun payloadString(event: RealtimeEvent, key: String): String? =
        (event.payload[key] as? JsonPrimitive)?.contentOrNull

    /** A burst of changes, to its status, tags or customer, is one reading of the conversation. */
    private fun refreshDetailSoon() {
        convRefreshJob?.cancel()
        convRefreshJob = scope.launch {
            delay(250)
            runCatching {
                refreshConversationDetail()
                refreshEvents()
                refreshPinned()
                refreshContact()
            }
        }
    }

    fun onRealtime(event: RealtimeEvent) {
        when (event.event) {
            "message.created" -> {
                if (payloadString(event, "conversation_id") != conversationId) return
                val direction = payloadString(event, "direction")
                scope.launch {
                    runCatching { refreshMessagesFirstPage() }
                    if (direction == MessageDirection.INBOUND) newInboundTick++
                    if (direction == MessageDirection.NOTE) runCatching { refreshNotes() }
                    if (direction == MessageDirection.INBOUND ||
                        (direction == MessageDirection.OUTBOUND && scheduled.isNotEmpty())
                    ) {
                        runCatching { refreshScheduled() }
                    }
                    markRead()
                }
            }

            "message.status" -> {
                val id = payloadString(event, "message_id") ?: return
                // A task made from a text is done when its text is.
                if (event.payload.containsKey("done_at") && hasTaskFrom(id)) workChanged()
                val index = messages.indexOfFirst { it.id == id }
                val inPinned = pinnedMessages.any { it.id == id }
                if (index < 0 && !inPinned) return
                val deep = index >= 50 || (index < 0 && inPinned)
                fun failed() = messages.any { it.id == id && it.status == MessageStatus.FAILED }
                val hadFailed = failed()
                scope.launch {
                    runCatching {
                        if (deep) refetchLoadedWindow() else refreshMessagesFirstPage()
                        if (failed() != hadFailed) deliveryTick++
                        // Key PRESENCE routes the extra refetches; values are
                        // never trusted — the API rows are.
                        if (event.payload.containsKey("pinned_at")) refreshPinned()
                        if (event.payload.containsKey("done_at")) refreshEvents()
                    }
                }
            }

            "conversation.updated" -> {
                if (payloadString(event, "conversation_id") == conversationId) refreshDetailSoon()
            }

            "contact.changed" -> if (event.changesContact(conversation?.contact_id)) refreshDetailSoon()

            "task.changed" -> {
                val changed = payloadString(event, "conversation_id")
                // The customer's tasks from outside this conversation are in its list too.
                if (changed != conversationId) {
                    if (changed == null) scope.launch { refreshTasks() }
                    return
                }
                taskChangedTick++
                scope.launch { refreshTasks() }
                scope.launch {
                    runCatching {
                        refreshMessagesFirstPage()
                        refreshEvents()
                    }
                }
            }

            // #607: the same insert the payment strip reacts to is also an AUDIT
            // ROW, and both are on this screen at once. Refreshing only the strip
            // would leave "Paid" above a composer whose transcript still has no
            // line saying so until the next fetch — one event, two halves of one
            // screen, disagreeing about whether it happened.
            //
            // The events read alone. No message was written (the request went out
            // as a text when it was ASKED for, which `message.created` already
            // covered), the conversation row is untouched, and the strip does its
            // own read — so a detail refetch here would be three round trips for
            // one line of history.
            PAYMENT_UPDATED -> {
                if (!paymentMovedOnThread(event, conversationId)) return
                // And what is left to ask for on finished work.
                quoteChangedTick++
                scope.launch { runCatching { refreshEvents() } }
            }
            "quote.updated" -> {
                if (payloadString(event, "conversation_id") != conversationId) return
                quoteChangedTick++
                scope.launch { runCatching { refreshEvents() } }
            }
        }
    }

    // --- Read receipts -----------------------------------------------------------

    fun markRead() {
        // Reading it first would lose what was new when it was opened.
        if (!opened) return
        scope.launch { runCatching { repo.markRead(companyId, conversationId) } }
    }

    /** #712: leave the thread unread. The caller then leaves it, so it is not read again at once. */
    fun markUnread() {
        scope.launch { runCatching { repo.markUnread(companyId, conversationId) } }
    }

    // --- Sending ------------------------------------------------------------------

    suspend fun sendText(
        body: String,
        photos: List<StagedPhoto>,
        templateId: String? = null,
        templateEdited: Boolean = false,
    ): Boolean {
        val row = QueuedSend(
            localId = UUID.randomUUID().toString(),
            companyId = companyId,
            conversationId = conversationId,
            body = body,
            createdAt = Instant.now().toString(),
            ownerUserId = meUserId,
            templateId = templateId,
            templateEdited = templateEdited,
        )
        val saved = outboxCoordinator.keep(row, photos.map { OutboxMediaBytes(it.contentType, it.bytes) })
        if (saved) {
            scope.launch { outboxCoordinator.flush() }
        } else {
            notify(say("thread.outboxCannotSave"))
        }
        return saved
    }

    // --- #234 outbox ---------------------------------------------------------

    /** Paint the durable queue for this thread back into the timeline. */
    private suspend fun restoreQueued() {
        val rows = runCatching { outbox.all() }.getOrNull() ?: return
        updateQueuedRows(rows)
    }

    fun updateQueuedRows(rows: List<QueuedSend>) {
        val mine = rows.filter { row ->
            row.companyId == companyId && row.conversationId == conversationId && row.kind != QueuedKind.DONE &&
                (row.ownerUserId == null || row.ownerUserId == meUserId)
        }
        // A note already in the thread shows its own files arriving.
        val (arriving, waiting) = mine.partition { it.savedNoteId != null && it.lastError == null }
        notesGettingFiles = arriving.mapNotNull { it.savedNoteId }.toSet()
        val restored = waiting.sortedBy { it.createdAt }.map { row ->
            PendingSend(
                localId = row.localId,
                body = row.body,
                mediaCount = row.media.size,
                createdAt = row.createdAt,
                idempotencyKey = row.localId,
                queued = !row.blocked,
                note = row.takeIf { it.kind == QueuedKind.NOTE }?.asWaitingNote(),
                blockedReason = if (row.blocked) row.lastError else null,
            )
        }
        val known = restored.map { it.localId }.toSet()
        val alreadyBlocked = pendingSends.filter { it.blockedReason != null }.map { it.localId }.toSet()
        pendingSends = pendingSends.filter {
            it.localId !in known && !it.queued && it.blockedReason == null
        } + restored
        if (restored.any { it.blockedReason != null && it.localId !in alreadyBlocked }) refreshGates()
    }

    fun onOutboxDelivered(delivery: OutboxDelivery) {
        val row = delivery.row
        if (row.companyId != companyId || row.conversationId != conversationId) return
        pendingSends = pendingSends.filterNot { it.localId == row.localId }
        delivery.message?.let { messages = mergeMessagesFirstPage(messages, listOf(it)) }
        delivery.file?.let { file -> row.savedNoteId?.let { showFileOnNote(it, file) } }
        persistSnapshot()
        markRead()
    }

    /** Drop a queued message the person has decided against (#234). */
    fun discardQueued(localId: String) {
        scope.launch {
            runCatching { outbox.remove(localId) }
            pendingSends = pendingSends.filterNot { it.localId == localId }
        }
    }

    /**
     * Try a blocked row again, because the person believes the reason is gone
     * — the cap reset, the registration came back, or the message is old and
     * they still want it sent. Clears the block so the next flush actually
     * asks, rather than reporting the old answer.
     */
    fun retryQueued(localId: String) {
        scope.launch {
            runCatching { outboxCoordinator.retry(localId) }
            restoreQueued()
        }
    }

    /** The same text, or a new one when it carried a private link, which the server has to write again. Throws. */
    suspend fun sendAgain(messageId: String) {
        val sent = repo.retry(companyId, messageId)
        if (sent.id == messageId) replaceMessage(sent) else refreshMessagesFirstPage()
        deliveryTick++
    }

    /** Retry a failed row (server-side rules; retryable gate is in the UI). */
    fun retrySend(messageId: String) {
        scope.launch {
            try {
                sendAgain(messageId)
            } catch (cause: Exception) {
                if ((cause as? ApiException)?.code == ApiErrorCode.CONFLICT) {
                    // #263: SHOW THE SERVER'S SENTENCE, don't replace it. A 409
                    // used to mean one thing — a carrier-finalized row that is
                    // simply not retryable — and a fixed string was fine for it.
                    // It now also means "only 1 of your 3 photos was saved, write
                    // it again and re-attach them", which is actionable and which
                    // a hardcoded line silently threw away. Web has always shown
                    // the server message here; this is the parity fix. The
                    // refresh stays: both cases mean our copy of the row is
                    // behind.
                    notify(cause.userMessageForReader())
                    runCatching { refreshMessagesFirstPage() }
                } else {
                    notify(cause.userMessageForReader())
                }
            }
        }
    }

    /** Who this member may name on a note here; the server owns the answer. */
    suspend fun mentionableMembers(): List<MentionableMember> =
        runCatching { repo.mentionableMembers(companyId, conversationId) }.getOrDefault(emptyList())

    /** The note and its files are kept on the phone first, so no signal loses neither (D226). */
    fun saveNote(
        body: String,
        files: List<StagedFile>,
        mentionUserIds: List<String> = emptyList(),
        /** #294: before or after, for the photos arriving on this note. */
        workPhase: String? = null,
        onRestore: () -> Unit,
    ) {
        keepNote(newNote(body).copy(mentionUserIds = mentionUserIds, workPhase = workPhase), files, onRestore)
    }

    /** Adds files to a note that is already saved. */
    fun addFiles(noteId: String, files: List<StagedFile>) = keepNote(newNote("").copy(savedNoteId = noteId), files)

    private fun newNote(body: String) = QueuedSend(
        localId = UUID.randomUUID().toString(),
        companyId = companyId,
        conversationId = conversationId,
        body = body,
        createdAt = Instant.now().toString(),
        ownerUserId = meUserId,
        kind = QueuedKind.NOTE,
    )

    private fun keepNote(row: QueuedSend, files: List<StagedFile>, onRestore: () -> Unit = {}) {
        scope.launch {
            if (outboxCoordinator.keep(row, files.map { it.forOutbox(appContext) })) {
                outboxCoordinator.flush()
            } else {
                onRestore()
                notify(say("thread.noteCannotKeep"))
            }
        }
    }

    suspend fun deleteFile(fileId: String) {
        repo.deleteAttachment(companyId, fileId)
        val note = messages.find { message -> message.attachments.any { it.id == fileId } } ?: return
        replaceMessage(note.copy(attachments = note.attachments.filterNot { it.id == fileId }))
    }

    private fun showFileOnNote(noteId: String, file: Attachment) {
        val note = messages.find { it.id == noteId } ?: return
        // The live update may have brought the file in already.
        if (note.attachments.any { it.id == file.id }) return
        val shown = AttachmentSummary(
            id = file.id,
            content_type = file.content_type ?: "application/octet-stream",
            size_bytes = file.size_bytes,
            file_name = file.file_name,
            uploaded_by_user_id = file.uploaded_by_user_id,
        )
        replaceMessage(note.copy(attachments = note.attachments + shown))
    }

    // --- Per-message facets ----------------------------------------------------------

    private fun replaceMessage(updated: Message) {
        messages = messages.map { if (it.id == updated.id) updated else it }
        loadedNotes = loadedNotes.map { if (it.id == updated.id) updated else it }
        pinnedMessages = pinnedMessages.map { if (it.id == updated.id) updated else it }
        persistSnapshot()
    }

    /** New words for a note. Throws, so the sheet they were typed in can say so and keep them. */
    suspend fun saveNote(note: Message, words: String) {
        val saved = repo.editNote(companyId, note.id, words)
        val shown = messages.firstOrNull { it.id == note.id } ?: note
        replaceMessage(shown.copy(body = saved.body, edited_at = saved.edited_at))
        runCatching { refreshEvents() }
    }

    /** Optimistic done toggle with rollback. */
    fun toggleDone(message: Message) {
        val turningOn = message.done_at == null
        val optimistic = message.copy(
            done_at = if (turningOn) Instant.now().toString() else null,
            done_by_user_id = if (turningOn) meUserId else null,
        )
        replaceMessage(optimistic)
        scope.launch {
            try {
                outboxCoordinator.setTaskDone(companyId, null, message.id, turningOn, conversationId)
                if (message.has_task) workChanged()
                runCatching { refreshEvents() }
            } catch (cause: Exception) {
                replaceMessage(message)
                notify(cause.userMessageForReader())
            }
        }
    }

    /**
     * #691: one message (or note) to the Trash. It leaves the thread at once; a
     * refusal brings it back by re-reading, never by guessing at its position.
     * Undo is the Trash restore.
     */
    fun deleteMessage(
        message: Message,
        includeTasks: Boolean = false,
        /** Not for somebody who has no Trash to look in. */
        offerTrash: Boolean = true,
    ) {
        messages = messages.filterNot { it.id == message.id }
        loadedNotes = loadedNotes.filterNot { it.id == message.id }
        pinnedMessages = pinnedMessages.filterNot { it.id == message.id }
        persistSnapshot()
        scope.launch {
            try {
                repo.deletion.deleteMessage(companyId, message.id, includeTasks)
                runCatching { refreshEvents() }
                notify(
                    say(
                        if (message.direction == MessageDirection.NOTE) {
                            "thread.noteDeleted"
                        } else {
                            "thread.messageDeleted"
                        },
                    ),
                    actionLabel = say("thread.undo"),
                    trashLabel = if (offerTrash) say("trash.viewTrash") else null,
                ) { restoreMessage(message.id) }
            } catch (cause: Exception) {
                runCatching { refetchLoadedWindow() }
                runCatching { refreshNotes() }
                notify(cause.userMessageForReader())
            }
        }
    }

    private fun restoreMessage(messageId: String) {
        scope.launch {
            try {
                repo.deletion.restoreMessage(companyId, messageId)
                runCatching { refetchLoadedWindow() }
                runCatching { refreshNotes() }
                runCatching { refreshPinned() }
                runCatching { refreshEvents() }
            } catch (cause: Exception) {
                notify(say("thread.restoreFailed"))
            }
        }
    }

    /** #691: the whole thread to the Trash. See [conversationDeleted]. */
    fun deleteConversation() {
        scope.launch {
            try {
                repo.deletion.deleteConversation(companyId, conversationId)
                conversationDeleted = true
                notify(
                    say("thread.conversationDeleted"),
                    actionLabel = say("thread.undo"),
                    trashLabel = say("trash.viewTrash"),
                ) { restoreConversation() }
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    fun restoreConversation() {
        scope.launch {
            try {
                val result = repo.deletion.restoreConversation(companyId, conversationId)
                conversationDeleted = false
                refreshAfterReconnect()
                if (result.scheduled_missed > 0) notify(result.notice(locale, "trash.restored"))
            } catch (cause: Exception) {
                notify(say("thread.restoreFailed"))
            }
        }
    }

    fun togglePin(message: Message) {
        val pinning = message.pinned_at == null
        scope.launch {
            try {
                replaceMessage(repo.setMessagePinned(companyId, message.id, pinning))
                refreshPinned()
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    /** [task] is null when it was made but the answer couldn't be read, so the text is read again. */
    fun taskMade(message: Message, task: Task?) {
        retryTasks()
        if (task == null) {
            scope.launch { runCatching { refreshMessagesFirstPage() } }
            return
        }
        val link = MessageTaskLink(task.id, task.title)
        replaceMessage(
            message.copy(
                has_task = true,
                promoted_task = link,
                promoted_tasks = (message.promoted_tasks ?: listOfNotNull(message.promoted_task)) + link,
            ),
        )
    }

    // --- Conversation controls --------------------------------------------------------

    private fun applyConversationRow(row: com.loonext.android.core.model.Conversation) {
        conversation = conversation?.copy(
            status = row.status,
            is_spam = row.is_spam,
            assigned_user_id = row.assigned_user_id,
            pinned_at = row.pinned_at,
            pinned_by_user_id = row.pinned_by_user_id,
            closed_at = row.closed_at,
            updated_at = row.updated_at,
            // The list was computed for the state before this move; a stale one would hide the way back.
            allowed_actions = row.allowed_actions,
        )
        persistSnapshot()
    }

    fun setStatus(status: String) {
        val before = conversation?.status
        scope.launch {
            try {
                applyConversationRow(repo.setStatus(companyId, conversationId, status))
                // #295: closing takes it out of the inbox, the one status with no way back in sight.
                if (status == ConversationStatus.CLOSED && before != null && before != status) {
                    offerUndo(say("inbox.conversationClosed")) { setStatus(before) }
                }
                runCatching { refreshEvents() }
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    /** Takes the urgent mark off, with the way back to the time it had. */
    fun notUrgent() {
        val since = conversation?.emergency_at ?: return
        setEmergencyAt(null) { notify(say("thread.notUrgentToast"), actionLabel = say("thread.undo")) { setEmergencyAt(since) } }
    }

    private fun setEmergencyAt(at: String?, done: () -> Unit = {}) {
        scope.launch {
            try {
                applyConversationRow(repo.setEmergencyAt(companyId, conversationId, at))
                done()
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    fun setAssignee(userId: String?) {
        val before = conversation?.assigned_user_id
        if (userId != before) giveTo(userId) { offerUndo(whoseNow(userId)) { giveTo(before) } }
    }

    private fun giveTo(userId: String?, done: () -> Unit = {}) {
        scope.launch {
            try {
                applyConversationRow(repo.setAssignee(companyId, conversationId, userId))
                done()
                runCatching { refreshEvents() }
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    private fun whoseNow(userId: String?): String = when (userId) {
        null -> say("thread.unassigned")
        meUserId -> say("thread.assignedToYou")
        else -> {
            val name = members.firstOrNull { it.user_id == userId }?.display_name.orEmpty()
            say("thread.assignedTo", "name" to name.ifBlank { say("thread.teammate") })
        }
    }

    /** #301: the workspace's own source list, for the panel's picker. */
    suspend fun leadSources(): List<LeadSource> = repo.leadSources(companyId)

    suspend fun createLeadSource(name: String): LeadSource = repo.createLeadSource(companyId, name)

    /**
     * #301: where this customer came from, as a person answered it.
     *
     * Returns the updated row rather than only applying it, because the picker
     * needs the ORIGIN back — the server decides that a person's answer reads
     * as 'manual', and a client that assumed it would be inventing the one
     * distinction the report depends on.
     */
    suspend fun setLeadSource(conversationId: String, leadSourceId: String?): Conversation {
        val next = repo.setLeadSource(companyId, conversationId, leadSourceId)
        applyConversationRow(next)
        return next
    }

    fun resolveOptOutHint(hintAt: String, optedOut: Boolean) {
        scope.launch {
            try {
                repo.resolveOptOutHint(companyId, conversationId, hintAt, optedOut)
                refreshConversationDetail()
                refreshContact()
                refreshEvents()
                refreshScheduled()
            } catch (cause: Exception) {
                notify(say("thread.optOutHintFailed"))
                runCatching { refreshConversationDetail() }
            }
        }
    }

    fun setSpam(spam: Boolean) {
        scope.launch {
            try {
                applyConversationRow(repo.setSpam(companyId, conversationId, spam))
                runCatching { refreshEvents() }
                if (spam) {
                    notify(
                        say("thread.markedAsSpam"),
                        actionLabel = say("thread.undo"),
                    ) { setSpam(false) }
                } else {
                    notify(say("thread.markedAsNotSpam"))
                }
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    /**
     * #250 — the crew looked, and it is a real customer.
     *
     * No undo offered, unlike [setSpam]: the server accepts only false, so
     * there would be nothing for an Undo to call. An action that cannot be
     * reversed should not advertise that it can.
     */
    /**
     * #247 — ask Lou to catch this reader up on the thread.
     *
     * Only ever called from a tap. The guard is not politeness: each call
     * reserves from a monthly ceiling the WHOLE workspace shares, so a double
     * tap while one is in flight would spend twice for one answer.
     *
     * The repository never rejects, so there is no catch here and no snackbar:
     * a failure comes back as a reason the card itself explains in place. A
     * catch-up that could not be had is not an error worth interrupting
     * somebody with — the thread is right there, and it was always the record.
     *
     * [summary] is deliberately NOT cleared before the request. The card reads
     * it for one thing while `summarizing` is true — the carrier warning — and
     * blanking it here would take a customer's STOP off the screen at the press,
     * which reads as a tidy-up and is a defect. See ThreadSummaryCard (2).
     */
    fun askForSummary() {
        if (summarizing) return
        summaryHidden = false
        summarizing = true
        // Read at the press, off the answer currently on the card. A request the
        // server never answers has no `opt_outs` read of its own, and this is
        // the only thing that can put one on the refusal this client writes for
        // it — see `threadSummaryRefusal`.
        //
        // It is not sticky and must not become so: it lives exactly as long as
        // the answer it came from, so a real answer saying the STOP has been
        // lifted replaces it with that answer's own silence. Holding it past
        // that would leave a lifted block standing on the card forever, which is
        // worse than never having shown one.
        val standing = summary?.standing
        scope.launch {
            try {
                summary = repo.threadSummary(companyId, conversationId, standing)
            } finally {
                // In a finally so a cancelled scope (the reader left the thread)
                // cannot strand the flag and lock the control out on return.
                summarizing = false
            }
        }
    }

    fun hideSummary() {
        summaryHidden = true
    }

    fun clearSpamSuspicion() {
        scope.launch {
            try {
                applyConversationRow(repo.clearSpamSuspicion(companyId, conversationId))
                notify(say("thread.spamCleared"))
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    /**
     * #293 — defer this thread out of MY inbox until [untilIso].
     *
     * Reversible in one tap and cancelled outright by a customer reply, so the
     * snackbar confirms rather than offering an undo — and it says WHEN it
     * comes back, because "Snoozed" alone leaves the crew guessing what they
     * just agreed to.
     */
    fun snooze(
        untilIso: String,
        note: String? = null,
        kind: String = DeferralKind.SNOOZE,
    ) {
        scope.launch {
            try {
                repo.snooze(companyId, conversationId, untilIso, note, kind)
                conversation = conversation?.copy(
                    snoozed_until = untilIso,
                    snooze_note = note,
                    snooze_kind = kind,
                )
                persistSnapshot()
                notify(snoozeReturnLabel(untilIso, SnoozeLead.TOAST, locale))
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    /** #293 — bring it back now. Idempotent, so one tap is always safe. */
    fun unsnooze() {
        scope.launch {
            try {
                repo.unsnooze(companyId, conversationId)
                conversation = conversation?.copy(
                    snoozed_until = null,
                    snooze_note = null,
                    snooze_kind = null,
                )
                persistSnapshot()
                notify(say("thread.reminderCancelled"))
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    fun toggleConversationPin() {
        val pinning = conversation?.pinned_at == null
        scope.launch {
            try {
                applyConversationRow(
                    repo.setConversationPinned(companyId, conversationId, pinning),
                )
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    fun setThreadOptOut(enabled: Boolean) {
        scope.launch {
            try {
                repo.setThreadOptOut(companyId, conversationId, enabled)
                runCatching { refreshConversationDetail() }
                runCatching { refreshContact() }
                runCatching { refreshEvents() }
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    // --- Tags (#165) --------------------------------------------------------

    /**
     * Attach by plan (an existing tag or create-on-attach by name), then
     * refetch the detail — the tags row renders from server rows, never from
     * an optimistic guess (the server may have matched an existing tag
     * case-insensitively).
     */
    fun attachTag(plan: TagAttachPlan) {
        scope.launch {
            try {
                when (plan) {
                    is TagAttachPlan.Existing ->
                        repo.attachTag(companyId, conversationId, plan.tag.id)

                    is TagAttachPlan.CreateNew ->
                        repo.attachTagByName(companyId, conversationId, plan.name)
                }
                runCatching { refreshConversationDetail() }
                runCatching { refreshEvents() }
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            }
        }
    }

    fun detachTag(tag: Tag) {
        // Optimistic remove — a chip that lingers after the tap feels broken.
        val before = conversation
        conversation = before?.copy(tags = before.tags.filterNot { it.id == tag.id })
        persistSnapshot()
        scope.launch {
            try {
                repo.detachTag(companyId, conversationId, tag.id)
                runCatching { refreshEvents() }
            } catch (cause: Exception) {
                if ((cause as? ApiException)?.code == ApiErrorCode.NOT_FOUND) {
                    // Already detached elsewhere — the optimistic state is right.
                    runCatching { refreshConversationDetail() }
                } else {
                    conversation = before
                    persistSnapshot()
                    notify(cause.userMessageForReader())
                }
            }
        }
    }

    // --- Contact panel (#165) ----------------------------------------------

    /** Load the sheet's secondary lists; refreshes on every open. */
    fun loadContactPanel() {
        val phone = conversation?.contact?.phone_e164
        if (phone != null) {
            otherConversations = LoadState.Loading
            scope.launch {
                otherConversations = try {
                    val rows = repo.conversationsForPhone(companyId, phone)
                        .data
                        .filter { it.id != conversationId }
                    LoadState.Ready(rows)
                } catch (cause: Exception) {
                    LoadState.Failed(cause.userMessageForReader())
                }
            }
        }
    }

    /**
     * One contact field write for the sheet's auto-save (the G6 800ms clock
     * lives in the field composable). Refreshes the header/consent line on
     * success; throws so the field shows its calm failure sentence.
     */
    suspend fun saveContactField(field: String, value: String?, was: String? = null) {
        val contactId = conversation?.contact_id ?: return
        val previous = contact
        val saved = repo.updateContactField(companyId, contactId, field, value, was)
        // #505: PATCH echoes the stored COLUMNS and nothing derived — the
        // relationship counts are computed only in the GET handler
        // (apps/api/src/routes/contacts.ts). Assigning the response wholesale
        // therefore zeroed `conversation_count`, so editing a name made the
        // header's repeat badge — and the contact sheet's "Customer since"
        // line, which is #410 and shipped — disappear until a refetch.
        contact = saved.copy(
            conversation_count = previous?.conversation_count ?: saved.conversation_count,
            first_conversation_at =
                previous?.first_conversation_at ?: saved.first_conversation_at,
        )
        runCatching { refreshConversationDetail() }
    }

    /**
     * Checklist toggle — completion is ALWAYS the source message's done bit
     * (PATCH /v1/messages/:id), never a task route. Optimistic with rollback.
     */
    fun toggleTaskDone(task: Task) {
        val ready = conversationTasks as? LoadState.Ready ?: return
        val turningOn = !task.done
        fun swap(rows: List<Task>, now: Task) = rows.map { if (it.id == task.id) now else it }
        val moved = task.copy(
            done = turningOn,
            done_at = Instant.now().toString().takeIf { turningOn },
            status = if (turningOn) "done" else "open",
            // The list was for the old state; null keeps the screen's own check until a refetch.
            allowed_actions = null,
        )
        conversationTasks = LoadState.Ready(swap(ready.value, moved))
        scope.launch {
            try {
                outboxCoordinator.setTaskDone(companyId, task.id, task.message_id, turningOn, conversationId)
                taskChangedTick++
                if (turningOn) {
                    offerUndo(say("contactsTasks.markedDone")) {
                        val now = (conversationTasks as? LoadState.Ready)?.value?.firstOrNull { it.id == task.id }
                        if (now?.done == true) toggleTaskDone(now)
                    }
                }
                runCatching { refreshMessagesFirstPage() }
                runCatching { refreshEvents() }
            } catch (cause: Exception) {
                val current = conversationTasks as? LoadState.Ready
                if (current != null) {
                    conversationTasks = LoadState.Ready(swap(current.value, task))
                }
                notify(cause.userMessageForReader())
            }
        }
    }

    // --- Pinned jump ---------------------------------------------------------------------

    /**
     * #718: make [messageId] present. Already loaded is a yes; otherwise the
     * server returns the window around it (never the whole history), and a
     * message that is gone opens the thread at the newest with a short note.
     */
    suspend fun ensureMessageLoaded(messageId: String): Boolean {
        if (messages.any { it.id == messageId }) return true
        try {
            val page = repo.messagesAround(companyId, conversationId, messageId)
            if (page.anchor_missing) {
                notify(say("thread.messageGone"))
                return false
            }
            messages = page.data
            messagesCursor = page.next_cursor
            newerCursor = page.newer_cursor
            allMessagesLoaded = page.next_cursor == null
        } catch (cause: Exception) {
            notify(cause.userMessageForReader())
            return false
        }
        runCatching { ensureEventsCoverMessages() }
        persistSnapshot()
        return messages.any { it.id == messageId }
    }

    /** #718: page toward the newest message from the bottom of an anchored window. */
    fun loadNewerMessages() {
        val cursor = newerCursor ?: return
        if (loadingNewer) return
        loadingNewer = true
        scope.launch {
            try {
                val page = repo.messagesNewer(companyId, conversationId, cursor)
                messages = mergeMessagesFirstPage(messages, page.data)
                newerCursor = page.newer_cursor
                persistSnapshot()
            } catch (cause: Exception) {
                notify(cause.userMessageForReader())
            } finally {
                loadingNewer = false
            }
        }
    }

    /** #718: leave an anchored window and show the newest messages again. */
    suspend fun jumpToLatest() {
        if (!awayFromNewest) return
        try {
            val page = repo.messages(companyId, conversationId)
            messages = page.data
            messagesCursor = page.next_cursor
            allMessagesLoaded = page.next_cursor == null
            newerCursor = null
            runCatching { ensureEventsCoverMessages() }
            persistSnapshot()
        } catch (cause: Exception) {
            notify(cause.userMessageForReader())
        }
    }
}
