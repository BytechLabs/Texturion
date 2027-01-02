package com.loonext.android.features.thread

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AttachmentSummary
import com.loonext.android.features.attachments.AttachmentPreview
import com.loonext.android.features.compose.MmsKind
import com.loonext.android.features.compose.mmsKindOf
import com.loonext.android.ui.common.IconSize
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** One picture of a video with the play sign on it. Without the picture the sign still says what it is. */
@Composable
internal fun VideoStill(model: Any?, modifier: Modifier = Modifier, corner: Dp = 8.dp, sign: Dp = 20.dp) {
    Box(
        modifier
            .clip(RoundedCornerShape(corner))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh),
        contentAlignment = Alignment.Center,
    ) {
        if (model != null) {
            AsyncImage(model, contentDescription = null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
        PlaySign(sign)
    }
}

/** What tells a video's still from a photo. */
@Composable
internal fun PlaySign(size: Dp, modifier: Modifier = Modifier) {
    Icon(
        Icons.Outlined.PlayArrow,
        contentDescription = null,
        tint = MaterialTheme.colorScheme.onSurface,
        modifier = modifier
            .size(size)
            .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.9f), CircleShape)
            .padding(size / 6),
    )
}

/** Shown as a picture. A video without a still goes by its name, like any file. */
internal fun isVideoWithStill(contentType: String?, hasPreview: Boolean): Boolean =
    hasPreview && mmsKindOf(contentType) == MmsKind.Video

/** The link to a video's still, or null. Losing it takes nothing away: the video plays all the same. */
@Composable
private fun rememberStillUrl(attachment: AttachmentSummary, mint: suspend () -> String): String? {
    val holds = LocalFileHolds.current
    val isHeld = holds.isHeld(attachment)
    val url by produceState<String?>(null, attachment.id, isHeld) {
        value = if (isHeld) null else try {
            mint()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (cause: Exception) {
            if (cause.isFileOnHold) holds.set(attachment, true)
            null
        }
    }
    return url
}

/** One picture of a video that is still on this phone. */
@Composable
internal fun rememberLocalStill(uri: Uri): Bitmap? {
    val context = LocalContext.current
    val still by produceState<Bitmap?>(null, uri) {
        value = withContext(Dispatchers.IO) { readStill(context, uri) }
    }
    return still
}

private fun readStill(context: Context, uri: Uri): Bitmap? = runCatching {
    val retriever = MediaMetadataRetriever()
    try {
        retriever.setDataSource(context, uri)
        retriever.getScaledFrameAtTime(
            AttachmentPreview.STILL_AT_MICROSECONDS,
            MediaMetadataRetriever.OPTION_CLOSEST,
            STAGED_STILL_EDGE,
            STAGED_STILL_EDGE,
        )
    } finally {
        retriever.release()
    }
}.getOrNull()

private const val STAGED_STILL_EDGE = 320

/** A note's video in the conversation, as large as a photo. A press plays it. */
@Composable
internal fun SignedVideoStill(
    attachment: AttachmentSummary,
    mintUrl: suspend (String) -> String,
    mintOriginal: suspend () -> String,
    modifier: Modifier = Modifier,
    onDelete: (() -> Unit)? = null,
    onLongPress: (() -> Unit)? = null,
) {
    var open by remember(attachment.id) { mutableStateOf(false) }
    val holds = LocalFileHolds.current
    val still = rememberStillUrl(attachment) { mintUrl(attachment.id) }
    val name = t("thread.mmsKindVideo")
    if (holds.isHeld(attachment)) {
        HeldPhoto(attachment, name, modifier.size(width = 220.dp, height = 140.dp), onLongPress)
        return
    }
    VideoStill(
        still,
        modifier
            .size(width = 240.dp, height = 180.dp)
            .clip(RoundedCornerShape(14.dp))
            .combinedClickable(
                role = Role.Button,
                onClickLabel = t("thread.playVideo"),
                onClick = { open = true },
                onLongClick = onLongPress,
            )
            .semantics { contentDescription = name },
        corner = 14.dp,
        sign = 48.dp,
    )
    if (open) {
        AttachmentViewer(
            label = name,
            contentType = attachment.content_type,
            fileName = attachmentFileName(attachment),
            preview = still,
            mintOriginal = {
                // One reported since the list was read closes its player and shows its sign.
                try {
                    mintOriginal()
                } catch (cause: Exception) {
                    if (cause.isFileOnHold) {
                        holds.set(attachment, true)
                        open = false
                    }
                    throw cause
                }
            },
            onDelete = onDelete,
            onClose = { open = false },
        )
    }
}
