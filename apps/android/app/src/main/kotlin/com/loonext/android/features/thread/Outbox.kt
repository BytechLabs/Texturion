package com.loonext.android.features.thread

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.ChecklistChange
import com.loonext.android.core.time.parseServerTime
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/** D226: what a row in the outbox is. D351: FIRST_TEXT starts a conversation and TASK is a new task. */
@Serializable
enum class QueuedKind { TEXT, NOTE, DONE, CHECKLIST, FIRST_TEXT, TASK }

/** A new task as the server is asked for it. */
@Serializable
data class QueuedTask(
    val body: JsonObject,
    /** Tags typed by name, which can only be added once the task exists. */
    val newTags: List<String> = emptyList(),
)

/**
 * An outgoing message is saved before contacting the server. A refusal blocks
 * the row. A lost response leaves it queued with the original idempotency key.
 */
@Serializable
data class QueuedSend(
    /** Also the idempotency key: one identity for the life of this message. */
    val localId: String,
    val companyId: String,
    /** Empty for a task that has no conversation. */
    val conversationId: String,
    val body: String,
    /** ISO-8601, when the person actually pressed send. */
    val createdAt: String,
    /** Flush attempts so far — surfaced so a stuck row can be seen, not hidden. */
    val attempts: Int = 0,
    /** The last flush failure, for the row's own explanation. */
    val lastError: String? = null,
    /**
     * Set when the server REFUSED at flush. The row stops being retried
     * automatically and waits for the person: a refusal is an answer, and
     * silently re-asking would either spam a gate or, worse, eventually get a
     * yes to a question the customer had already answered with STOP.
     */
    val blocked: Boolean = false,
    /**
     * Photos that ride with this message, as files this app owns.
     *
     * NOT the picker's content URI. That URI's read permission dies with the
     * process, so a row restored after a reboot would hold a handle to nothing
     * and the message would send with the photo silently missing — which is
     * the exact failure #234 exists to prevent. The bytes are already in hand
     * when the person presses send (the composer read and normalized them to
     * stage the chip), so queueing copies them into our own storage.
     */
    val media: List<QueuedMedia> = emptyList(),
    /**
     * The person has been told this message is old and said send it anyway.
     *
     * Without this the age-out below would re-block the row on the very next
     * flush, so "send it anyway" would be a button that does nothing.
     */
    val staleAcknowledged: Boolean = false,
    /** Older rows belong to the signed-in account that owns the stored outbox. */
    val ownerUserId: String? = null,
    /** Saved-reply attribution for delayed sends. */
    val templateId: String? = null,
    val templateEdited: Boolean = false,
    val kind: QueuedKind = QueuedKind.TEXT,
    /** The task a note is about, or the one that was ticked. */
    val taskId: String? = null,
    /** The message a task was made from. Its tick is kept on the message. */
    val messageId: String? = null,
    val done: Boolean = false,
    /** What changed on the task's checklist. */
    val checklist: ChecklistChange? = null,
    val mentionUserIds: List<String> = emptyList(),
    val workPhase: String? = null,
    /** The note is on the server. [media] is the files it still waits for. */
    val savedNoteId: String? = null,
    /** Who a first text is for, or what a new task is called. */
    val title: String? = null,
    /** A first text, without its photos: those are in [media]. */
    val firstText: ComposeBody? = null,
    /** It was turned down only because it is night where the customer is. */
    val asksAboutNight: Boolean = false,
    val task: QueuedTask? = null,
) {
    /** When a first text was asked to go out. Null when that is as soon as it can. */
    val goesAt: Instant? get() = firstText?.send_at?.let(::parseServerTime)
}

/** One queued photo: a file in this app's storage, plus what it is. */
@Serializable
data class QueuedMedia(
    val fileName: String,
    val contentType: String,
    /** What the person's own file is called. Only a note's files show it. */
    val name: String? = null,
)

/** A file on its way to disk. [read] runs once per file, so ten big ones never sit in memory together. */
class OutboxMediaBytes(val contentType: String, val name: String? = null, private val read: () -> ByteArray) {
    constructor(contentType: String, bytes: ByteArray) : this(contentType, read = { bytes })

    val bytes: ByteArray get() = read()
}

/**
 * How long a queued message keeps sending itself before it stops and asks.
 *
 * A day, because the thing being protected against is not the basement — it is
 * the phone that was in a drawer all weekend. "On my way" delivered Monday
 * morning is worse than not delivered: the customer reads it as current. Past
 * this the row waits for a person, who is the only one who knows whether the
 * message still means anything.
 */
const val OUTBOX_AGE_OUT_HOURS = 24L

/**
 * Said to the person, not logged — so it names the decision they now own.
 *
 * #228: a function rather than a `const`, because the sentence is the reader's
 * and the reader's language is not known at compile time. It is written into
 * the durable row, so a row queued in one language keeps that wording until it
 * is resolved; that is a fact about the store, not a translation gap.
 */
fun outboxStaleMessage(locale: String? = null): String =
    AppStrings.translate(locale, "thread.outboxStale")

/** Said when the photo is gone but the words are still worth sending. */
fun outboxMediaLostMessage(locale: String? = null): String =
    AppStrings.translate(locale, "thread.outboxMediaLost")

/**
 * Persistence for the outbox.
 *
 * An interface for the reason `ComposerDrafts` is one: what this must survive
 * — app kill, reboot, a flush racing itself — is exactly what a device test
 * would never catch reliably, and a JVM fake makes all of it assertable.
 */
interface Outbox {
    suspend fun all(): List<QueuedSend>
    val snapshots: Flow<List<QueuedSend>> get() = flow { emit(all()) }
    suspend fun put(send: QueuedSend)

    suspend fun enqueue(send: QueuedSend, photos: List<OutboxMediaBytes>): Boolean {
        val media = saveMedia(send.localId, photos)
        if (media.size != photos.size) {
            remove(send.localId)
            return false
        }
        put(send.copy(media = media))
        return true
    }

    suspend fun replaceIfUnchanged(expected: QueuedSend, updated: QueuedSend): Boolean {
        if (all().none { it == expected }) return false
        put(updated)
        return true
    }

    /** Drops the row AND the photos it owned — nothing outlives its message. */
    suspend fun remove(localId: String)

    /**
     * Copy staged bytes into storage this app owns, before the row is written.
     *
     * That order is deliberate. Files first then row means a crash in between
     * leaves orphaned files, which [pruneMedia] sweeps. Row first then files
     * would leave a row pointing at photos that do not exist — a message that
     * can never be sent as written, which is the worse of the two.
     */
    suspend fun saveMedia(localId: String, items: List<OutboxMediaBytes>): List<QueuedMedia>

    /** Null when the file is gone — the caller must not send as if it were there. */
    suspend fun readMedia(localId: String, item: QueuedMedia): ByteArray?

    /** Delete photo files whose message is no longer queued. */
    suspend fun pruneMedia()

    /**
     * #330 — everything, and the photos with it, when the session ends.
     *
     * The queue holds what somebody was in the middle of saying to a customer, and
     * the photos they attached. On a phone the company does not own, that has to go
     * when the session does: a tech leaves, the owner signs their phone out from
     * Devices, and an unsent message to a homeowner must not be sitting there
     * afterwards — nor flush to the customer under a session that no longer exists.
     */
    suspend fun clear()

    /** Everything queued for one thread, oldest first (the timeline order). */
    suspend fun forConversation(conversationId: String): List<QueuedSend> =
        all().filter { it.conversationId == conversationId }.sortedBy { it.createdAt }
}

private val Context.outboxStore by preferencesDataStore(name = "outbox")

@Suppress("FunctionName")
fun Outbox(context: Context, store: DataStore<Preferences> = context.outboxStore): Outbox =
    DataStoreOutbox(context, store)

private class DataStoreOutbox(private val context: Context, private val store: DataStore<Preferences>) : Outbox {
    private val json = Json { ignoreUnknownKeys = true }
    private val mediaWrites = Mutex()

    /**
     * ONE key holding the whole queue, rather than a key per message.
     *
     * A queue is read and rewritten as a unit on every flush, and DataStore
     * gives no cross-key transaction — so per-message keys would make a crash
     * mid-flush able to leave a partially-updated queue. It is also small by
     * construction: a person can only type so many messages while offline.
     */
    private val key = stringPreferencesKey("queued")

    override val snapshots: Flow<List<QueuedSend>>
        get() = store.data.map { prefs -> decode(prefs[key]) }

    override suspend fun all(): List<QueuedSend> = snapshots.first()

    private fun decode(raw: String?): List<QueuedSend> {
        if (raw == null) return emptyList()
        return runCatching { json.decodeFromString<List<QueuedSend>>(raw) }
            // A queue we cannot parse is a queue we cannot send. Dropping it
            // loses messages silently, which is the failure this file exists
            // to prevent — so keep the raw value and report empty, and the
            // next successful write replaces it.
            .getOrElse { emptyList() }
    }

    override suspend fun put(send: QueuedSend) {
        store.edit { prefs ->
            val current = decode(prefs[key])
            val next = current.filterNot { it.localId == send.localId } + send
            prefs[key] = json.encodeToString(next)
        }
    }

    override suspend fun enqueue(send: QueuedSend, photos: List<OutboxMediaBytes>): Boolean =
        mediaWrites.withLock { super.enqueue(send, photos) }

    override suspend fun replaceIfUnchanged(expected: QueuedSend, updated: QueuedSend): Boolean {
        var replaced = false
        store.edit { prefs ->
            val current = decode(prefs[key])
            if (expected in current) {
                prefs[key] = json.encodeToString(current.map { if (it == expected) updated else it })
                replaced = true
            }
        }
        return replaced
    }

    override suspend fun remove(localId: String) {
        store.edit { prefs ->
            val current = prefs[key]
                ?.let { runCatching { json.decodeFromString<List<QueuedSend>>(it) }.getOrNull() }
                ?: return@edit
            prefs[key] = json.encodeToString(current.filterNot { it.localId == localId })
        }
        withContext(Dispatchers.IO) { runCatching { dirFor(localId).deleteRecursively() } }
    }

    /**
     * filesDir, not cacheDir: the system may evict a cache under storage
     * pressure, and a photo that disappears because the phone was full is the
     * silent drop this whole file exists to prevent.
     */
    private fun mediaRoot() = java.io.File(context.filesDir, "outbox-media")

    private fun dirFor(localId: String) = java.io.File(mediaRoot(), localId)

    override suspend fun saveMedia(
        localId: String,
        items: List<OutboxMediaBytes>,
    ): List<QueuedMedia> = withContext(Dispatchers.IO) {
        val dir = dirFor(localId)
        dir.mkdirs()
        items.mapIndexedNotNull { index, item ->
            // Index, not the original filename: the picker's name is attacker-
            // adjacent (it can contain separators) and we never show it here.
            val name = "$index.bin"
            runCatching { java.io.File(dir, name).writeBytes(item.bytes) }
                .map { QueuedMedia(fileName = name, contentType = item.contentType, name = item.name) }
                .getOrNull()
        }
    }

    override suspend fun readMedia(localId: String, item: QueuedMedia): ByteArray? =
        withContext(Dispatchers.IO) {
            val file = java.io.File(dirFor(localId), item.fileName)
            runCatching { if (file.isFile) file.readBytes() else null }.getOrNull()
        }

    override suspend fun clear() = mediaWrites.withLock {
        store.edit { it.clear() }
        // The whole directory rather than a walk over the rows: a row that failed to
        // decode is a row `all()` cannot see, and its photos would survive a per-row
        // sweep. What must not remain is the bytes.
        withContext(Dispatchers.IO) { runCatching { mediaRoot().deleteRecursively() } }
        Unit
    }

    override suspend fun pruneMedia() = mediaWrites.withLock {
        val live = all().map { it.localId }.toSet()
        withContext(Dispatchers.IO) {
            runCatching {
                mediaRoot().listFiles()?.forEach { dir ->
                    if (dir.name !in live) dir.deleteRecursively()
                }
            }
        }
        Unit
    }
}

/** What one flush attempt did, so the caller can refresh exactly what changed. */
data class FlushResult(
    val sent: List<String> = emptyList(),
    val blocked: List<String> = emptyList(),
    val stillQueued: List<String> = emptyList(),
)

/**
 * Drains the outbox. One at a time, in the order the person wrote them.
 *
 * SERIAL, not parallel, and that is a product decision rather than a
 * simplification: these are messages to one customer, and delivering "on my
 * way" before "running 20 late" would be worse than delivering both slowly.
 *
 * The mutex is what makes #234's flap requirement hold — a handoff between LTE
 * and Wi-Fi can fire two connectivity callbacks within a second, and without
 * it both would read the same queue and send it twice. The idempotency key
 * would still collapse them server-side, but the client would show two rows
 * and count two sends, and "the key saves us" is not a reason to send twice.
 */
class OutboxFlusher(
    private val outbox: Outbox,
    /** Injected so the age-out is assertable without waiting a day. */
    private val now: () -> Instant = { Instant.now() },
    /** #228: the reader's language, for the one sentence this writes itself. */
    locale: String? = null,
    private val currentLocale: suspend () -> String? = { locale },
    private val onBlocked: suspend (QueuedSend) -> Unit = {},
    /** A text goes stale. What somebody did on a task stays true. */
    private val agesOut: Boolean = true,
    private val send: suspend (QueuedSend) -> SendOutcome,
) {
    private val mutex = Mutex()

    suspend fun flush(
        isHeld: (String) -> Boolean = { false },
        accepts: suspend (QueuedSend) -> Boolean = { true },
    ): FlushResult = mutex.withLock {
        val sent = mutableListOf<String>()
        val blocked = mutableListOf<String>()
        val queued = mutableListOf<String>()

        for (item in outbox.all().sortedBy { it.createdAt }) {
            if (isHeld(item.localId) || !accepts(item)) continue
            // A blocked row waits for the person, never for the network.
            if (item.blocked) {
                blocked += item.localId
                continue
            }
            // Old enough that sending it is a decision rather than a delivery.
            // One with its own time is as new as that time, and the server says when it has passed.
            if (agesOut && !item.staleAcknowledged && item.goesAt == null && agedOut(item, now())) {
                val updated = item.copy(blocked = true, lastError = outboxStaleMessage(currentLocale()))
                if (outbox.replaceIfUnchanged(item, updated)) {
                    blocked += item.localId
                    if (accepts(updated)) onBlocked(updated)
                }
                continue
            }
            when (val outcome = send(item)) {
                is SendOutcome.Sent -> {
                    outbox.remove(item.localId)
                    sent += item.localId
                }
                is SendOutcome.Refused -> {
                    // An answer. Stop retrying and let the row explain itself.
                    val now = outcome.progress ?: item
                    val updated = now.copy(
                        attempts = item.attempts + 1,
                        lastError = outcome.message,
                        blocked = true,
                    )
                    if (outbox.replaceIfUnchanged(now, updated)) {
                        blocked += item.localId
                        if (accepts(updated)) onBlocked(updated)
                    }
                }
                is SendOutcome.Unreachable -> {
                    val now = outcome.progress ?: item
                    val updated = now.copy(attempts = item.attempts + 1, lastError = outcome.message)
                    if (outbox.replaceIfUnchanged(now, updated)) queued += item.localId
                    // Stop the pass: the network is down for this one, so it is
                    // down for the rest, and hammering it would only burn
                    // battery in the exact place battery matters.
                    break
                }
            }
        }
        FlushResult(sent = sent, blocked = blocked, stillQueued = queued)
    }
}

/**
 * True once a row has waited longer than [OUTBOX_AGE_OUT_HOURS].
 *
 * A createdAt we cannot parse is NEVER stale. Guessing "old" from an
 * unreadable timestamp would stop a message the person is still waiting on,
 * and of the two ways to be wrong that is the one that loses a delivery.
 */
private fun agedOut(item: QueuedSend, now: Instant): Boolean {
    val created = parseServerTime(item.createdAt) ?: return false
    return created.plus(OUTBOX_AGE_OUT_HOURS, ChronoUnit.HOURS).isBefore(now)
}

/** The three answers a flush can get, which is the distinction #234 turns on. */
sealed interface SendOutcome {
    data object Sent : SendOutcome

    /** The server answered no. Not retried automatically. [progress] is the row as the send left it. */
    data class Refused(val message: String, val progress: QueuedSend? = null) : SendOutcome

    /** We never got an answer. Stays queued. */
    data class Unreachable(val message: String, val progress: QueuedSend? = null) : SendOutcome
}
