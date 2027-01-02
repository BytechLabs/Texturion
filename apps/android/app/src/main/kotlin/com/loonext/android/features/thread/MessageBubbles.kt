package com.loonext.android.features.thread

import androidx.compose.foundation.layout.heightIn
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.ui.common.ButtonRow
import com.loonext.android.ui.common.IconSize
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.border
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.stateDescription
import com.loonext.android.core.model.MessageTaskLink
import coil3.compose.AsyncImage
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.core.model.SendFailureAction
import com.loonext.android.core.model.sendFailureAction
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.model.sendFailureMessage
import com.loonext.android.features.compose.MmsKind
import com.loonext.android.features.compose.icon
import com.loonext.android.features.compose.mmsKindOf
import com.loonext.android.features.tasks.ReferenceSource
import com.loonext.android.features.tasks.ReferenceText
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.touchTarget
import com.loonext.android.ui.common.announcesChanges
import java.time.ZoneId
import com.loonext.android.core.time.TimestampFormat

// 18dp with a 5dp corner on the side of whoever said it: theirs bottom-start, ours bottom-end.
internal val INBOUND_SHAPE = RoundedCornerShape(18.dp, 18.dp, 18.dp, 5.dp)
internal val OUTBOUND_SHAPE = RoundedCornerShape(18.dp, 18.dp, 5.dp, 18.dp)
private val NOTE_SHAPE = RoundedCornerShape(18.dp)

/** What a text leaves free on the other side, so whose it is shows at a glance. */
internal val OTHER_SIDE = 52.dp

/** On a tablet a line of text stops being easy to read past this. */
internal val TALK_WIDTH = 672.dp

fun bubbleTime(iso: String): String =
    parseServerTime(iso)?.let { TimestampFormat.clock(it, ZoneId.systemDefault()) }.orEmpty()

/**
 * Human delivery-state line for an outbound bubble.
 *
 * #228: [locale] defaults to English so the pure callers (and their tests) read
 * exactly as they did; every composable call site passes the reader's. The
 * FAILED arm is the API's own sentence, which is translated where it is written.
 */
fun deliveryLabel(message: Message, locale: String? = null): String? =
    when (message.status) {
        MessageStatus.QUEUED -> AppStrings.translate(locale, "thread.sending")
        MessageStatus.SENT -> AppStrings.translate(locale, "thread.sent")
        MessageStatus.DELIVERED -> AppStrings.translate(locale, "thread.delivered")
        MessageStatus.FAILED ->
            // #228: the locale goes on. Without it this one branch rendered
            // English while "Sending", "Sent" and "Delivered" above it were
            // translated — and it is the branch that says why a text did NOT
            // go, which is the line on a bubble that most needs reading.
            sendFailureMessage(message.error_code, locale)

        else -> null
    }

/** The task a text became, or the one a note is on. */
internal fun taskOf(message: Message): MessageTaskLink? =
    message.promoted_task ?: message.promoted_tasks?.firstOrNull() ?: message.task

/**
 * One message (D245): theirs on the left in green, ours on the right in ink, and
 * a note for the crew across the middle in yellow. It says its words and at most
 * one line under them; everything else is in the menu that a press opens. A done
 * message is crossed out, with a check.
 */
@Composable
internal fun MessageBubble(
    message: Message,
    /** The customer, the teammate who sent or wrote it, or the automation. */
    authorName: String,
    /** Opens everything that can be done with it. */
    onPress: () -> Unit,
    onRetry: () -> Unit,
    mintAttachmentUrl: suspend (String) -> String,
    onOpenAttachment: (AttachmentSummary) -> Unit,
    onOpenTask: ((taskId: String) -> Unit)? = null,
    /** #690: draws `#T-142` and friends as chips. Only an internal note uses it. */
    references: ReferenceSource? = null,
    onSelectPhone: ((String) -> Unit)? = null,
    modifier: Modifier = Modifier,
    reaction: String? = null,
    onSendAgain: (() -> Unit)? = null,
    onCall: (() -> Unit)? = null,
    mintOriginalAttachmentUrl: suspend (String) -> String = mintAttachmentUrl,
    /** Only a note's files can be deleted. What a customer sent or was sent stays. */
    onDeleteFile: ((AttachmentSummary) -> Unit)? = null,
    canDeleteFile: (AttachmentSummary) -> Boolean = { true },
    gettingFiles: Boolean = false,
    /** The first of somebody else's texts says whose they are. */
    namesSender: Boolean = false,
    /** Written by the only person here, so it needs no name. */
    ownNote: Boolean = false,
    /** The last thing said, and ours: whether it arrived is news. */
    showsArrival: Boolean = false,
    /** The last of the texts that also went to these people. */
    showsOthers: Boolean = false,
    /** Somebody who can't write to the customer isn't told who gets a reply. */
    canReply: Boolean = false,
    onOpenContact: ((contactId: String) -> Unit)? = null,
    /** The task it became, once its day is loaded. */
    task: TaskRow? = null,
    /** Its menu is open, and this shows which one that is about. */
    pressed: Boolean = false,
) {
    val outbound = message.direction == MessageDirection.OUTBOUND
    val note = message.direction == MessageDirection.NOTE
    val done = message.done_at != null
    val side = when {
        outbound -> Alignment.End
        else -> Alignment.Start
    }
    val media: @Composable () -> Unit = {
        MessageMedia(
            message = message,
            mintAttachmentUrl = mintAttachmentUrl,
            mintOriginalAttachmentUrl = mintOriginalAttachmentUrl,
            onLongPress = onPress,
            onOpenAttachment = onOpenAttachment,
            onDeleteFile = onDeleteFile.takeIf { note },
            canDeleteFile = canDeleteFile,
        )
    }

    // A photo has no room for a name, so there it stands above.
    val namedInside = namesSender && !note && message.attachments.isEmpty()
    Column(
        modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 3.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
        horizontalAlignment = side,
    ) {
        if (namesSender && !namedInside) {
            // Read out with the words below, so it isn't a stop of its own.
            Text(
                authorName,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 4.dp).clearAndSetSemantics {},
            )
        }
        Row(
            Modifier.padding(start = if (outbound) OTHER_SIDE else 0.dp, end = if (outbound || note) 0.dp else OTHER_SIDE),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (done && outbound) DoneCheck()
            Column(
                Modifier.weight(1f, fill = note).alpha(if (done) DONE_ALPHA else 1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
                horizontalAlignment = side,
            ) {
                if (!note && message.attachments.isNotEmpty()) media()
                if (note || message.body.isNotBlank()) {
                    MessageWords(
                        message = message,
                        authorName = authorName,
                        named = namedInside,
                        ownNote = ownNote,
                        onPress = onPress,
                        references = references,
                        onSelectPhone = onSelectPhone,
                        pressed = pressed,
                        gettingFiles = gettingFiles,
                        // Inside the card, so an internal photo never looks like one the customer got.
                        files = media.takeIf { note && message.attachments.isNotEmpty() },
                    )
                }
            }
            if (done && !outbound) DoneCheck()
        }
        reaction?.let {
            Text(
                it,
                style = MaterialTheme.typography.labelMedium,
                modifier = Modifier
                    .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(16.dp))
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            )
        }
        val made = taskOf(message).takeUnless { done || task?.task?.done == true }
        val unsent = outbound && (message.status == MessageStatus.FAILED || message.status == MessageStatus.QUEUED)
        val others = message.also_to?.takeIf { showsOthers && it.isNotEmpty() }
        when {
            others != null -> OthersLine(others, authorName.takeIf { canReply }, onOpenContact, onSelectPhone)
            unsent || (showsArrival && made == null) -> DeliveryLine(message, onRetry, onSendAgain, onCall)
            made != null -> TaskWords(made, ours = outbound, onOpenTask)
        }
    }
}

private const val DONE_ALPHA = 0.65f

@Composable
private fun DoneCheck() {
    Icon(
        Icons.Outlined.CheckCircle,
        contentDescription = t("thread.done"),
        tint = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.size(IconSize.Default),
    )
}

/** The words, on the colour that says whose they are. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageWords(
    message: Message,
    authorName: String,
    /** The first of a colleague's in a row says whose they are. */
    named: Boolean,
    ownNote: Boolean,
    onPress: () -> Unit,
    references: ReferenceSource?,
    onSelectPhone: ((String) -> Unit)?,
    pressed: Boolean,
    gettingFiles: Boolean,
    files: (@Composable () -> Unit)?,
) {
    val outbound = message.direction == MessageDirection.OUTBOUND
    val note = message.direction == MessageDirection.NOTE
    val failed = outbound && message.status == MessageStatus.FAILED
    val scheme = MaterialTheme.colorScheme
    val shape = when {
        note -> NOTE_SHAPE
        outbound -> OUTBOUND_SHAPE
        else -> INBOUND_SHAPE
    }
    val (fill, ink) = when {
        note -> NoteYellow.fill() to NoteYellow.ink()
        // They never got it, so it isn't one of ours in the talk.
        failed -> scheme.surface to scheme.onSurface
        outbound -> scheme.primary to scheme.onPrimary
        else -> bubbleInColor() to scheme.onSurface
    }
    val from = when {
        note && ownNote -> t("thread.noteOwn")
        note -> t("thread.noteFrom", "name" to authorName)
        else -> t("thread.messageAuthorPrefix", "name" to authorName)
    }
    val sentAt = TimestampFormat.exact(message.created_at, LocalAppLocale.current)
    val words = MaterialTheme.typography.bodyLarge.copy(
        lineHeight = 23.sp,
        textDecoration = if (message.done_at != null) TextDecoration.LineThrough else null,
    )
    Column(
        Modifier
            .then(if (note) Modifier.fillMaxWidth() else Modifier)
            .then(if (pressed) Modifier.border(2.dp, scheme.onSurface.copy(alpha = 0.4f), shape) else Modifier)
            .clip(shape)
            .background(fill)
            .then(if (failed) Modifier.dashed(scheme.error.copy(alpha = 0.6f), shape) else Modifier)
            // A tap and a hold both open it: nobody has to know which.
            .combinedClickable(onClickLabel = t("thread.more"), onLongClick = onPress, onClick = onPress)
            .semantics {
                if (!note) text = AnnotatedString(from)
                stateDescription = sentAt
            }
            .heightIn(min = 48.dp)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        if (note || named) {
            Text(
                if (note) from else authorName,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold,
                color = ink,
                modifier = if (note) Modifier else Modifier.clearAndSetSemantics {},
            )
        }
        if (message.body.isNotBlank() && note && references != null) {
            // An internal note only: the words to a customer are never read for references.
            ReferenceText(text = message.body, source = references, style = words.copy(color = ink))
        } else if (message.body.isNotBlank()) {
            Text(phonesPressable(message.body, onSelectPhone), style = words, color = ink)
        }
        files?.let {
            Spacer(Modifier.height(8.dp))
            it()
        }
        if (gettingFiles) {
            Text(
                t("thread.addingFiles"),
                style = MaterialTheme.typography.bodySmall,
                color = ink,
                modifier = Modifier.padding(top = 4.dp).announcesChanges(),
            )
        }
    }
}

private fun Modifier.dashed(color: Color, shape: Shape): Modifier = drawBehind {
    val width = 2.dp.toPx()
    drawOutline(
        shape.createOutline(size, layoutDirection, this),
        color,
        // Half of it is outside the shape, and clipped.
        style = Stroke(width * 2, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx()))),
    )
}

/** A phone number in a text can be pressed. */
@Composable
private fun phonesPressable(body: String, onSelect: ((String) -> Unit)?): AnnotatedString = remember(body, onSelect) {
    buildAnnotatedString {
        append(body)
        if (onSelect == null) return@buildAnnotatedString
        for (phone in messagePhones(body)) {
            addLink(pressable(phone.e164, onSelect), phone.start, phone.end)
        }
    }
}

internal fun pressable(id: String, onSelect: (String) -> Unit) = LinkAnnotation.Clickable(
    tag = id,
    styles = TextLinkStyles(style = SpanStyle(textDecoration = TextDecoration.Underline)),
    linkInteractionListener = { onSelect(id) },
)

/** A message's photos, then its recordings, then its other files. */
@Composable
private fun MessageMedia(
    message: Message,
    mintAttachmentUrl: suspend (String) -> String,
    mintOriginalAttachmentUrl: suspend (String) -> String,
    onLongPress: () -> Unit,
    onOpenAttachment: (AttachmentSummary) -> Unit,
    onDeleteFile: ((AttachmentSummary) -> Unit)?,
    canDeleteFile: (AttachmentSummary) -> Boolean,
) {
    fun deleteAction(file: AttachmentSummary): (() -> Unit)? =
        onDeleteFile?.takeIf { canDeleteFile(file) }?.let { delete -> { delete(file) } }
    val spacing = Modifier.padding(bottom = 4.dp)
    val byKind = message.attachments.groupBy { mmsKindOf(it.content_type) }
    byKind[MmsKind.Image].orEmpty().forEach { attachment ->
        SignedAttachmentImage(
            attachment = attachment,
            mintUrl = mintAttachmentUrl,
            mintOriginal = { mintOriginalAttachmentUrl(attachment.id) },
            onDelete = deleteAction(attachment),
            onLongPress = onLongPress,
            modifier = spacing,
        )
    }
    byKind[MmsKind.Audio].orEmpty().forEach { attachment ->
        AttachmentAudio(
            attachment = attachment,
            mintUrl = mintAttachmentUrl,
            mintOriginal = { mintOriginalAttachmentUrl(attachment.id) },
            onDelete = deleteAction(attachment),
            modifier = spacing,
        )
    }
    (byKind - setOf(MmsKind.Image, MmsKind.Audio)).values.flatten().forEach { attachment ->
        if (isVideoWithStill(attachment.content_type, attachment.has_preview)) {
            SignedVideoStill(
                attachment = attachment,
                mintUrl = mintAttachmentUrl,
                mintOriginal = { mintOriginalAttachmentUrl(attachment.id) },
                onDelete = deleteAction(attachment),
                onLongPress = onLongPress,
                modifier = spacing,
            )
            return@forEach
        }
        AttachmentFileChip(
            attachment = attachment,
            onInk = message.direction == MessageDirection.OUTBOUND,
            onOpen = { onOpenAttachment(attachment) },
            mintOriginal = { mintOriginalAttachmentUrl(attachment.id) },
            onDelete = deleteAction(attachment),
            onLongPress = onLongPress,
            modifier = spacing,
        )
    }
}

/** The one word under a text that is a task, and the way to open it. Its day is behind the line under the name. Gone once it is done. */
@Composable
private fun TaskWords(link: MessageTaskLink, ours: Boolean, onOpenTask: ((taskId: String) -> Unit)?) {
    val opens = t("thread.openTaskAria", "title" to link.title)
    // Right under the text it belongs to. A thumb gets 48dp all the same: Compose lets a press reach past the edges.
    Box(
        Modifier
            .clickable(enabled = onOpenTask != null, onClickLabel = opens, role = Role.Button) { onOpenTask?.invoke(link.id) }
            .heightIn(min = 24.dp)
            .widthIn(min = 48.dp)
            .padding(horizontal = 4.dp),
        contentAlignment = if (ours) Alignment.TopEnd else Alignment.TopStart,
    ) {
        Text(
            t("thread.task"),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** Whether the last text arrived, or why one didn't and the one thing to do about it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DeliveryLine(
    message: Message,
    onRetry: () -> Unit,
    onSendAgain: (() -> Unit)?,
    onCall: (() -> Unit)?,
) {
    val label = deliveryLabel(message, LocalAppLocale.current) ?: return
    val failed = message.status == MessageStatus.FAILED
    val failureAction = if (failed && !message.automated) {
        sendFailureAction(message.error_reason, message.error_code)
    } else {
        null
    }
    val followUp = when {
        failureAction == SendFailureAction.Call && onCall != null ->
            t("thread.callThemInstead") to onCall
        failureAction == SendFailureAction.SendAgain && onSendAgain != null &&
            message.error_code != "send_interrupted" && message.body.isNotBlank() ->
            t("thread.sendAgain") to if (message.resendsByServer) onRetry else onSendAgain
        message.retryable -> t("thread.sendAgain") to onRetry
        else -> null
    }
    // Flows onto a second line at a large text size, so the button is never squeezed out.
    FlowRow(
        Modifier.padding(horizontal = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            label,
            style = MaterialTheme.typography.bodySmall,
            color = if (failed) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.announcesChanges(),
        )
        followUp?.let { (words, act) -> SecondaryButton(onClick = act, compact = true) { Text(words) } }
    }
}

/**
 * A locally-queued send awaiting the server's queued row.
 *
 * #234: the actions appear only once the message is DURABLY queued — waiting
 * for signal, or stopped and asking. A send that is simply in flight is a
 * second long and offering to cancel it invites a race with its own success.
 * *Applying: the Zen of Clarity — a control appears when there is a decision
 * to make, not on every row that might one day have one.*
 */
@Composable
fun PendingBubble(
    pending: PendingSend,
    modifier: Modifier = Modifier,
    onSendNow: () -> Unit = {},
    onDelete: () -> Unit = {},
    onDeleteNote: () -> Unit = {},
) {
    if (pending.note != null) {
        Column(
            modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 3.dp),
        ) {
            WaitingNoteText(
                pending.note,
                onRetry = onSendNow,
                onDelete = onDeleteNote,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(NOTE_SHAPE)
                    .background(NoteYellow.fill())
                    .padding(horizontal = 14.dp, vertical = 10.dp),
            )
        }
        return
    }
    Column(
        modifier
            .fillMaxWidth()
            .padding(start = 16.dp + OTHER_SIDE, end = 16.dp, top = 3.dp, bottom = 3.dp),
        horizontalAlignment = Alignment.End,
    ) {
        Column(
            Modifier
                .clip(OUTBOUND_SHAPE)
                .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.85f))
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            if (pending.mediaCount > 0) {
                Text(
                    if (pending.mediaCount == 1) t("thread.oneAttachment")
                    else t(
                        "thread.manyAttachments",
                        "count" to pending.mediaCount.toString(),
                    ),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onPrimary,
                )
            }
            if (pending.body.isNotBlank()) {
                Text(
                    pending.body,
                    style = MaterialTheme.typography.bodyLarge.copy(lineHeight = 23.sp),
                    color = MaterialTheme.colorScheme.onPrimary,
                )
            }
        }
        // #234: three states, three sentences. A queued message must never
        // read as one that is on its way — that is the whole point of the
        // outbox, and "Sending…" for a phone with no bars is a lie the person
        // only discovers when the customer says nobody called them back.
        Text(
            when {
                pending.blockedReason != null -> pending.blockedReason
                pending.queued -> t("thread.queuedOffline")
                else -> t("thread.sending")
            },
            style = MaterialTheme.typography.bodySmall,
            color = if (pending.blockedReason != null) MaterialTheme.colorScheme.error
                    else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 3.dp),
        )
        if (pending.queued || pending.blockedReason != null) {
            ButtonRow(horizontal = Alignment.End) {
                // "Send now" leads because it is what the person wants in every
                // case that put a control here: the bars came back, the cap
                // reset, the old message still matters.
                SecondaryButton(
                    onClick = onSendNow,
                    modifier = Modifier.touchTarget(),
                    compact = true,
                ) {
                    Text(t("thread.sendNow"))
                }
                SecondaryButton(
                    compact = true,
                    onClick = onDelete,
                    modifier = Modifier.touchTarget(),
                ) {
                    Text(t("common.delete"))
                }
            }
        }
    }
}

/** When a stretch of talk began: "Today 8:27 AM". */
@Composable
internal fun TimeHeadingLine(label: String, modifier: Modifier = Modifier) {
    Text(
        label,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp).semantics { heading() },
    )
}

/**
 * Inline MMS image via a short-lived signed URL minted per view (BINDING:
 * never cached). One automatic re-mint on load failure covers expiry races;
 * after that, an honest tap-to-retry chip.
 */
@Composable
fun SignedAttachmentImage(
    attachment: AttachmentSummary,
    mintUrl: suspend (String) -> String,
    mintOriginal: suspend () -> String,
    modifier: Modifier = Modifier,
    onDelete: (() -> Unit)? = null,
    onLongPress: (() -> Unit)? = null,
) {
    var url by remember(attachment.id) { mutableStateOf<String?>(null) }
    var mintKey by remember(attachment.id) { mutableStateOf(0) }
    var autoRetried by remember(attachment.id) { mutableStateOf(false) }
    var failed by remember(attachment.id) { mutableStateOf(false) }
    val holds = LocalFileHolds.current
    val isHeld = holds.isHeld(attachment)
    var open by remember(attachment.id) { mutableStateOf(false) }
    val photo = attachment.file_name ?: t("thread.photo")

    LaunchedEffect(attachment.id, isHeld, mintKey) {
        failed = false
        if (isHeld) return@LaunchedEffect
        url = try {
            mintUrl(attachment.id)
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            if (cause.isFileOnHold) holds.set(attachment, true) else failed = true
            null
        }
    }

    when {
        failed -> Text(
            t("thread.photoUnavailable"),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = modifier.clickable {
                autoRetried = false
                mintKey++
            },
        )

        isHeld -> HeldPhoto(attachment, photo, modifier.size(width = 220.dp, height = 140.dp), onLongPress)

        url == null -> Box(
            modifier
                .size(width = 220.dp, height = 140.dp)
                .background(
                    MaterialTheme.colorScheme.surfaceContainerHigh,
                    RoundedCornerShape(14.dp),
                ),
            contentAlignment = Alignment.Center,
        ) { LoadingIndicator() }

        else -> AsyncImage(
            model = url,
            contentDescription = photo,
            contentScale = ContentScale.Crop,
            onError = {
                if (!autoRetried) {
                    autoRetried = true
                    mintKey++
                } else {
                    failed = true
                }
            },
            modifier = modifier
                .widthIn(max = 240.dp)
                .height(180.dp)
                .clip(RoundedCornerShape(14.dp))
                .combinedClickable(
                    role = Role.Button,
                    onClickLabel = t("thread.openPhoto"),
                    onClick = { open = true },
                    onLongClick = onLongPress,
                ),
        )
    }
    if (open) {
        AttachmentViewer(
            label = photo,
            contentType = attachment.content_type,
            fileName = attachmentFileName(attachment),
            preview = url,
            mintOriginal = mintOriginal,
            onDelete = onDelete,
            onClose = { open = false },
        )
    }
}

/**
 * Non-image attachment in a bubble (#189): a calm tappable file chip with a
 * kind icon, file name (or the kind, for MMS media without one) and size. Paper chip on
 * the ink bubble, inset chip on paper, so it reads in both directions. Tap
 * mints a signed URL and opens the file.
 */
@Composable
fun AttachmentFileChip(
    attachment: AttachmentSummary,
    onInk: Boolean,
    onOpen: () -> Unit,
    mintOriginal: suspend () -> String,
    modifier: Modifier = Modifier,
    onDelete: (() -> Unit)? = null,
    onLongPress: (() -> Unit)? = null,
    /** False where [onLongPress] opens a menu with it. */
    offersSave: Boolean = true,
) {
    val kind = mmsKindOf(attachment.content_type)
    val video = kind == MmsKind.Video
    var open by remember(attachment.id) { mutableStateOf(false) }
    val holds = LocalFileHolds.current
    val label = attachment.file_name ?: t(kind.labelKey)
    if (holds.isHeld(attachment)) {
        HeldFileRow(attachment, label, modifier, onLongPress)
        return
    }
    val chipBg = if (onInk) MaterialTheme.colorScheme.surface
    else MaterialTheme.colorScheme.surfaceContainer
    val interaction = remember { MutableInteractionSource() }
    Row(
        modifier
            .pressScale(interaction)
            .clip(RoundedCornerShape(12.dp))
            .background(chipBg)
            .padding(end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier.weight(1f, fill = false)
                .combinedClickable(
                    interactionSource = interaction,
                    indication = LocalIndication.current,
                    role = Role.Button,
                    onLongClick = onLongPress,
                    onLongClickLabel = if (offersSave) null else t("thread.fileActions", "name" to label),
                    onClick = { if (video) open = true else onOpen() },
                )
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(30.dp)
                    .background(MaterialTheme.colorScheme.surfaceContainerHigh, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    if (video) Icons.Outlined.PlayArrow else kind.icon,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.secondary,
                    modifier = Modifier.size(IconSize.Small),
                )
            }
            Spacer(Modifier.width(8.dp))
            Text(
                label,
                style = MaterialTheme.typography.labelMedium.copy(
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (!video && offersSave) {
            AttachmentSaveButton(attachment.content_type, attachmentFileName(attachment), mintOriginal, onDelete = onDelete)
        }
    }
    if (open) {
        AttachmentViewer(
            label = t(kind.labelKey),
            contentType = attachment.content_type,
            fileName = attachmentFileName(attachment),
            mintOriginal = {
                try {
                    mintOriginal()
                } catch (cause: ApiException) {
                    if (cause.isFileOnHold) {
                        open = false
                        holds.setAndExplain(attachment)
                    }
                    throw cause
                }
            },
            onDelete = onDelete,
            onClose = { open = false },
        )
    }
}
