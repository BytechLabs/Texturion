package com.loonext.android.features.compose

import android.content.Context
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.annotation.OptIn
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.IconSize
import java.io.File
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The longest video the camera records for a note. A longer one can come from the photo library. */
internal const val MAX_RECORDED_VIDEO_SECONDS = 60

private const val MAX_VIDEO_BITS_PER_SECOND = 4_000_000L
private const val MIN_VIDEO_BITS_PER_SECOND = 800_000L
private const val SOUND_BITS_PER_SECOND = 160_000L

/** How a video becomes small enough for a note: the length of its short side, and its bits per second. */
internal data class VideoSize(val shortSide: Int, val bitsPerSecond: Int)

/** Null when it is too long to fit and still show anything. Phones overshoot, so a tenth stays free. */
internal fun noteVideoSize(durationMs: Long, width: Int, height: Int): VideoSize? {
    if (durationMs <= 0) return null
    val fits = MAX_NOTE_FILE_BYTES * 8 * 9 / 10 * 1000 / durationMs - SOUND_BITS_PER_SECOND
    if (fits < MIN_VIDEO_BITS_PER_SECOND) return null
    val bits = fits.coerceAtMost(MAX_VIDEO_BITS_PER_SECOND)
    val side = if (bits >= 2_000_000L) 720 else 480
    val own = minOf(width, height)
    return VideoSize(if (own in 1 until side) own else side, bits.toInt())
}

internal sealed interface NoteVideoResult {
    /** [uri] is the file to attach: a smaller copy, or the video itself when it is small already. */
    class Ready(val uri: Uri) : NoteVideoResult
    class Rejected(val reason: String) : NoteVideoResult
}

internal fun isVideo(context: Context, uri: Uri): Boolean =
    context.contentResolver.getType(uri)?.startsWith("video/") == true

/**
 * Makes a video small enough to send, and one that plays on every phone and computer. A phone's
 * own fills the 25 MB of a note in about twelve seconds.
 */
internal suspend fun prepareNoteVideo(context: Context, uri: Uri, locale: String): NoteVideoResult {
    val video = withContext(Dispatchers.IO) { readVideo(context, uri) }
        ?: return NoteVideoResult.Rejected(AppStrings.translate(locale, "thread.videoReadFailed"))
    if (video.plays && video.bytes in 1..MAX_NOTE_FILE_BYTES) return NoteVideoResult.Ready(uri)
    val size = noteVideoSize(video.durationMs, video.width, video.height)
        ?: return NoteVideoResult.Rejected(AppStrings.translate(locale, "thread.videoTooLong"))
    val small = withContext(Dispatchers.IO) { newCapture(context, "video.mp4") }
    if (small != null) {
        var kept = false
        try {
            if (shrink(context, uri, small, size)) {
                kept = small.length() in 1..MAX_NOTE_FILE_BYTES
                return if (kept) {
                    NoteVideoResult.Ready(captureUri(context, small))
                } else {
                    NoteVideoResult.Rejected(AppStrings.translate(locale, "thread.videoTooLong"))
                }
            }
        } finally {
            // Also when the screen closed halfway.
            if (!kept) small.parentFile?.deleteRecursively()
        }
    }
    // This phone can't make it smaller, and it may fit as it is.
    return if (video.bytes in 1..MAX_NOTE_FILE_BYTES) {
        NoteVideoResult.Ready(uri)
    } else {
        NoteVideoResult.Rejected(AppStrings.translate(locale, "thread.videoReadFailed"))
    }
}

/**
 * What was picked for a note, with every video made small enough. [onPreparing] says when that
 * starts and when it is done, because it can take a while.
 */
internal suspend fun prepareNoteFiles(
    context: Context,
    uris: List<Uri>,
    locale: String,
    onPreparing: (Boolean) -> Unit,
    prepare: suspend (Context, Uri, String) -> NoteVideoResult = ::prepareNoteVideo,
): Pair<List<Uri>, List<String>> {
    if (uris.none { isVideo(context, it) }) return uris to emptyList()
    onPreparing(true)
    try {
        val ready = mutableListOf<Uri>()
        val problems = mutableListOf<String>()
        for (uri in uris) {
            if (!isVideo(context, uri)) {
                ready += uri
                continue
            }
            val result = prepare(context, uri, locale)
            when (result) {
                is NoteVideoResult.Ready -> ready += result.uri
                is NoteVideoResult.Rejected -> problems += result.reason
            }
            if ((result as? NoteVideoResult.Ready)?.uri != uri) discardCapture(context, uri)
        }
        return ready to problems.distinct()
    } finally {
        onPreparing(false)
    }
}

private class VideoFacts(
    val durationMs: Long,
    val width: Int,
    val height: Int,
    val bytes: Long,
    /** H.264 in an MP4, which every phone and browser plays. */
    val plays: Boolean,
)

private fun readVideo(context: Context, uri: Uri): VideoFacts? = runCatching {
    val retriever = MediaMetadataRetriever()
    val extractor = MediaExtractor()
    try {
        retriever.setDataSource(context, uri)
        extractor.setDataSource(context, uri, null)
        fun number(key: Int) = retriever.extractMetadata(key)?.toLongOrNull() ?: 0
        val codec = (0 until extractor.trackCount)
            .mapNotNull { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME) }
            .firstOrNull { it.startsWith("video/") }
        VideoFacts(
            durationMs = number(MediaMetadataRetriever.METADATA_KEY_DURATION),
            width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).toInt(),
            height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT).toInt(),
            bytes = context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: 0,
            plays = codec == MediaFormat.MIMETYPE_VIDEO_AVC && context.contentResolver.getType(uri) == "video/mp4",
        )
    } finally {
        extractor.release()
        retriever.release()
    }
}.getOrNull()

@OptIn(UnstableApi::class)
private suspend fun shrink(context: Context, from: Uri, to: File, size: VideoSize): Boolean =
    withContext(Dispatchers.Main) {
        suspendCancellableCoroutine { answer ->
            val done = object : Transformer.Listener {
                override fun onCompleted(composition: Composition, result: ExportResult) {
                    if (answer.isActive) answer.resume(true)
                }

                override fun onError(composition: Composition, result: ExportResult, cause: ExportException) {
                    if (answer.isActive) answer.resume(false)
                }
            }
            val encoder = DefaultEncoderFactory.Builder(context)
                .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(size.bitsPerSecond).build())
                .build()
            val transformer = Transformer.Builder(context)
                .setVideoMimeType(MimeTypes.VIDEO_H264)
                .setAudioMimeType(MimeTypes.AUDIO_AAC)
                .setEncoderFactory(encoder)
                .setUsePlatformDiagnostics(false)
                .addListener(done)
                .build()
            val item = EditedMediaItem.Builder(MediaItem.fromUri(from))
                .setEffects(Effects(emptyList(), listOf(Presentation.createForShortSide(size.shortSide))))
                .build()
            val composition = Composition.Builder(EditedMediaItemSequence.Builder(item).build())
                .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
                .build()
            answer.invokeOnCancellation { transformer.cancel() }
            transformer.start(composition, to.path)
        }
    }

/** Stands where the video will be while the phone makes it smaller. */
@Composable
internal fun PreparingVideoLine(onStop: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.heightIn(min = 48.dp).semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CircularProgressIndicator(Modifier.size(IconSize.Small), strokeWidth = 2.dp)
        Text(t("thread.videoPreparing"), style = MaterialTheme.typography.bodySmall)
        IconButton(onClick = onStop) {
            Icon(
                Icons.Filled.Close,
                contentDescription = t("thread.removeNamed", "name" to t("thread.mmsKindVideo")),
                modifier = Modifier.size(IconSize.Default),
            )
        }
    }
}
