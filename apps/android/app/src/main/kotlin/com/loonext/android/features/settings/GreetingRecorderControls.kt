package com.loonext.android.features.settings

import android.Manifest
import android.content.pm.PackageManager
import android.media.MediaPlayer
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Five seconds apart for three minutes: a 45-second ring, a two-minute recording, and storing it. */
private const val CAPTURE_POLL_MS = 5_000L
private const val CAPTURE_POLLS = 36

/** What a new recording is put to work for. [wire] is what the API reads. */
enum class GreetingUse(
    val wire: String,
    val recordKey: String,
    val nameKey: String,
    val savedKey: String,
) {
    VOICEMAIL(
        "voicemail",
        "settingsMore.record",
        "settingsMore.greetingDefaultName",
        "settingsMore.greetingSaved",
    ),
    AFTER_HOURS(
        "after_hours",
        "settingsMore.recordAfterHours",
        "settingsMore.greetingDefaultNameAfterHours",
        "settingsMore.greetingSavedAfterHours",
    ),
}

private data class PhoneCall(val name: String, val to: String = "", val isCalling: Boolean = false)

/** [base], numbered once a recording has it: the server refuses a repeated name. */
internal fun freeGreetingName(base: String, recordings: List<VoicemailGreeting>): String {
    val taken = recordings.map { it.name }.toSet()
    return generateSequence(1) { it + 1 }
        .map { count -> if (count == 1) base else "$base $count" }
        .first { it !in taken }
}

/** Whether a recording called [name] turned up and was read while its call could still be going. */
internal suspend fun awaitRecording(
    name: String,
    load: suspend () -> List<VoicemailGreeting>,
    onRecorded: suspend () -> Unit,
): Boolean {
    repeat(CAPTURE_POLLS) {
        delay(CAPTURE_POLL_MS)
        try {
            if (load().any { it.name == name }) {
                onRecorded()
                return true
            }
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            // Offline for a moment: the next look tries again.
        }
    }
    return false
}

/** The server keeps this many for a workspace and refuses the next. */
private const val MAX_GREETINGS = 25

/**
 * #309: record a greeting on this phone, or over a call once recording has started or the
 * microphone is blocked. Saving one puts it to work for [use]
 * straight away, and only a take that can be played back can be saved.
 *
 * The web twin is `apps/web/src/components/settings/greeting-recorder.tsx`.
 */
@Composable
internal fun GreetingRecorderControls(
    scope: SettingsScope,
    use: GreetingUse,
    recordings: List<VoicemailGreeting>,
    /** Reads the recordings and the workspace again. */
    onRecorded: suspend () -> Unit,
) {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    // Read here for the messages that callbacks and coroutines write.
    val locale = LocalAppLocale.current
    val recorder = remember { GreetingRecorder(context) }

    var take by remember { mutableStateOf<GreetingTake?>(null) }
    var typedName by remember { mutableStateOf<String?>(null) }
    var recording by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var micFailed by remember { mutableStateOf(false) }
    var phoneCall by remember { mutableStateOf<PhoneCall?>(null) }
    var isDeletingOne by remember { mutableStateOf(false) }
    var callError by remember { mutableStateOf<String?>(null) }
    // The recording a call will add. Closing the window does not end the call.
    var awaitedName by remember { mutableStateOf<String?>(null) }
    val player = remember { mutableStateOf<MediaPlayer?>(null) }

    val suggestedName = freeGreetingName(t(use.nameKey), recordings)
    val name = typedName ?: suggestedName
    // One recording needs no name; a second one has to be told apart from it.
    val hasEarlier = recordings.isNotEmpty()
    val isFull = recordings.size >= MAX_GREETINGS

    fun message(key: String) = AppStrings.translate(locale, key)

    fun stopPlaying() {
        player.value?.release()
        player.value = null
    }

    fun discard() {
        stopPlaying()
        recorder.discard()
        take = null
        typedName = null
    }

    // Leaving the screen must not leave the microphone open.
    DisposableEffect(Unit) {
        onDispose {
            recorder.discard()
            stopPlaying()
        }
    }

    fun play(current: GreetingTake) {
        stopPlaying()
        player.value = try {
            MediaPlayer().apply {
                setDataSource(current.file.absolutePath)
                setOnCompletionListener { stopPlaying() }
                prepare()
                start()
            }
        } catch (_: Exception) {
            error = message("settingsMore.takeWontPlay")
            null
        }
    }

    fun begin() {
        recording = recorder.start()
        micFailed = !recording
        error = if (recording) null else message("settingsMore.micUnavailable")
    }

    val askForMicrophone = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            begin()
        } else {
            micFailed = true
            error = message("settingsMore.micRefused")
        }
    }

    fun record() {
        val granted = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        if (granted) begin() else askForMicrophone.launch(Manifest.permission.RECORD_AUDIO)
    }

    fun stop() {
        recording = false
        take = recorder.finish()
        if (take == null) error = message("settingsMore.nothingRecorded")
    }

    fun recordByPhone() {
        recorder.discard()
        recording = false
        micFailed = false
        error = null
        callError = null
        phoneCall = PhoneCall(suggestedName)
    }

    fun save(current: GreetingTake) {
        coroutines.launch {
            pending = true
            error = null
            try {
                scope.repo.recordGreeting(
                    scope.companyId,
                    name.trim(),
                    current.durationMs,
                    current.bytes,
                    use,
                    locale,
                )
                discard()
                onRecorded()
                scope.showMessage(message(use.savedKey))
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                pending = false
            }
        }
    }

    fun callMe(call: PhoneCall) {
        val wantedName = call.name.trim()
        coroutines.launch {
            pending = true
            callError = null
            try {
                scope.repo.greetingCaptureCall(scope.companyId, wantedName, call.to.trim(), use)
                phoneCall = call.copy(isCalling = true)
                awaitedName = wantedName
            } catch (cause: Exception) {
                callError = cause.userMessage(locale)
            } finally {
                pending = false
            }
        }
    }

    LaunchedEffect(awaitedName) {
        val wantedName = awaitedName ?: return@LaunchedEffect
        val arrived = awaitRecording(
            wantedName,
            load = { scope.repo.voicemailGreetings(scope.companyId) },
            onRecorded = onRecorded,
        )
        if (arrived) {
            phoneCall = null
            scope.showMessage(message(use.savedKey))
        }
        awaitedName = null
    }

    Column(
        Modifier.padding(top = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        val current = take
        when {
            recording -> FlowRow(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Button(onClick = ::stop) { Text(t("settingsMore.stop")) }
                Text(
                    t("settingsMore.recordingNow"),
                    style = MaterialTheme.typography.bodyMedium,
                )
            }

            current != null -> {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        t(
                            "settingsMore.recordedLength",
                            "length" to formatGreetingDuration(current.durationMs),
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    SecondaryButton(enabled = !pending, onClick = { play(current) }, compact = true) {
                        Text(t("settingsMore.hearItBack"))
                    }
                }
                if (hasEarlier) {
                    GreetingNameField(name, enabled = !pending) { typedName = it }
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        enabled = !pending && name.isNotBlank(),
                        onClick = { save(current) },
                    ) {
                        Text(t(if (pending) "common.saving" else "settingsMore.saveGreeting"))
                    }
                    SecondaryButton(enabled = !pending, onClick = ::discard) {
                        Text(t("settingsMore.recordAgain"))
                    }
                }
            }

            isFull -> {
                Text(
                    t("settingsMore.greetingsFull", "count" to recordings.size.toString()),
                    style = MaterialTheme.typography.bodyMedium,
                )
                SecondaryButton(onClick = { isDeletingOne = true }) {
                    Text(t("settingsMore.greetingDeleteOne"))
                }
            }

            else -> SecondaryButton(onClick = ::record) {
                Text(t(if (hasEarlier) "settingsMore.recordAnother" else use.recordKey))
            }
        }
        InlineError(error)
        if ((recording || micFailed) && !isFull) {
            LinkButton(onClick = ::recordByPhone) { Text(t("settingsMore.recordOnPhone")) }
        }
    }

    if (isDeletingOne) {
        DeleteGreeting(scope, recordings, onDeleted = onRecorded, onDismiss = { isDeletingOne = false })
    }

    phoneCall?.let { call ->
        if (call.isCalling) {
            AlertDialog(
                onDismissRequest = { phoneCall = null },
                title = { Text(t("settingsMore.callingNow", "number" to call.to)) },
                text = { Text(t("settingsMore.captureSteps")) },
                confirmButton = {
                    SecondaryButton(onClick = { phoneCall = null }) { Text(t("common.close")) }
                },
            )
        } else {
            AlertDialog(
                onDismissRequest = { phoneCall = null },
                title = { Text(t("settingsMore.recordOnPhone")) },
                text = {
                    Column {
                        Text(t("settingsMore.recordOnPhoneBody"))
                        OutlinedTextField(
                            value = call.to,
                            onValueChange = { phoneCall = call.copy(to = it) },
                            label = { Text(t("settingsMore.yourNumber")) },
                            placeholder = { Text(t("settingsMore.captureNumberSample")) },
                            singleLine = true,
                            enabled = !pending,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                            modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                        )
                        if (hasEarlier) {
                            GreetingNameField(
                                call.name,
                                enabled = !pending,
                                modifier = Modifier.padding(top = 8.dp),
                            ) { phoneCall = call.copy(name = it) }
                        }
                        InlineError(callError)
                    }
                },
                confirmButton = {
                    Button(
                        enabled = !pending && call.to.isNotBlank() && call.name.isNotBlank(),
                        onClick = { callMe(call) },
                    ) {
                        Text(t(if (pending) "settingsMore.calling" else "settingsMore.callMe"))
                    }
                },
                dismissButton = {
                    SecondaryButton(onClick = { phoneCall = null }) { Text(t("common.cancel")) }
                },
            )
        }
    }
}

/** The greetings, any of which can go without being put to use first, and then the question about the picked one. */
@Composable
private fun DeleteGreeting(
    scope: SettingsScope,
    recordings: List<VoicemailGreeting>,
    onDeleted: suspend () -> Unit,
    onDismiss: () -> Unit,
) {
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val deleted = t("settingsMore.deletedToast")
    var deleting by remember { mutableStateOf<VoicemailGreeting?>(null) }
    var pending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun delete(recording: VoicemailGreeting) {
        coroutines.launch {
            pending = true
            error = null
            try {
                scope.repo.deleteGreeting(scope.companyId, recording.id)
                onDeleted()
                scope.showMessage(deleted)
                onDismiss()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                pending = false
            }
        }
    }

    // One at a time. Keeping the picked one goes back to the list.
    val picked = deleting
    if (picked != null) {
        ConfirmDialog(
            title = t("settingsMore.deleteGreetingTitle", "name" to picked.name),
            body = if (picked.in_use == false) null else t("settingsMore.deleteGreetingBody"),
            confirmLabel = t("common.delete"),
            destructive = true,
            pending = pending,
            error = error,
            onConfirm = { delete(picked) },
            onDismiss = {
                deleting = null
                error = null
            },
            dismissLabel = t("settingsMore.keepIt"),
        )
    } else {
        SettingSheet(t("settingsMore.greetingDeleteOne"), onDismiss = onDismiss) {
            // The ones that can go without a caller noticing come first.
            recordings.sortedBy { it.in_use == true }.forEachIndexed { index, recording ->
                if (index > 0) RowDivider()
                ItemRow(
                    recording.name,
                    state = if (recording.in_use == true) {
                        { StatusPill(t("settingsMore.greetingInUse"), PillTone.Neutral) }
                    } else {
                        null
                    },
                    value = formatGreetingDuration(recording.duration_ms),
                    onOpen = { deleting = recording },
                )
            }
        }
    }
}

@Composable
private fun GreetingNameField(
    name: String,
    enabled: Boolean,
    modifier: Modifier = Modifier,
    onChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = name,
        onValueChange = onChange,
        label = { Text(t("settingsMore.nameIt")) },
        singleLine = true,
        enabled = enabled,
        modifier = modifier.fillMaxWidth(),
    )
}
