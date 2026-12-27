package com.loonext.android.features.contacts

import com.loonext.android.ui.common.IconSize
import android.media.AudioAttributes
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadError
import android.media.MediaPlayer
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Call
import com.loonext.android.core.model.CallOutcome
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.features.calls.directionIcon
import com.loonext.android.features.calls.callsToReturn
import com.loonext.android.features.calls.isActionableMiss
import com.loonext.android.features.calls.missedInk
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.Timestamp
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.VoicemailTranscript
import com.loonext.android.ui.common.valueOrNull
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The customer's calls, newest first, behind one line of their page. A voicemail plays
 * where it stands. Nothing at all when there are none.
 */
@Composable
internal fun ContactCallsFold(
    graph: AppGraph,
    mutations: ContactMutations,
    companyId: String,
    contactId: String,
    onOpenConversation: ((conversationId: String) -> Unit)?,
) {
    var refreshKey by remember(contactId) { mutableIntStateOf(0) }
    var loadingMore by remember(contactId) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    // Reading the first page again keeps the older pages somebody has already loaded.
    val cacheKey = CacheKeys.contactCalls(companyId, contactId)
    val state = rememberCacheFirst(graph.storeCache, cacheKey, refreshKey) {
        mergeContactCallsFirstPage(
            graph.storeCache.flowOf<ContactCallsLog>(cacheKey).value,
            mutations.calls(companyId, contactId),
        )
    }
    LaunchedEffect(contactId) {
        graph.realtime.events.collect { if (it.event == "call.updated") refreshKey++ }
    }
    LaunchedEffect(contactId) {
        graph.realtime.reconnected.collect { refreshKey++ }
    }
    ResyncOnResume(contactId) { refreshKey++ }

    fun loadMore(log: ContactCallsLog) {
        loadingMore = true
        scope.launch {
            try {
                val page = mutations.calls(companyId, contactId, cursor = log.nextCursor)
                // The first page may have been read again since the press.
                val base = graph.storeCache.flowOf<ContactCallsLog>(cacheKey).value ?: log
                graph.storeCache.put(cacheKey, appendContactCallsPage(base, page))
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                // What is loaded stays, and so does the button.
            } finally {
                loadingMore = false
            }
        }
    }

    val log = state.valueOrNull()
    if (state is LoadState.Loading || log?.calls?.isEmpty() == true) return
    ContactFold(t("contactsTasks.callsSection")) {
        if (state is LoadState.Failed) {
            LoadError(state.message, onRetry = { refreshKey++ }, Modifier.padding(horizontal = CONTACT_SIDE), variant = LoadErrorVariant.Inline)
        }
        if (log == null) return@ContactFold
        var showsAll by rememberSaveable { mutableStateOf(false) }
        val toReturn = remember(log.calls) { callsToReturn(log.calls) }
        cappedRows(log.calls, showsAll).forEach { call ->
            key(call.id) {
                ContactCallRow(
                    call = call,
                    mutations = mutations,
                    companyId = companyId,
                    onOpen = call.conversation_id?.let { id -> onOpenConversation?.let { go -> { go(id) } } },
                    waits = call.id in toReturn,
                )
            }
        }
        if (!showsAll && log.calls.size > CONTACT_LIST_CAP) {
            ShowAllButton(log.calls.size) { showsAll = true }
        } else if (log.nextCursor != null) {
            SecondaryButton(
                onClick = { loadMore(log) },
                Modifier.padding(horizontal = CONTACT_SIDE),
                enabled = !loadingMore,
                compact = true,
            ) { Text(t(if (loadingMore) "contactsTasks.loading" else "contactsTasks.showMore")) }
        }
    }
}

/** How a call went and when. Pressing it opens the conversation it is in. */
@Composable
private fun ContactCallRow(
    call: Call,
    mutations: ContactMutations,
    companyId: String,
    onOpen: (() -> Unit)?,
    /** False when they have a newer call to return, so only that one is red. */
    waits: Boolean,
) {
    val miss = waits && isActionableMiss(call)
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onOpen == null) Modifier else Modifier.clickable(role = Role.Button, onClick = onOpen))
            .heightIn(min = 48.dp)
            .padding(horizontal = CONTACT_SIDE, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(CONTACT_ICON_COLUMN), contentAlignment = Alignment.Center) {
            Icon(
                directionIcon(call),
                contentDescription = null,
                tint = if (miss) missedInk() else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(IconSize.Large),
            )
        }
        Column {
            Text(
                contactCallOutcomeLabel(call, LocalAppLocale.current),
                style = MaterialTheme.typography.bodyMedium,
                color = if (miss) missedInk() else MaterialTheme.colorScheme.onSurface,
            )
            Timestamp(
                call.started_at,
                style = TimestampFormat.Style.LONG,
                textStyle = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
    if (call.outcome == CallOutcome.VOICEMAIL && (call.voicemail_seconds ?: 0) > 0) {
        ContactVoicemailPlayerRow(
            mutations = mutations,
            companyId = companyId,
            sessionId = call.call_session_id,
            seconds = call.voicemail_seconds ?: 0,
            storedTranscript = call.voicemail_transcript?.takeIf { it.isNotBlank() },
        )
    }
}

/**
 * Inline voicemail playback pill. Grammar and data path REPLICATED from
 * features/calls/CallsScreen.kt VoicemailPlayerRow (a later consolidation
 * pass may extract a shared component): mints the 1h signed URL on demand
 * via GET /v1/calls/:sessionId/voicemail (never cached), streams through
 * android.media.MediaPlayer with seek + live progress.
 */
@Composable
private fun ContactVoicemailPlayerRow(
    mutations: ContactMutations,
    companyId: String,
    sessionId: String,
    seconds: Int,
    /** The words already on the call row, when it has them. */
    storedTranscript: String?,
) {
    var backfilledTranscript by remember(sessionId) { mutableStateOf<String?>(null) }
    var player by remember(sessionId) { mutableStateOf<MediaPlayer?>(null) }
    var preparing by remember(sessionId) { mutableStateOf(false) }
    var playing by remember(sessionId) { mutableStateOf(false) }
    var positionMs by remember(sessionId) { mutableStateOf(0) }
    var durationMs by remember(sessionId) { mutableStateOf(seconds * 1000) }
    var error by remember(sessionId) { mutableStateOf<String?>(null) }
    var scrubbing by remember(sessionId) { mutableStateOf(false) }
    val haptics = rememberHaptics()
    val scope = rememberCoroutineScope()
    // The MediaPlayer callbacks below are not composition.
    val locale = LocalAppLocale.current
    val playbackFailed = AppStrings.translate(locale, "contactsTasks.voicemailPlayFailed")

    DisposableEffect(sessionId) {
        onDispose {
            runCatching { player?.release() }
            player = null
        }
    }
    LaunchedEffect(playing, scrubbing) {
        while (playing && !scrubbing) {
            positionMs = runCatching { player?.currentPosition ?: 0 }.getOrDefault(0)
            delay(200)
        }
    }

    fun beginPlayback() {
        error = null
        preparing = true
        scope.launch {
            val playback = try {
                mutations.voicemail(companyId, sessionId)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
                preparing = false
                return@launch
            }
            // Recordings from before transcription existed, and any whose
            // transcription failed at the time, are written down by the server
            // on this request and get their words on first play.
            if (storedTranscript == null) {
                backfilledTranscript = playback.transcript?.takeIf { it.isNotBlank() }
            }
            runCatching { player?.release() }
            val next = MediaPlayer()
            player = next
            try {
                next.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                next.setDataSource(playback.url)
                next.setOnPreparedListener {
                    durationMs = if (it.duration > 0) it.duration else seconds * 1000
                    it.start()
                    preparing = false
                    playing = true
                }
                next.setOnCompletionListener {
                    playing = false
                    positionMs = durationMs
                }
                next.setOnErrorListener { _, _, _ ->
                    error = playbackFailed
                    playing = false
                    preparing = false
                    true
                }
                next.prepareAsync()
            } catch (_: Exception) {
                error = playbackFailed
                preparing = false
            }
        }
    }

    Column(Modifier.padding(start = CONTACT_SIDE + CONTACT_ICON_COLUMN, end = CONTACT_SIDE, bottom = 12.dp)) {
        Surface(
            shape = CircleShape,
            color = MaterialTheme.colorScheme.surfaceContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                Modifier.padding(start = 6.dp, end = 14.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                val playInteraction = remember(sessionId) { MutableInteractionSource() }
                Surface(
                    onClick = {
                        val current = player
                        when {
                            preparing -> Unit
                            playing -> {
                                haptics.tap()
                                runCatching { current?.pause() }
                                playing = false
                            }

                            current != null -> {
                                haptics.tap()
                                // Replaying a finished clip restarts from the top.
                                if (positionMs >= durationMs) {
                                    runCatching { current.seekTo(0) }
                                    positionMs = 0
                                }
                                runCatching { current.start() }
                                playing = true
                            }

                            else -> {
                                haptics.tap()
                                beginPlayback()
                            }
                        }
                    },
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                    interactionSource = playInteraction,
                    modifier = Modifier
                        .size(28.dp)
                        .pressScale(playInteraction),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        if (preparing) {
                            LoadingIndicator(Modifier.size(14.dp))
                        } else {
                            AnimatedContent(
                                targetState = playing,
                                label = "contactVmPlayPause",
                            ) { isPlaying ->
                                Icon(
                                    if (isPlaying) {
                                        Icons.Outlined.Pause
                                    } else {
                                        Icons.Outlined.PlayArrow
                                    },
                                    contentDescription = if (isPlaying) {
                                        t("contactsTasks.pauseVoicemail")
                                    } else {
                                        t("contactsTasks.playVoicemail")
                                    },
                                    modifier = Modifier.size(IconSize.Small),
                                )
                            }
                        }
                    }
                }
                // The bar waves while audio is audible; paused/idle keeps the
                // scrubber so seek stays one gesture away.
                Box(
                    Modifier
                        .weight(1f)
                        .height(44.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    if (playing && !scrubbing) {
                        LinearWavyProgressIndicator(
                            progress = {
                                (
                                    positionMs.toFloat() /
                                        durationMs.toFloat().coerceAtLeast(1f)
                                    ).coerceIn(0f, 1f)
                            },
                            color = MaterialTheme.colorScheme.primary,
                            trackColor =
                            MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        Slider(
                            value = positionMs.toFloat()
                                .coerceIn(0f, durationMs.toFloat().coerceAtLeast(1f)),
                            onValueChange = {
                                scrubbing = true
                                positionMs = it.toInt()
                            },
                            onValueChangeFinished = {
                                scrubbing = false
                                haptics.tick()
                                runCatching { player?.seekTo(positionMs) }
                            },
                            valueRange = 0f..durationMs.toFloat().coerceAtLeast(1f),
                            enabled = player != null,
                            colors = SliderDefaults.colors(
                                thumbColor = MaterialTheme.colorScheme.primary,
                                activeTrackColor = MaterialTheme.colorScheme.primary,
                                inactiveTrackColor =
                                MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                                disabledThumbColor = MaterialTheme.colorScheme.outline,
                                disabledActiveTrackColor = MaterialTheme.colorScheme.outline,
                                disabledInactiveTrackColor =
                                MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
                Text(
                    "${contactCallTimer(positionMs.toLong())} / " +
                        contactVoicemailLength(seconds),
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        error?.let {
            Text(
                it,
                fontSize = 11.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
        // What it says, for the times playing it is not an option: on a roof,
        // in a truck, next to a running compressor. The player stays above it:
        // the recording is the record, this is the shortcut.
        (storedTranscript ?: backfilledTranscript)?.let {
            VoicemailTranscript(it, modifier = Modifier.padding(top = 4.dp))
        }
    }
}
