package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.ActionGroup
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.RecordAction
import com.loonext.android.ui.common.RecordMenu
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.shareText

private const val SEND = "send"
private const val LINK = "link"
private const val STOP = "stop"

/**
 * #294, D222: gives the customer a page with the photos of their work.
 *
 * One press texts it to them. A task without a conversation has nobody to text, so it
 * gets the link alone, through the phone's own share sheet. Once they were texted,
 * the button's place says so, and sending again is behind the dots with the rest. A text
 * that didn't arrive leaves the button, and says that.
 */
@Composable
internal fun ShareJobPhotos(task: TaskDetail, editor: TaskEditor, modifier: Modifier = Modifier) {
    // The customer's page shows what the crew took, so their own photos alone are nothing to send.
    if (task.attachments.none { it.kind == "image" && it.source == "note" }) return

    val haptics = rememberHaptics()
    val context = LocalContext.current
    val idle = editor.photosWait == null
    val name = task.contact?.name?.takeIf(String::isNotBlank)
    val canText = task.conversation_id != null
    val live = task.photo_share
    val sent = live?.text == "sent"
    val share = { editor.linkPhotos { context.shareText(it) } }
    val words = when {
        !canText -> t("contactsTasks.jobPhotosShare")
        editor.photosWait == PhotosWait.Sending -> t("contactsTasks.jobPhotosSending")
        name != null -> t("contactsTasks.jobPhotosSendTo", "name" to name)
        else -> t("contactsTasks.jobPhotosSendToCustomer")
    }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (live?.text == "failed") NotDelivered()
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (live != null && sent) {
                Icon(
                    Icons.Outlined.CheckCircle,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(IconSize.Default),
                )
                Text(
                    t(
                        "contactsTasks.jobPhotosExpiry",
                        "when" to TimestampFormat.calendarDate(live.expires_at, LocalAppLocale.current),
                    ),
                    fontSize = 14.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f, fill = false).padding(start = 8.dp),
                )
            } else {
                SecondaryButton(
                    onClick = {
                        haptics.tap()
                        if (canText) editor.sendPhotos() else share()
                    },
                    enabled = idle,
                    modifier = Modifier.weight(1f, fill = false),
                ) {
                    Icon(
                        if (canText) Icons.AutoMirrored.Outlined.Send else Icons.Outlined.Share,
                        contentDescription = null,
                        modifier = Modifier.size(IconSize.Default),
                    )
                    Text(words, modifier = Modifier.padding(start = 6.dp))
                }
            }
            // Without a customer to text, the button already is the link.
            val rest = listOfNotNull(
                RecordAction(SEND, "contactsTasks.jobPhotosSendToCustomer", ActionGroup.STATE).takeIf { canText && sent },
                RecordAction(LINK, "contactsTasks.jobPhotosShare", ActionGroup.STATE).takeIf { canText },
                RecordAction(STOP, "contactsTasks.jobPhotosTurnOff", ActionGroup.STATE).takeIf { live != null },
            )
            if (rest.isNotEmpty()) {
                Box {
                    var open by remember { mutableStateOf(false) }
                    IconButton(onClick = { open = true }, enabled = idle) {
                        Icon(
                            Icons.Outlined.MoreHoriz,
                            contentDescription = t("contactsTasks.jobPhotosMore"),
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                    RecordMenu(
                        expanded = open,
                        onDismiss = { open = false },
                        actions = rest,
                        onSelect = { action, _ ->
                            when (action) {
                                SEND -> editor.sendPhotos()
                                LINK -> share()
                                else -> editor.stopSharingPhotos()
                            }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun NotDelivered() {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        val amber = warningInk()
        Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = amber, modifier = Modifier.size(IconSize.Default))
        Text(t("contactsTasks.jobPhotosNotDelivered"), fontSize = 14.sp, color = amber)
    }
}
