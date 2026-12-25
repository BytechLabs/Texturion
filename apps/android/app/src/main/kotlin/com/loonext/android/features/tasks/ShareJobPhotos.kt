package com.loonext.android.features.tasks

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Share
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

private const val LINK = "link"
private const val STOP = "stop"

/**
 * #294, D222: gives the customer a page with the photos of their work.
 *
 * One press texts it to them. A task without a conversation has nobody to text, so it
 * gets the link alone, through the phone's own share sheet. The rest is behind the dots.
 * While a link is live the task says so, and the dots can turn it off.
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
    val share = { editor.linkPhotos { shareLink(context, it) } }
    val words = when {
        !canText -> t("contactsTasks.jobPhotosShare")
        editor.photosWait == PhotosWait.Sending -> t("contactsTasks.jobPhotosSending")
        name != null -> t("contactsTasks.jobPhotosSendTo", "name" to name)
        else -> t("contactsTasks.jobPhotosSendToCustomer")
    }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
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
            val rest = listOfNotNull(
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
                        onSelect = { action, _ -> if (action == LINK) share() else editor.stopSharingPhotos() },
                    )
                }
            }
        }
        if (live != null) {
            Text(
                t(
                    "contactsTasks.jobPhotosExpiry",
                    "when" to TimestampFormat.calendarDate(live.expires_at, LocalAppLocale.current),
                ),
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

private fun shareLink(context: Context, url: String) {
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url)
    try {
        context.startActivity(Intent.createChooser(send, null))
    } catch (_: ActivityNotFoundException) {
        // A stripped tablet can have no app that takes text.
    }
}
