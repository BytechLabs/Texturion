package com.loonext.android.features.calls

import com.loonext.android.ui.common.ButtonRow
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.IconSize
import android.Manifest
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadError
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Message
import androidx.compose.material.icons.outlined.Bluetooth
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.CallEnd
import androidx.compose.material.icons.outlined.Dialpad
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.MicOff
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material.icons.outlined.PhoneForwarded
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.VolumeUp
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.core.model.Member
import com.loonext.android.telephony.AudioRoute
import com.loonext.android.telephony.CallDirection
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.telephony.CallPhase
import com.loonext.android.telephony.CallSnapshot
import com.loonext.android.telephony.CallWakePolicy
import com.loonext.android.telephony.Consultation
import com.loonext.android.telephony.SoftphoneManager
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.PreviewHarness
import com.loonext.android.ui.common.ResponsivePreviews
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.isCompactHeight
import com.loonext.android.ui.common.pressScale
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.theme.BrandColor
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import com.loonext.android.ui.common.asButton
import com.loonext.android.ui.common.announcesChanges
import androidx.compose.ui.semantics.clearAndSetSemantics

/**
 * The live-call surface (specs 26/32): identity halo + Bricolage name + big
 * timer, the paper-circle control grid (mute/keypad/hold · transfer/note/
 * speaker), what the customer has booked, blind transfer with honest busy flags, and
 * call-waiting (answer the 2nd holds the 1st; the core auto-declines a 3rd).
 * Rendered by [CallsOverlay] in a full-screen dialog above the shell.
 */
@Composable
fun InCallScreen(
    manager: SoftphoneManager,
    repo: CallsRepository,
    companyId: String,
    openConversation: (String) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    /** What the customer on the line has open (D366), once it is known whose call it is. */
    work: @Composable (call: CallSnapshot, conversationId: String) -> Unit = { _, _ -> },
) {
    val snapshot by manager.state.collectAsStateWithLifecycle()
    val live = snapshot.liveCalls
    // The screen closes itself a beat after the last call ends, so nothing on it is left to be
    // focused and read: the end of the call is said as an announcement.
    val announceView = LocalView.current
    val endedCopy = t("contactsTasks.phaseEnded")
    var hadLiveCall by remember { mutableStateOf(false) }
    LaunchedEffect(live.isEmpty()) {
        if (live.isEmpty()) {
            if (announcesCallEnd(hadLiveCall, live.size)) {
                @Suppress("DEPRECATION")
                announceView.announceForAccessibility(endedCopy)
            }
            // A brief beat so "Call ended" registers, then close.
            delay(400)
            onClose()
        } else {
            hadLiveCall = true
        }
    }
    val featured = snapshot.activeCall
        ?: live.firstOrNull { it.phase != CallPhase.RINGING }
        ?: live.firstOrNull()
        ?: snapshot.calls.lastOrNull()

    val haptics = rememberHaptics()
    var dtmfOpen by remember { mutableStateOf(false) }
    var transferSessionId by remember { mutableStateOf<String?>(null) }

    // #202: route toggles render from the OS truth, not local booleans. The
    // registry publishes the confirmed endpoint + which endpoint kinds exist;
    // a tap holds an OPTIMISTIC choice only until the OS confirms or reverts.
    val routeFacts by manager.audioRouteFacts.collectAsStateWithLifecycle()
    var pendingRoute by remember { mutableStateOf<AudioRoute?>(null) }
    LaunchedEffect(routeFacts.current) {
        // The OS spoke (confirm OR revert, including headset-initiated
        // switches) - the confirmed route is the truth from here.
        pendingRoute = null
    }
    LaunchedEffect(pendingRoute) {
        if (pendingRoute != null) {
            // The OS never confirmed the request - drop the optimism and fall
            // back to the actual route rather than keep a lying lit button.
            delay(4_000)
            pendingRoute = null
        }
    }

    // The notes deep-link: resolve live facts once the session id is known.
    // #202: brief retries (the ledger row can land a beat after answer) plus
    // an honest give-up flag - the Note button shows a pending caption while
    // this runs instead of an instantly-grey button that reads as broken.
    var conversationId by remember { mutableStateOf<String?>(null) }
    var noteLinkGaveUp by remember { mutableStateOf(false) }
    LaunchedEffect(featured?.id, featured?.sessionId) {
        conversationId = null
        noteLinkGaveUp = false
        if (featured == null) return@LaunchedEffect
        val session = featured.sessionId
        if (session == null) {
            // An inbound answer's customer session resolves post-answer
            // (by-leg, with the core's own retries) - give it its window
            // before declaring the note link dead; this effect re-runs the
            // moment the session lands.
            delay(12_000)
            noteLinkGaveUp = true
            return@LaunchedEffect
        }
        repeat(4) { attempt ->
            val resolved = runCatching { manager.liveFacts(session).conversation_id }.getOrNull()
            if (resolved != null) {
                conversationId = resolved
                return@LaunchedEffect
            }
            if (attempt < 3) delay(1_200)
        }
        noteLinkGaveUp = true
    }

    // #211 outbound parity: an OUTBOUND session id is stamped at PLACEMENT (from
    // the authorize response), so its mere presence no longer proves the server
    // owns the session. The call may still be dialing, or have fallen to a
    // legacy/kill-switch path the CallSessionDO never minted. Light Transfer only
    // on a serverAddressable signal: a successful /state read reporting the
    // outbound session `answered`. Inbound sessions only ever land AFTER a by-leg
    // resolve (already serverAddressable), so they gate on presence, unchanged.
    var outboundAddressable by remember(featured?.id) { mutableStateOf(false) }
    LaunchedEffect(featured?.id, featured?.sessionId, featured?.direction, featured?.phase) {
        outboundAddressable = false
        if (featured == null ||
            featured.direction != CallDirection.OUTBOUND ||
            featured.phase != CallPhase.ACTIVE
        ) {
            return@LaunchedEffect
        }
        val session = featured.sessionId ?: return@LaunchedEffect
        // The T-O2 answered_at mirror can land a beat after the SDK reports
        // ACTIVE, so brief retries mirror the note-link resolve idiom above.
        repeat(4) { attempt ->
            val state = runCatching { manager.sessionState(session).state }.getOrNull()
            if (state == CallWakePolicy.STATE_ANSWERED) {
                outboundAddressable = true
                return@LaunchedEffect
            }
            if (attempt < 3) delay(1_200)
        }
    }
    val consultation = snapshot.consultation
    val transferAddressable = consultation == null && CallWakePolicy.transferAddressable(featured, outboundAddressable)

    // Other calls: held lines to swap back to, or a ringing 2nd call.
    val others = live.filter { it.id != featured?.id && it.id != consultation?.originalCallId }
    val buttons = @Composable {
        if (featured != null && featured.phase != CallPhase.RINGING) {
            Row(Modifier.fillMaxWidth()) {
                ControlCircle(
                    icon = if (featured.muted) Icons.Outlined.MicOff else Icons.Outlined.Mic,
                    label = if (featured.muted) {
                        t("contactsTasks.unmute")
                    } else {
                        t("contactsTasks.mute")
                    },
                    contentDescription = if (featured.muted) {
                        t("contactsTasks.unmute")
                    } else {
                        t("contactsTasks.mute")
                    },
                    active = featured.muted,
                    onClick = {
                        haptics.tap()
                        manager.setMuted(featured.id, !featured.muted)
                    },
                    modifier = Modifier.weight(1f).testTag(CallTestTags.MUTE),
                )
                ControlCircle(
                    icon = Icons.Outlined.Dialpad,
                    label = t("contactsTasks.keypad"),
                    contentDescription = t("contactsTasks.keypad"),
                    enabled = featured.phase == CallPhase.ACTIVE,
                    onClick = {
                        haptics.tap()
                        dtmfOpen = true
                    },
                    modifier = Modifier.weight(1f).testTag(CallTestTags.KEYPAD),
                )
                ControlCircle(
                    icon = if (featured.phase == CallPhase.HELD) {
                        Icons.Outlined.PlayArrow
                    } else {
                        Icons.Outlined.Pause
                    },
                    label = if (featured.phase == CallPhase.HELD) {
                        t("contactsTasks.resume")
                    } else {
                        t("contactsTasks.hold")
                    },
                    contentDescription = if (featured.phase == CallPhase.HELD) {
                        t("contactsTasks.resume")
                    } else {
                        t("contactsTasks.hold")
                    },
                    active = featured.phase == CallPhase.HELD,
                    onClick = {
                        haptics.tap()
                        manager.toggleHold(featured.id)
                    },
                    modifier = Modifier.weight(1f).testTag(CallTestTags.HOLD),
                )
            }
            Spacer(Modifier.height(12.dp))
            Row(Modifier.fillMaxWidth()) {
                ControlCircle(
                    icon = Icons.Outlined.PhoneForwarded,
                    label = t("contactsTasks.transfer"),
                    contentDescription = t("contactsTasks.transfer"),
                    // Transfer needs the CUSTOMER session to be serverAddressable:
                    // inbound resolves it via by-leg (presence == addressable);
                    // outbound (#211) stamps it at placement, so it also needs a
                    // successful /state read reporting `answered` before lighting.
                    enabled = transferAddressable &&
                        featured.phase == CallPhase.ACTIVE,
                    onClick = {
                        haptics.tap()
                        transferSessionId = featured.sessionId
                    },
                    modifier = Modifier.weight(1f),
                )
                // #202: pending caption while the conversation link resolves -
                // a plain greyed Note read as broken to the founder.
                val noteResolving = conversationId == null && !noteLinkGaveUp
                ControlCircle(
                    icon = Icons.AutoMirrored.Outlined.Message,
                    label = t(noteControlKey(linked = conversationId != null, resolving = noteResolving)),
                    contentDescription = t("contactsTasks.addNoteAction"),
                    enabled = conversationId != null,
                    onClick = {
                        haptics.tap()
                        conversationId?.let(openConversation)
                    },
                    modifier = Modifier.weight(1f),
                )
                // #202: lit exactly when the ACTUAL route is the speaker (the
                // OS-confirmed endpoint, optimistic only until it answers).
                val speakerLit =
                    routeToggleLit(AudioRoute.SPEAKER, pendingRoute, routeFacts.current)
                ControlCircle(
                    icon = Icons.Outlined.VolumeUp,
                    label = t("contactsTasks.speaker"),
                    contentDescription = t("contactsTasks.speaker"),
                    active = speakerLit,
                    onClick = {
                        haptics.tap()
                        val target = routeTapTarget(AudioRoute.SPEAKER, speakerLit)
                        pendingRoute = target
                        manager.setAudioRoute(target)
                    },
                    modifier = Modifier.weight(1f),
                )
            }
            // #202: no Bluetooth endpoint means no Bluetooth button - a control
            // the OS cannot honor is a lie, not an affordance.
            if (bluetoothToggleAvailable(routeFacts.available)) {
                Spacer(Modifier.height(10.dp))
                val bluetoothLit =
                    routeToggleLit(AudioRoute.BLUETOOTH, pendingRoute, routeFacts.current)
                ControlCircle(
                    icon = Icons.Outlined.Bluetooth,
                    label = t("contactsTasks.bluetooth"),
                    contentDescription = t("contactsTasks.bluetooth"),
                    active = bluetoothLit,
                    size = 44.dp,
                    onClick = {
                        haptics.tap()
                        val target = routeTapTarget(AudioRoute.BLUETOOTH, bluetoothLit)
                        pendingRoute = target
                        manager.setAudioRoute(target)
                    },
                )
            }
        }
    }

    val compact = isCompactHeight()
    // The buttons stay where they are, and what the call is about takes what they leave. It
    // scrolls where it has to (#180). Only a phone on its side is too low for all the buttons:
    // they scroll there too, and the end of the call stays.
    Column(
        modifier
            .fillMaxSize()
            .testTag(CallTestTags.IN_CALL)
            .exposeCallTestTags()
            .padding(
                start = 22.dp,
                end = 22.dp,
                top = if (compact) 6.dp else 10.dp,
                bottom = if (compact) 14.dp else 22.dp,
            ),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CallBody(
            wayOut = {
                PaperIconButton(
                    icon = Icons.Outlined.KeyboardArrowDown,
                    contentDescription = t("contactsTasks.hideCallScreen"),
                    onClick = onClose,
                )
            },
            avatar = { size ->
                featured?.let {
                    CallerAvatar(
                        it.peerName,
                        size = size,
                        badge = it.phase != CallPhase.RINGING,
                        ringing = it.phase == CallPhase.RINGING,
                    )
                }
            },
            sizes = if (compact) listOf(72.dp) else listOf(96.dp, 72.dp),
            modifier = Modifier.weight(1f),
            who = { CallerDetails(featured, others, snapshot.error, isSmall = it, manager) },
            foot = {
                if (consultation != null) {
                    ConsultActions(consultation, featured?.id == consultation.senderLegId && featured?.phase == CallPhase.ACTIVE, manager)
                }
                // While a teammate is asked first, the call on top isn't the customer's.
                if (consultation == null && featured != null && featured.phase != CallPhase.RINGING) {
                    conversationId?.let { work(featured, it) }
                }
                if (compact) buttons()
            },
        )
        if (!compact) {
            Spacer(Modifier.height(12.dp))
            buttons()
        }

        Spacer(Modifier.height(if (compact) 10.dp else 18.dp))
        if (featured != null && featured.phase == CallPhase.RINGING &&
            featured.direction == CallDirection.INBOUND
        ) {
            // Expanded while still ringing (the banner's tap-to-expand path,
            // #167): full answer/decline controls, mic preflight on answer —
            // a refusal keeps ringing with an inline notice, never a decline.
            var micNotice by remember(featured.id) { mutableStateOf(false) }
            val answerLauncher = rememberLauncherForActivityResult(
                ActivityResultContracts.RequestPermission(),
            ) { granted ->
                if (granted) manager.answerRinging(featured) else micNotice = true
            }
            if (micNotice) {
                Text(
                    t("contactsTasks.allowMicToAnswer"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(8.dp))
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 26.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RingActionCircle(
                    icon = Icons.Outlined.CallEnd,
                    label = t("contactsTasks.decline"),
                    container = MaterialTheme.colorScheme.error,
                    content = MaterialTheme.colorScheme.onError,
                    labelColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    labelWeight = FontWeight.SemiBold,
                    size = 64.dp,
                    onClick = {
                        haptics.reject()
                        manager.hangup(featured.id)
                    },
                    modifier = Modifier.testTag(CallTestTags.DECLINE),
                )
                RingActionCircle(
                    icon = Icons.Outlined.Call,
                    label = t("contactsTasks.answer"),
                    container = MaterialTheme.colorScheme.tertiary,
                    content = MaterialTheme.colorScheme.onTertiary,
                    labelColor = MaterialTheme.colorScheme.onBackground,
                    labelWeight = FontWeight.Bold,
                    size = 64.dp,
                    onClick = {
                        haptics.confirm()
                        if (manager.hasMicPermission()) {
                            manager.answerRinging(featured)
                        } else {
                            answerLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        }
                    },
                    modifier = Modifier.testTag(CallTestTags.ANSWER),
                )
            }
        } else {
            EndCallPill(
                onClick = {
                    featured?.let {
                        haptics.reject()
                        manager.hangup(it.id)
                    }
                },
                enabled = featured != null,
                label = t("contactsTasks.endCall"),
                modifier = Modifier.fillMaxWidth().testTag(CallTestTags.HANG_UP),
            )
        }
    }

    if (dtmfOpen && featured != null) {
        DtmfSheet(
            onDigit = { manager.dtmf(featured.id, it) },
            onDismiss = { dtmfOpen = false },
        )
    }
    transferSessionId?.let { sessionId ->
        TransferSheet(
            manager = manager,
            repo = repo,
            companyId = companyId,
            sessionId = sessionId,
            onDismiss = { transferSessionId = null },
        )
    }
}

/** Who is on the line, what went wrong, and the other calls. */
@Composable
private fun CallerDetails(featured: CallSnapshot?, others: List<CallSnapshot>, error: String?, isSmall: Boolean, manager: SoftphoneManager) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        if (featured != null) {
            val titleStyle = MaterialTheme.typography.headlineSmall.copy(
                fontSize = if (isSmall) 22.sp else 26.sp,
                textAlign = TextAlign.Center,
            )
            val titleModifier = Modifier.padding(start = WAY_OUT, end = WAY_OUT, top = if (isSmall) 2.dp else 10.dp)
            val numberIsName = featured.peerNumber.isNotBlank() &&
                (featured.peerName == featured.peerNumber || featured.peerName == formatPhone(featured.peerNumber))
            if (numberIsName) {
                CopyablePhoneNumber(
                    featured.peerNumber, titleModifier, featured.peerName,
                    style = titleStyle, color = MaterialTheme.colorScheme.onBackground,
                )
            } else {
                Text(featured.peerName, titleModifier, color = MaterialTheme.colorScheme.onBackground, style = titleStyle)
            }
            if (featured.peerNumber.isNotBlank() && !numberIsName) {
                CopyablePhoneNumber(
                    featured.peerNumber,
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.5.sp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = if (isSmall) 0.dp else 4.dp),
                )
            }
            CallPhaseLine(featured, compact = isSmall)
        }

        error?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 10.dp),
            )
        }

        if (others.isNotEmpty()) {
            Spacer(Modifier.height(14.dp))
            others.forEach { other ->
                OtherCallRow(other, manager)
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}

/**
 * Who it is above, and what they have booked at the foot. The circle with their initials takes
 * the largest of [sizes] there is room for, or stays away: it is the first to give way. Then
 * the name moves up beside [wayOut], which stays while the rest scrolls.
 */
@Composable
private fun CallBody(
    wayOut: @Composable () -> Unit,
    avatar: @Composable (size: Dp) -> Unit,
    sizes: List<Dp>,
    who: @Composable (isSmall: Boolean) -> Unit,
    foot: @Composable () -> Unit,
    modifier: Modifier = Modifier,
) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val room = constraints.maxHeight
        val isSmall = maxHeight < SMALL_BODY * LocalDensity.current.fontScale
        Layout(
            content = {
                Box { who(isSmall) }
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { foot() }
                sizes.forEach { Box { avatar(it) } }
            },
            modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
        ) { parts, allowed ->
            val loose = allowed.copy(minWidth = 0, minHeight = 0)
            val (name, last) = parts.take(2).map { it.measure(loose) }
            val needed = name.height + last.height
            val circle = parts.drop(2).map { it.measure(loose) }.firstOrNull { it.height + needed <= room }
            val spare = room - needed - (circle?.height ?: 0)
            val top = BESIDE_WAY_OUT.roundToPx().coerceAtMost(spare.coerceAtLeast(0))
            val height = maxOf(room, needed)
            layout(allowed.maxWidth, height) {
                circle?.place((allowed.maxWidth - circle.width) / 2, top)
                name.place(0, top + (circle?.height ?: 0))
                last.place(0, height - last.height)
            }
        }
        wayOut()
    }
}

/** Below this, the name and the time are a size smaller, so that what is booked fits under them. */
private val SMALL_BODY = 340.dp

/** The button that puts the call away, with the room around it. */
private val WAY_OUT = 48.dp

/** How far the circle stands below the top of that button, where there is room. */
private val BESIDE_WAY_OUT = 32.dp

@Composable
private fun ConsultActions(consultation: Consultation, senderConnected: Boolean, manager: SoftphoneManager) {
    val locale = LocalAppLocale.current
    val scope = rememberCoroutineScope()
    var pending by remember(consultation.sessionId) { mutableStateOf(false) }
    var error by remember(consultation.sessionId) { mutableStateOf<String?>(null) }
    fun act(action: suspend () -> Unit) {
        pending = true
        error = null
        scope.launch {
            try {
                action()
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                pending = false
            }
        }
    }
    PaperCard(Modifier.fillMaxWidth().padding(bottom = 12.dp)) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
            Text(t("contactsTasks.consultingWith", "who" to consultation.targetName))
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            ButtonRow {
                SecondaryButton(onClick = { act { manager.cancelConsult() } }, enabled = !pending, compact = true) {
                    Text(t("contactsTasks.backToCaller"))
                }
                SecondaryButton(compact = true, onClick = { act { manager.completeConsult() } }, enabled = senderConnected && !pending) {
                    Text(t("contactsTasks.handOver"))
                }
            }
        }
    }
}

/** The reader says "Call ended" once, when the last live call goes, and not when the screen opens on none. */
internal fun announcesCallEnd(hadLiveCall: Boolean, liveCalls: Int): Boolean = hadLiveCall && liveCalls == 0

/** A ring-screen action: 64-72dp colored disc + tiny label (spec 04). */
@Composable
internal fun RingActionCircle(
    icon: ImageVector,
    label: String,
    container: Color,
    content: Color,
    labelColor: Color,
    labelWeight: FontWeight,
    size: Dp,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        val interaction = remember { MutableInteractionSource() }
        Surface(
            onClick = onClick,
            shape = CircleShape,
            color = container,
            contentColor = content,
            interactionSource = interaction,
            modifier = Modifier
                .size(size)
                .pressScale(interaction)
                .asButton(),
        ) {
            Box(contentAlignment = Alignment.Center) {
                // The label Text sits OUTSIDE the Surface, so the button itself
                // had no accessible name — name it from the icon (Answer /
                // Decline / Mute …) so screen readers announce the action.
                Icon(icon, contentDescription = label, modifier = Modifier.size(26.dp))
            }
        }
        // The button above already carries this name; saying it again is a second stop.
        Text(label, fontSize = 11.sp, fontWeight = labelWeight, color = labelColor, modifier = Modifier.clearAndSetSemantics {})
    }
}

/** "Ringing…" / "Connecting…" / the big live timer / "On hold" / "Call ended". */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CallPhaseLine(call: CallSnapshot, compact: Boolean = false) {
    FlowRow(
        Modifier.padding(top = if (compact) 0.dp else 8.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
        itemVerticalAlignment = Alignment.CenterVertically,
        // Side by side only where there is little room.
        maxItemsInEachRow = if (compact) 2 else 1,
    ) {
        CallPhaseBadge(
            phase = call.phase,
            announce = call.phase == CallPhase.HELD,
        )
        if (call.phase == CallPhase.ACTIVE) {
            val anchor = call.activeSinceMs
            if (anchor != null) {
                val now by produceState(System.currentTimeMillis(), call.id, anchor) {
                    while (true) {
                        value = System.currentTimeMillis()
                        delay(1_000)
                    }
                }
                Text(
                    formatTimer(now - anchor),
                    fontSize = if (compact) 30.sp else 48.sp,
                    color = MaterialTheme.colorScheme.onBackground,
                )
            }
        }
    }
}

/** A held line to swap to, or a ringing second call (answer holds current). */
@Composable
private fun OtherCallRow(call: CallSnapshot, manager: SoftphoneManager) {
    val haptics = rememberHaptics()
    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted -> if (granted) manager.answerRinging(call) }

    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
        shadowElevation = 1.dp,
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(call.peerName, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
                CallPhaseBadge(call.phase, modifier = Modifier.padding(top = 3.dp))
            }
            if (call.phase == CallPhase.RINGING) {
                // #171 R1: an in-call second-ring Decline is the universal
                // server signal too (decline-mine + local teardown), not a bare
                // leg hangup that leaves the caller ringing.
                SecondaryButton(compact = true, color = MaterialTheme.colorScheme.error, onClick = {
                    haptics.reject()
                    manager.declineCurrent(call.id)
                }) {
                    Text(
                        t("contactsTasks.decline"),
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                Spacer(Modifier.width(4.dp))
                val answerInteraction = remember { MutableInteractionSource() }
                Surface(
                    onClick = {
                        haptics.confirm()
                        if (manager.hasMicPermission()) {
                            manager.answerRinging(call)
                        } else {
                            micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        }
                    },
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.tertiary,
                    contentColor = MaterialTheme.colorScheme.onTertiary,
                    interactionSource = answerInteraction,
                    modifier = Modifier.pressScale(answerInteraction),
                ) {
                    Row(
                        Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            Icons.Outlined.Call,
                            contentDescription = null,
                            modifier = Modifier.size(IconSize.Small),
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            t("contactsTasks.answer"),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            } else if (call.phase == CallPhase.HELD) {
                val swapInteraction = remember { MutableInteractionSource() }
                Surface(
                    onClick = {
                        haptics.tap()
                        manager.toggleHold(call.id)
                    },
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    contentColor = MaterialTheme.colorScheme.onSurface,
                    interactionSource = swapInteraction,
                    modifier = Modifier.pressScale(swapInteraction),
                ) {
                    Text(
                        t("contactsTasks.swap"),
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 15.dp, vertical = 8.dp),
                    )
                }
            }
        }
    }
}

/**
 * Height the full-size DTMF layout needs (#180). At or above it the sheet
 * renders spec-exact; shorter viewports scale keys, spacing, and the readout
 * together, with the scroll as a backstop below the scale floor.
 */
private val DTMF_DESIGN_HEIGHT = 430.dp

/** Floor for the proportional DTMF scale (mirrors the dialer's, #180). */
private const val MIN_DTMF_SCALE = 0.55f

/** In-call DTMF keypad for IVR navigation — digits send immediately. */
@Composable
private fun DtmfSheet(onDigit: (String) -> Unit, onDismiss: () -> Unit) {
    val haptics = rememberHaptics()
    var sent by remember { mutableStateOf("") }
    val rows = listOf(
        listOf("1" to "", "2" to "ABC", "3" to "DEF"),
        listOf("4" to "GHI", "5" to "JKL", "6" to "MNO"),
        listOf("7" to "PQRS", "8" to "TUV", "9" to "WXYZ"),
        listOf("*" to "", "0" to "+", "#" to ""),
    )
    AppSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.background,
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val scale = (maxHeight / DTMF_DESIGN_HEIGHT).coerceIn(MIN_DTMF_SCALE, 1f)
            val keySpacing = 22.dp * scale
            val keySize = (64.dp * scale)
                .coerceAtMost((maxWidth - 48.dp - keySpacing * 2) / 3)
            Column(
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 24.dp, vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    sent.ifEmpty { t("contactsTasks.keypad") },
                    style = MaterialTheme.typography.headlineMedium.copy(
                        fontSize = 26.sp * scale,
                    ),
                    color = if (sent.isEmpty()) {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    } else {
                        MaterialTheme.colorScheme.onBackground
                    },
                    maxLines = 1,
                    // Pressing a key sends a tone and shows the digit; the reader says it too.
                    modifier = Modifier.padding(vertical = 12.dp * scale).announcesChanges(),
                )
                rows.forEach { row ->
                    Row(
                        Modifier.padding(bottom = 12.dp * scale),
                        horizontalArrangement = Arrangement.spacedBy(keySpacing),
                    ) {
                        row.forEach { (key, letters) ->
                            KeypadKey(
                                digit = key,
                                letters = letters,
                                size = keySize,
                                textScale = scale,
                                onClick = {
                                    haptics.tap()
                                    sent += key
                                    onDigit(key)
                                },
                            )
                        }
                    }
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }
}

internal data class TransferRow(
    val userId: String,
    val name: String,
    val busy: Boolean,
    val hasPushChannel: Boolean?,
)

@Composable
private fun TransferSheet(
    manager: SoftphoneManager,
    repo: CallsRepository,
    companyId: String,
    sessionId: String,
    onDismiss: () -> Unit,
) {
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var rows by remember { mutableStateOf<List<TransferRow>>(emptyList()) }
    var transferring by remember { mutableStateOf(false) }
    var reloadKey by remember { mutableStateOf(0) }
    val scope = rememberCoroutineScope()
    // Read in composition: the effect below is not, and a nameless target has
    // to fall back to a word the reader understands.
    val teammateLabel = t("contactsTasks.teammate")
    // #228: same reason — the failures the effect and the transfer report are
    // read here, and neither is composition.
    val locale = LocalAppLocale.current

    LaunchedEffect(sessionId, reloadKey) {
        loading = true
        error = null
        try {
            val targets = manager.transferTargets(sessionId).targets
            val members = repo.members(companyId).data.associateBy(Member::user_id)
            rows = targets.map { target ->
                TransferRow(
                    userId = target.user_id,
                    name = members[target.user_id]?.display_name
                        ?.takeIf { it.isNotBlank() }
                        ?: teammateLabel,
                    busy = target.busy,
                    hasPushChannel = target.has_push_channel,
                )
            }
        } catch (cause: Exception) {
            error = cause.userMessage(locale)
        } finally {
            loading = false
        }
    }

    val haptics = rememberHaptics()
    fun choose(row: TransferRow, talkFirst: Boolean) {
        haptics.confirm()
        transferring = true
        error = null
        scope.launch {
            try {
                if (talkFirst) manager.startConsult(sessionId, row.userId, row.name)
                else manager.blindTransfer(sessionId, row.userId)
                onDismiss()
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                transferring = false
            }
        }
    }
    AppSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.background,
    ) {
        Column(
            Modifier
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 8.dp),
        ) {
            Text(
                t("contactsTasks.transferThisCall"),
                style = MaterialTheme.typography.headlineSmall.copy(fontSize = 21.sp),
                color = MaterialTheme.colorScheme.onBackground,
            )
            Spacer(Modifier.height(12.dp))
            when {
                loading -> Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(vertical = 24.dp),
                    horizontalArrangement = Arrangement.Center,
                ) { LoadingIndicator() }

                error != null -> LoadError(
                    message = error ?: t("common.somethingWentWrong"),
                    onRetry = { reloadKey++ },
                    variant = LoadErrorVariant.Inline,
                )

                rows.isEmpty() -> Text(
                    t("contactsTasks.noTeammatesAvailable"),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(vertical = 24.dp),
                )

                else -> PaperCard(Modifier.fillMaxWidth()) {
                    rows.forEachIndexed { index, row ->
                        TransferTargetRow(
                            row = row,
                            enabled = !row.busy && !transferring,
                            onTransfer = { choose(row, talkFirst = false) },
                            onConsult = { choose(row, talkFirst = true) },
                        )
                        if (index < rows.lastIndex) RowDivider()
                    }
                }
            }
            Text(
                t("contactsTasks.directTransferNote"),
                fontSize = 11.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 14.dp),
            )
            Spacer(Modifier.height(24.dp))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun TransferTargetRow(
    row: TransferRow,
    enabled: Boolean,
    onTransfer: () -> Unit,
    onConsult: () -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .alpha(if (row.busy) 0.55f else 1f)
            .padding(horizontal = 15.dp, vertical = 13.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(11.dp),
        ) {
            InitialsAvatar(row.name, size = 40.dp)
            Column(Modifier.weight(1f)) {
                Text(row.name, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
                LineStatusRow(
                    text = if (row.busy) {
                        t("contactsTasks.onACall")
                    } else {
                        t("contactsTasks.available")
                    },
                    dot = if (row.busy) {
                        MaterialTheme.colorScheme.outline
                    } else {
                        BrandColor.LimeBright
                    },
                    textColor = if (row.busy) {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    } else {
                        MaterialTheme.colorScheme.secondary
                    },
                    modifier = Modifier.padding(top = 2.dp),
                )
                row.hasPushChannel?.let { available ->
                    Text(
                        if (available) t("contactsTasks.transferAlertsAvailable") else t("contactsTasks.transferNoAlerts"),
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            val transferInteraction = remember { MutableInteractionSource() }
            Surface(
                onClick = onTransfer,
                enabled = enabled,
                shape = CircleShape,
                color = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
                interactionSource = transferInteraction,
                modifier = Modifier.pressScale(transferInteraction).alpha(if (enabled) 1f else 0.5f),
            ) {
                Text(
                    t("contactsTasks.transfer"),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 15.dp, vertical = 8.dp),
                )
            }
            SecondaryButton(onClick = onConsult, enabled = enabled, compact = true) { Text(t("contactsTasks.talkFirst")) }
        }
    }
}

/**
 * #180 responsive proof: the active-call surface laid out at every ratio, in the
 * SAME scroll + SpaceBetween + compact-height structure the live screen uses
 * (real [CallerAvatar] / [ControlCircle] / [EndCallPill] atoms). Every control
 * stays reachable on a square 720 or a 412-tall landscape viewport.
 */
@ResponsivePreviews
@Composable
private fun InCallScreenPreview() {
    PreviewHarness {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val compact = isCompactHeight()
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = maxHeight)
                    .verticalScroll(rememberScrollState())
                    .padding(
                        start = 22.dp,
                        end = 22.dp,
                        top = if (compact) 6.dp else 10.dp,
                        bottom = if (compact) 14.dp else 22.dp,
                    ),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(
                    Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Row(Modifier.fillMaxWidth()) {
                        PaperIconButton(
                            icon = Icons.Outlined.KeyboardArrowDown,
                            contentDescription = t("contactsTasks.hideCallScreen"),
                            onClick = {},
                        )
                        Spacer(Modifier.weight(1f))
                    }
                    CallerAvatar(
                        "Jordan Lee",
                        size = if (compact) 72.dp else 96.dp,
                        badge = true,
                    )
                    Text(
                        "Jordan Lee",
                        style = MaterialTheme.typography.headlineSmall.copy(
                            fontSize = if (compact) 22.sp else 26.sp,
                        ),
                        color = MaterialTheme.colorScheme.onBackground,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(top = if (compact) 6.dp else 10.dp),
                    )
                    Text(
                        "02:14",
                        fontSize = if (compact) 30.sp else 48.sp,
                        fontWeight = FontWeight.Normal,
                        color = MaterialTheme.colorScheme.onBackground,
                        modifier = Modifier.padding(top = 8.dp),
                    )
                }
                Column(
                    Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Row(Modifier.fillMaxWidth()) {
                        ControlCircle(
                            icon = Icons.Outlined.Mic,
                            label = t("contactsTasks.mute"),
                            onClick = {},
                            modifier = Modifier.weight(1f),
                        )
                        ControlCircle(
                            icon = Icons.Outlined.Dialpad,
                            label = t("contactsTasks.keypad"),
                            onClick = {},
                            modifier = Modifier.weight(1f),
                        )
                        ControlCircle(
                            icon = Icons.Outlined.Pause,
                            label = t("contactsTasks.hold"),
                            onClick = {},
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Spacer(Modifier.height(12.dp))
                    Row(Modifier.fillMaxWidth()) {
                        ControlCircle(
                            icon = Icons.Outlined.PhoneForwarded,
                            label = t("contactsTasks.transfer"),
                            onClick = {},
                            modifier = Modifier.weight(1f),
                        )
                        ControlCircle(
                            icon = Icons.AutoMirrored.Outlined.Message,
                            label = t("contactsTasks.note"),
                            onClick = {},
                            modifier = Modifier.weight(1f),
                        )
                        ControlCircle(
                            icon = Icons.Outlined.VolumeUp,
                            label = t("contactsTasks.speaker"),
                            onClick = {},
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Spacer(Modifier.height(if (compact) 10.dp else 18.dp))
                    EndCallPill(
                        onClick = {},
                        label = t("contactsTasks.endCall"),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}
