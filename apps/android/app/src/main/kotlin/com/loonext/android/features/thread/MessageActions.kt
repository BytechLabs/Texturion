package com.loonext.android.features.thread

import com.loonext.android.ui.common.IconSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddTask
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.CheckBox
import androidx.compose.material.icons.outlined.CheckBoxOutlineBlank
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Photo
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.SelectAll
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.outlined.Videocam
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.time.parseServerTime
import java.time.ZoneId
import com.loonext.android.features.compose.AttachmentPicker
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.MessageActionId
import com.loonext.android.ui.common.RecordViewer
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.messageActions
import com.loonext.android.ui.common.visible
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.core.time.TimestampFormat

/**
 * Long-press actions for one message, drawn from `messageActions` (#712): copy,
 * done toggle, pin/unpin, retry (failed sends only, honoring the retry rule),
 * Make a task, add files to a note, and delete.
 */
@Composable
fun MessageActionsSheet(
    message: Message,
    /** The customer, the teammate who wrote it, or the automation. */
    authorName: String,
    /** The customer's own zone, when it is known. */
    theirZone: ZoneId?,
    viewer: RecordViewer,
    meUserId: String,
    onToggleDone: () -> Unit,
    onTogglePin: () -> Unit,
    onRetry: () -> Unit,
    onMakeTask: () -> Unit,
    onOpenTask: () -> Unit,
    onEdit: () -> Unit,
    onAddFiles: () -> Unit,
    onCopied: () -> Unit,
    onDelete: () -> Unit,
    onDismiss: () -> Unit,
    /** The line under it already names who else got it. */
    showsOthers: Boolean = false,
) {
    val clipboard = LocalClipboardManager.current
    val haptics = rememberHaptics()
    var selecting by remember { mutableStateOf(false) }
    AppSheet(onDismissRequest = onDismiss) {
        // #180 contract: sheet roots scroll so rows are reachable at ANY
        // viewport height (inert on tall screens).
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
            Text(
                if (selecting) t("thread.selectMessageText") else messageDetails(message, authorName, theirZone, showsOthers, LocalAppLocale.current),
                style = if (selecting) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodySmall,
                color = if (selecting) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = (if (selecting) Modifier.asHeading() else Modifier).padding(horizontal = 20.dp, vertical = 8.dp),
            )
            if (selecting) {
                SelectionContainer {
                    Text(
                        message.body,
                        style = MaterialTheme.typography.bodyLarge,
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp),
                    )
                }
                Spacer(Modifier.height(24.dp))
                return@Column
            }
            // #712: the rows ARE the message's action list. The long-press sheet is
            // the only surface a bubble has, and it draws what messageActions says.
            messageActions(message, viewer, meUserId)
                .visible()
                .forEach { action ->
                    ActionRow(
                        icon = messageActionIcon(action.id),
                        label = t(action.labelKey),
                        on = action.checked,
                        destructive = action.destructive,
                    ) {
                        when (action.id) {
                            MessageActionId.COPY_TEXT -> {
                                haptics.tap()
                                clipboard.setText(AnnotatedString(message.body))
                                onCopied()
                                onDismiss()
                            }
                            MessageActionId.SELECT_TEXT -> {
                                haptics.tap()
                                selecting = true
                            }
                            MessageActionId.EDIT -> {
                                haptics.tap()
                                onEdit()
                            }
                            MessageActionId.DONE -> {
                                haptics.confirm()
                                onToggleDone()
                                onDismiss()
                            }
                            MessageActionId.PIN -> {
                                haptics.tap()
                                onTogglePin()
                                onDismiss()
                            }
                            MessageActionId.RETRY -> {
                                haptics.confirm()
                                onRetry()
                                onDismiss()
                            }
                            // The sheet closes; the task sheet opens from the screen.
                            MessageActionId.MAKE_TASK -> {
                                haptics.tap()
                                onMakeTask()
                            }
                            MessageActionId.OPEN_TASK -> {
                                haptics.tap()
                                onOpenTask()
                            }
                            MessageActionId.ADD_FILES -> {
                                haptics.tap()
                                onAddFiles()
                            }
                            MessageActionId.DELETE -> {
                                haptics.tap()
                                onDelete()
                            }
                        }
                    }
                }
            Spacer(Modifier.height(24.dp))
        }
    }
}

/** Who, when and whether it arrived: what a text leaves out, said in its menu (D245). */
internal fun messageDetails(message: Message, authorName: String, theirZone: ZoneId?, showsOthers: Boolean, locale: String): String {
    val at = parseServerTime(message.created_at)
    val theirs = theirZone?.takeIf { at != null && it.rules.getOffset(at) != ZoneId.systemDefault().rules.getOffset(at) }
    return listOfNotNull(
        authorName,
        TimestampFormat.label(message.created_at, TimestampFormat.Style.CLOCK, locale),
        if (at != null && theirs != null) {
            AppStrings.translate(locale, "thread.sentTheirTime", mapOf("time" to TimestampFormat.clock(at, theirs, locale)))
        } else {
            null
        },
        AppStrings.translate(locale, "thread.delivered").takeIf {
            message.direction == MessageDirection.OUTBOUND && message.status == MessageStatus.DELIVERED
        },
        message.edited_at?.let { AppStrings.translate(locale, "contactsTasks.commentEdited") },
        message.also_to?.takeIf { !showsOthers && it.isNotEmpty() }?.let { alsoSentTo(it, locale).replaceFirstChar(Char::lowercase) },
    ).joinToString(", ")
}

/** Where the files for a note come from. */
@Composable
internal fun AddFilesSheet(picker: AttachmentPicker, onDismiss: () -> Unit) {
    val haptics = rememberHaptics()

    fun pick(open: () -> Unit) {
        haptics.tap()
        onDismiss()
        open()
    }

    AppSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            ActionRow(Icons.Outlined.PhotoCamera, t("thread.takePhoto")) { pick(picker.takePhoto) }
            picker.recordVideo?.let { record ->
                ActionRow(Icons.Outlined.Videocam, t("thread.recordVideo")) { pick(record) }
            }
            ActionRow(Icons.Outlined.Photo, t("thread.photosAndVideos")) { pick(picker.pickPhotos) }
            ActionRow(Icons.Outlined.AttachFile, t("thread.attachFiles")) { pick(picker.pickFiles) }
        }
    }
}

private fun messageActionIcon(id: String): ImageVector = when (id) {
    MessageActionId.COPY_TEXT -> Icons.Outlined.ContentCopy
    MessageActionId.SELECT_TEXT -> Icons.Outlined.SelectAll
    MessageActionId.EDIT -> Icons.Outlined.Edit
    MessageActionId.RETRY -> Icons.Outlined.Refresh
    MessageActionId.DONE -> Icons.Outlined.CheckCircle
    MessageActionId.MAKE_TASK -> Icons.Outlined.AddTask
    MessageActionId.OPEN_TASK -> Icons.Outlined.TaskAlt
    MessageActionId.PIN -> Icons.Outlined.PushPin
    MessageActionId.ADD_FILES -> Icons.Outlined.AttachFile
    else -> Icons.Outlined.Delete
}

/**
 * One sheet row.
 *
 * #465: a sheet holds two different kinds of thing and used to draw them the
 * same way — "Copy text" DOES something once, while done and pinned are STATES
 * you are in. `on` splits them: a state row carries a trailing mark and names
 * the state ("Pinned"), an action row carries none and names the verb. Same
 * rule on all three clients, so a crew that learns it once has learnt it
 * everywhere.
 */
@Composable
internal fun ActionRow(
    icon: ImageVector,
    label: String,
    /** Null = an action. Non-null = a state, drawn with a trailing mark. */
    on: Boolean? = null,
    /** #691: a row that removes something, drawn in the error colour. */
    destructive: Boolean = false,
    // Last so every call site keeps passing it as a trailing lambda.
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .then(
                if (on != null) {
                    Modifier.semantics { toggleableState = ToggleableState(on) }
                } else {
                    Modifier
                }
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            icon,
            contentDescription = null,
            tint = if (destructive) {
                MaterialTheme.colorScheme.error
            } else if (on == true) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.size(IconSize.Large),
        )
        Spacer(Modifier.width(16.dp))
        Text(
            label,
            style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium),
            color = if (destructive) MaterialTheme.colorScheme.error else Color.Unspecified,
            modifier = Modifier.weight(1f),
        )
        // The box is drawn in BOTH states. Showing it only when on leaves an
        // unchecked "Pinned" pixel-identical to "Copy text", which is the very
        // complaint this answers.
        if (on != null) {
            Icon(
                if (on) Icons.Outlined.CheckBox else Icons.Outlined.CheckBoxOutlineBlank,
                contentDescription = null,
                tint = if (on) {
                    MaterialTheme.colorScheme.primary
                } else {
                    MaterialTheme.colorScheme.outline
                },
                modifier = Modifier.size(IconSize.Default),
            )
        }
    }
}
