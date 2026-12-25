package com.loonext.android.features.tasks

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberHaptics

/**
 * #294, D222: gives the customer a page with the photos of their work.
 *
 * One press texts it to them. A task without a conversation has nobody to text, so it
 * gets the link alone, through the phone's own share sheet. While a link is live, every
 * visit to the task says so and can turn it off.
 */
@Composable
internal fun ShareJobPhotos(task: TaskDetail, editor: TaskEditor, modifier: Modifier = Modifier) {
    // The customer's page shows what the crew took, so their own photos alone are nothing to send.
    if (task.attachments.none { it.kind == "image" && it.source == "note" }) return

    val haptics = rememberHaptics()
    val context = LocalContext.current
    val idle = editor.photosWait == null
    val name = task.contact?.name?.takeIf(String::isNotBlank)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (task.conversation_id != null) {
                SecondaryButton(
                    onClick = {
                        haptics.tap()
                        editor.sendPhotos()
                    },
                    enabled = idle,
                ) {
                    Icon(
                        Icons.AutoMirrored.Outlined.Send,
                        contentDescription = null,
                        modifier = Modifier.size(IconSize.Default),
                    )
                    Text(
                        when {
                            editor.photosWait == PhotosWait.Sending -> t("contactsTasks.jobPhotosSending")
                            name != null -> t("contactsTasks.jobPhotosSendTo", "name" to name)
                            else -> t("contactsTasks.jobPhotosSendToCustomer")
                        },
                        modifier = Modifier.padding(start = 6.dp),
                    )
                }
            }
            SecondaryButton(
                onClick = {
                    haptics.tap()
                    editor.linkPhotos { shareLink(context, it) }
                },
                enabled = idle,
            ) {
                Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(IconSize.Default))
                Text(t("contactsTasks.jobPhotosShare"), modifier = Modifier.padding(start = 6.dp))
            }
        }
        task.photo_share?.let { live ->
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    t(
                        "contactsTasks.jobPhotosExpiry",
                        "when" to TimestampFormat.calendarDate(live.expires_at, LocalAppLocale.current),
                    ),
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                SecondaryButton(onClick = editor::stopSharingPhotos, enabled = idle, compact = true) {
                    Text(t("contactsTasks.jobPhotosTurnOff"))
                }
            }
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
