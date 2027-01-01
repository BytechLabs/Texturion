package com.loonext.android.features.settings

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.TrashItem
import com.loonext.android.core.model.TrashKind
import com.loonext.android.core.model.TrashLinkedTask
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.calls.formatCallDuration
import com.loonext.android.features.tasks.formatWhen
import com.loonext.android.features.tasks.taskWhen
import com.loonext.android.ui.common.formatPhone
import java.time.Duration
import java.time.Instant
import java.time.ZonedDateTime

/** Looks a catalogue key up: `say("trash.restore")`, `say("trash.daysLeftMany", mapOf("count" to "5"))`. */
internal typealias Say = (String, Map<String, String>) -> String

private val ONE_DAY: Duration = Duration.ofDays(1)

/**
 * #735: whole days until the nightly purge, rounded up, and 0 when less than a
 * day remains, so "1 day left" never means "gone in an hour". Mirrors web's
 * `daysLeft` in `lib/settings/trash-row.ts`.
 */
internal fun trashDaysLeft(purgeAfter: String, now: Instant = Instant.now()): Int {
    val at = parseServerTime(purgeAfter) ?: return 0
    val remaining = Duration.between(now, at)
    if (remaining < ONE_DAY) return 0
    return ((remaining.toMillis() + ONE_DAY.toMillis() - 1) / ONE_DAY.toMillis()).toInt()
}

internal fun trashDaysLeftLabel(purgeAfter: String, say: Say, now: Instant = Instant.now()): String =
    when (val days = trashDaysLeft(purgeAfter, now)) {
        0 -> say("trash.daysLeftToday", emptyMap())
        1 -> say("trash.daysLeftOne", emptyMap())
        else -> say("trash.daysLeftMany", mapOf("count" to "$days"))
    }

/** What the item is, in a word. */
internal fun trashKindLabel(item: TrashItem, say: Say): String = when (item.kind) {
    TrashKind.CONVERSATION -> say("trash.kindConversation", emptyMap())
    TrashKind.MESSAGE ->
        if (item.message?.direction == "note") say("trash.kindNote", emptyMap())
        else say("trash.kindMessage", emptyMap())
    TrashKind.CALL -> say("trash.kindCall", emptyMap())
    TrashKind.VOICEMAIL -> say("trash.kindVoicemail", emptyMap())
    TrashKind.CONTACT -> say("trash.kindContact", emptyMap())
    TrashKind.FILE -> say(if (trashIsPhoto(item)) "trash.kindPhoto" else "trash.kindFile", emptyMap())
    TrashKind.TASK -> say("trash.kindTask", emptyMap())
    else -> item.kind
}

internal fun trashIsPhoto(item: TrashItem): Boolean =
    item.kind == TrashKind.FILE && item.file?.content_type?.startsWith("image/") == true

/** The customer's name, or their number when there is no name. */
private fun trashCustomerLabel(item: TrashItem): String? {
    val name = when (item.kind) {
        TrashKind.CONVERSATION -> item.conversation?.contact_name
        TrashKind.MESSAGE -> item.message?.contact_name
        TrashKind.CALL -> item.call?.contact_name
        TrashKind.CONTACT -> item.contact?.contact_name
        TrashKind.FILE -> item.file?.contact_name
        TrashKind.TASK -> item.task?.contact_name
        else -> item.voicemail?.contact_name
    }
    return name?.trim()?.takeIf { it.isNotEmpty() }
        ?: trashContactPhone(item)?.let { formatPhone(it) }
}

private fun trashFileName(item: TrashItem): String? =
    item.file?.file_name?.trim()?.takeIf { it.isNotEmpty() }

private fun trashTaskTitle(item: TrashItem): String? =
    item.task?.title?.trim()?.takeIf { it.isNotEmpty() }

/** Whose it is. A task, and a file on a task without a customer, goes by its own name. */
internal fun trashWhoLabel(item: TrashItem, say: Say): String =
    trashTaskTitle(item)
        ?: trashCustomerLabel(item)
        ?: trashFileName(item)
        ?: if (item.kind == TrashKind.FILE) trashKindLabel(item, say) else say("trash.unknownContact", emptyMap())

/** The one sentence before something is erased for good. */
internal fun trashPurgeLabel(item: TrashItem, say: Say): String {
    if (trashIsPhoto(item)) return say("trash.purgePhoto", emptyMap())
    trashFileName(item)?.let { return say("trash.purgeFile", mapOf("name" to it)) }
    trashTaskTitle(item)?.let { return say("trash.purgeTask", mapOf("title" to it)) }
    val key = when (item.kind) {
        TrashKind.CONVERSATION -> "trash.purgeConversation"
        TrashKind.MESSAGE -> when (item.message?.direction) {
            "note" -> "trash.purgeNote"
            "outbound" -> "trash.purgeMessageTo"
            else -> "trash.purgeMessageFrom"
        }
        TrashKind.CALL -> "trash.purgeCall"
        TrashKind.VOICEMAIL -> "trash.purgeVoicemail"
        TrashKind.CONTACT -> "trash.purgeContact"
        else -> null
    }
    val who = trashCustomerLabel(item)
    return if (key == null || who == null) say("trash.purgeUnnamed", emptyMap()) else say(key, mapOf("who" to who))
}

/** A task by its title, or by its number when the API sends no title. */
internal fun trashTaskLabel(task: TrashLinkedTask, say: Say): String {
    val title = task.title?.trim()?.takeIf { it.isNotEmpty() }
        ?: return say(
            if (task.trashed) "trash.includesJob" else "trash.linkedJob",
            mapOf("number" to task.number.toString()),
        )
    return say(if (task.trashed) "trash.includesTask" else "trash.linkedTask", mapOf("title" to title))
}

internal fun trashContactPhone(item: TrashItem): String? = when (item.kind) {
    TrashKind.CONVERSATION -> item.conversation?.contact_phone
    TrashKind.MESSAGE -> item.message?.contact_phone
    TrashKind.CALL -> item.call?.contact_phone
    TrashKind.CONTACT -> item.contact?.contact_phone
    TrashKind.FILE -> item.file?.contact_phone
    TrashKind.TASK -> item.task?.contact_phone
    else -> item.voicemail?.contact_phone
}

/** The customer's number, when it is what [label] says, so it can be copied. */
internal fun trashNumberIn(label: String, item: TrashItem): String? =
    trashContactPhone(item)?.takeIf { formatPhone(it) == label }

/** The deleted text or note itself, or null when there are no words to show. */
internal fun trashWords(item: TrashItem): String? =
    item.message?.takeIf { item.kind == TrashKind.MESSAGE }?.snippet?.trim()?.takeIf { it.isNotEmpty() }

/** The second line: what is inside, in a few words. A text is quoted, or a short one reads as a label. */
internal fun trashDetailLabel(item: TrashItem, say: Say): String = when (item.kind) {
    TrashKind.CONVERSATION -> {
        val count = item.conversation?.message_count ?: 0
        say(if (count == 1) "trash.messageCountOne" else "trash.messageCountMany", mapOf("count" to "$count"))
    }
    TrashKind.MESSAGE ->
        trashWords(item)?.let { say("trash.quoted", mapOf("text" to it)) } ?: say("trash.noSnippet", emptyMap())
    TrashKind.CALL -> {
        val outcome = item.call?.outcome
        val base = when (outcome) {
            "missed" -> say("trash.callOutcomeMissed", emptyMap())
            "voicemail" -> say("trash.callOutcomeVoicemail", emptyMap())
            else -> say("trash.callOutcomeAnswered", emptyMap())
        }
        if (item.call?.has_voicemail == true && outcome != "voicemail") {
            "$base. ${say("trash.callWithVoicemail", emptyMap())}"
        } else {
            base
        }
    }
    TrashKind.VOICEMAIL -> {
        val seconds = item.voicemail?.voicemail_seconds
        if (seconds != null && seconds > 0) say("trash.voicemailLength", mapOf("duration" to formatCallDuration(seconds, say)))
        else say("trash.kindVoicemail", emptyMap())
    }
    TrashKind.CONTACT -> item.contact
        ?.takeIf { !it.contact_name.isNullOrBlank() }
        ?.contact_phone
        ?.let(::formatPhone)
        .orEmpty()
    // Under the customer: what it is, by name only when the name says more than "Photo".
    TrashKind.FILE -> when {
        trashCustomerLabel(item) != null ->
            trashFileName(item).takeUnless { trashIsPhoto(item) } ?: trashKindLabel(item, say)
        trashIsPhoto(item) && trashFileName(item) != null -> trashKindLabel(item, say)
        else -> ""
    }
    TrashKind.TASK -> trashCustomerLabel(item).orEmpty()
    else -> ""
}

/** "Booked Sat 10 AM": what tells two deleted tasks of one name apart. Null when nobody gave it a time. */
internal fun trashTimeLine(item: TrashItem, now: ZonedDateTime, locale: String?): String? {
    val time = item.task?.let { taskWhen(it.scheduled_at, it.due_on, it.due_at, now) } ?: return null
    val isPast = time.day < now.toLocalDate()
    val key = when {
        time.booked -> if (isPast) "thread.leadWasBooked" else "contactsTasks.bookedWhen"
        else -> if (isPast) "thread.leadWasDue" else "contactsTasks.dueWhen"
    }
    return AppStrings.translate(locale, key, mapOf("when" to formatWhen(time, now, locale)))
}

/** "Includes the 3 after it": the ones of its repeat that come back with it. Null when it is alone. */
internal fun trashLaterLine(item: TrashItem, say: Say): String? = when (val later = item.task?.later ?: 0) {
    0 -> null
    1 -> say("trash.includesLaterOne", emptyMap())
    else -> say("trash.includesLaterMany", mapOf("count" to "$later"))
}

/** "Deleted 3:42 PM by Dana Lee". Without the by-clause when the server doesn't know who. */
internal fun trashDeletedLine(
    item: TrashItem,
    meUserId: String,
    names: Map<String, String>,
    deletedAt: String,
    say: Say,
): String {
    val by = item.deleted_by_user_id ?: return say("trash.deletedByUnknown", mapOf("when" to deletedAt))
    val who = if (by == meUserId) say("trash.you", emptyMap()) else names[by] ?: say("trash.someone", emptyMap())
    return say("trash.deletedByLine", mapOf("when" to deletedAt, "who" to who))
}

/** A row's identity: a call and its voicemail share one id, so the kind is part of it. */
internal fun trashKey(item: TrashItem): String = "${item.kind}:${item.id}"
