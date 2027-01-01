package com.loonext.android.features.settings

import com.loonext.android.ui.common.IconSize
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.features.attachments.MeteredMedia
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Computer
import androidx.compose.material.icons.outlined.DeviceUnknown
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.PhoneIphone
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.foundation.layout.height
import com.loonext.android.ui.common.InitialsAvatar
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.TimedText
import com.loonext.android.ui.common.rememberSaves
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.loonext.android.core.security.AppLock
import com.loonext.android.features.security.deviceCanLock
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.timeInWords
import kotlinx.coroutines.launch

/**
 * Signed-in devices (#236) — the Android half of the web's /settings/devices.
 *
 * A phone is the primary device for this product, and phones get lost, stolen,
 * sold, and handed to the next person when a tech quits. This is where somebody
 * answers "what is signed in right now, and how do I kill it".
 *
 * Two lists, in the order the two questions get asked: your own devices first
 * (everybody wonders), then the crew's (only an owner or admin can act on
 * that, so only they are shown it).
 */

/** Enough to spot a phone that should not be there; the rest is one press away. */
private const val DEVICES_SHOWN = 5

/** Both lists, loaded together so the screen paints once. */
private data class DevicesData(
    val mine: List<DeviceSession>,
    /** null for a plain member: the team's devices are for owners and admins. */
    val crew: List<WorkspaceSession>?,
    /** Empty for a plain member. */
    val members: List<Member>,
)

private fun clientIcon(client: String): ImageVector = when (client) {
    SessionClient.WEB -> Icons.Outlined.Computer
    SessionClient.ANDROID -> Icons.Outlined.PhoneAndroid
    SessionClient.IOS -> Icons.Outlined.PhoneIphone
    else -> Icons.Outlined.DeviceUnknown
}

@Composable
fun DevicesSection(scope: SettingsScope) {
    val canManage = SettingsRoleGate.canManageTeam(scope.role)
    var refreshKey by remember { mutableIntStateOf(0) }

    val state = rememberCacheFirst(
        cache = scope.graph.storeCache,
        key = CacheKeys.devices(scope.companyId),
        refreshKey = refreshKey,
    ) {
        coroutineScope {
            val mine = async { scope.repo.mySessions().data }
            val crew = async { if (canManage) scope.repo.workspaceSessions(scope.companyId).data else null }
            val members = async { if (canManage) scope.repo.members(scope.companyId).data else emptyList() }
            DevicesData(mine.await(), crew.await(), members.await())
        }
    }

    when (val current = state) {
        is LoadState.Loading -> SettingsSectionSkeleton(cards = 2)
        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = { refreshKey++ },
            modifier = Modifier.padding(vertical = 48.dp),
        )

        is LoadState.Ready -> {
            val data = current.value
            // What this phone itself does comes before the lists of what is
            // signed in: somebody here for it should not scroll past them.
            ThisPhoneCard(scope)
            MyDevicesCard(scope, data.mine, onChanged = { refreshKey++ })
            if (data.crew != null) {
                TeamDevicesCard(
                    scope = scope,
                    sessions = data.crew,
                    members = data.members,
                    onChanged = { refreshKey++ },
                )
            }
        }
    }
}

@Composable
private fun MyDevicesCard(
    scope: SettingsScope,
    sessions: List<DeviceSession>,
    onChanged: () -> Unit,
) {
    var busy by remember { mutableStateOf(false) }
    var confirmingAll by remember { mutableStateOf(false) }
    var actionError by remember { mutableStateOf<String?>(null) }
    val saves = rememberSaves(scope.graph)
    val haptics = rememberHaptics()
    // Every sentence below is reported from a coroutine a press started, so the
    // locale is captured while composition still has it.
    val locale = LocalAppLocale.current
    val devices = remember(sessions, locale) { foldDevices(sessions, locale) }
    val others = devices.count { !it.current }
    val signedOutOne = t("settings.devicesSignedOutThatOne")
    val noOtherDevices = t("settings.devicesNothingElseSignedIn")
    var showsAll by remember { mutableStateOf(false) }
    val shown = if (showsAll) devices else devices.take(DEVICES_SHOWN)
    var target by remember { mutableStateOf<FoldedDevice?>(null) }

    SettingsCard(anchor = "my-devices", title = t("settings.devicesMineTitle")) {
        if (devices.isEmpty()) {
            ReadOnlyLine(t("settings.devicesNoneSignedIn"))
        }
        shown.forEachIndexed { index, device ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            DeviceRow(device, onOpen = { target = device }.takeUnless { device.current })
        }
        if (devices.size > shown.size) {
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ItemRow(
                title = t("settings.devicesShowAll", "count" to devices.size.toString()),
                isExpanded = false,
                onOpen = { showsAll = true },
            )
        }
        if (others > 0) {
            Spacer(Modifier.height(12.dp))
            SecondaryButton(onClick = { confirmingAll = true }, enabled = !busy) {
                Text(t("settings.devicesSignOutEverywhere"))
            }
        }
    }

    target?.let { device ->
        val detail = lastActive(device, showsPlace = true)
        ConfirmDialog(
            title = device.name,
            body = detail.visible,
            bodySpoken = detail.spoken,
            confirmLabel = t("settings.devicesSignOut"),
            destructive = true,
            pending = busy,
            error = actionError,
            onDismiss = {
                target = null
                actionError = null
            },
            onConfirm = {
                haptics.reject()
                busy = true
                actionError = null
                saves.launch {
                    try {
                        scope.repo.revokeMySessions(device.sessionIds)
                        target = null
                        scope.showMessage(signedOutOne)
                        onChanged()
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale)) { actionError = it }
                    } finally {
                        busy = false
                    }
                }
            },
        )
    }

    if (confirmingAll) {
        ConfirmDialog(
            title = t("settings.devicesSignOutEverywhereTitle"),
            // A whole sentence per count rather than a count phrase dropped into
            // a stem: French agrees the verb and the noun with the number, so a
            // shared tail cannot be made to read in both.
            body = if (others == 1) {
                t("settings.devicesSignOutEverywhereBodyOne")
            } else {
                t("settings.devicesSignOutEverywhereBody", "count" to others.toString())
            },
            confirmLabel = t("settings.devicesSignThemOut"),
            destructive = true,
            pending = busy,
            error = actionError,
            onDismiss = {
                confirmingAll = false
                actionError = null
            },
            onConfirm = {
                haptics.reject()
                busy = true
                actionError = null
                saves.launch {
                    try {
                        val result = scope.repo.revokeMyOtherSessions()
                        confirmingAll = false
                        scope.showMessage(
                            // The lines on the list, not the sign-ins folded into them.
                            when {
                                result.sessions == 0 -> noOtherDevices
                                others == 1 -> AppStrings.translate(
                                    locale,
                                    "settings.devicesSignedOutOne",
                                )

                                else -> AppStrings.translate(
                                    locale,
                                    "settings.devicesSignedOutMany",
                                    mapOf("count" to others.toString()),
                                )
                            },
                        )
                        onChanged()
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale)) { actionError = it }
                    } finally {
                        busy = false
                    }
                }
            },
        )
    }
}

@Composable
private fun TeamDevicesCard(
    scope: SettingsScope,
    sessions: List<WorkspaceSession>,
    members: List<Member>,
    onChanged: () -> Unit,
) {
    val teammates = teammatesToSignOut(members, scope.me.user_id)
    val locale = LocalAppLocale.current
    val rows = devicesByTeammate(sessions, teammates, locale)
    if (rows.isEmpty()) return

    val nothingSignedIn = t("settings.devicesTheyHadNothing")
    var target by remember { mutableStateOf<TeammateDevices?>(null) }
    var isAsking by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var actionError by remember { mutableStateOf<String?>(null) }
    val saves = rememberSaves(scope.graph)
    val haptics = rememberHaptics()

    SettingsCard(anchor = "crew-devices", title = t("settings.devicesCrewTitle")) {
        rows.forEachIndexed { index, row ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ItemRow(
                title = row.name,
                detail = lastActive(row.devices.first()),
                leading = { InitialsAvatar(row.name, size = 36.dp) },
                onOpen = { target = row },
            )
        }
    }

    val current = target
    if (current != null && !isAsking) {
        SettingSheet(title = current.name, onDismiss = { target = null }) {
            current.devices.forEachIndexed { index, device ->
                if (index > 0) RowDivider()
                DeviceRow(device, showsPlace = true)
            }
            SecondaryButton(onClick = { isAsking = true }, modifier = Modifier.padding(top = 12.dp)) {
                Text(t("settings.devicesSignThemOut"))
            }
        }
    }
    if (current != null && isAsking) {
        val name = current.name
        ConfirmDialog(
            title = t("settings.devicesSignMemberOutTitle", "name" to name),
            body = t("settings.devicesSignMemberOutBody"),
            confirmLabel = t("settings.devicesSignThemOut"),
            destructive = true,
            pending = busy,
            error = actionError,
            onDismiss = {
                target = null
                isAsking = false
                actionError = null
            },
            onConfirm = {
                haptics.reject()
                busy = true
                actionError = null
                saves.launch {
                    try {
                        val result = scope.repo.revokeMemberSessions(scope.companyId, current.memberId)
                        target = null
                        isAsking = false
                        scope.showMessage(
                            when (result.sessions) {
                                0 -> nothingSignedIn
                                1 -> AppStrings.translate(
                                    locale,
                                    "settings.devicesSignedMemberOutOne",
                                    mapOf("name" to name),
                                )

                                else -> AppStrings.translate(
                                    locale,
                                    "settings.devicesSignedMemberOutMany",
                                    mapOf(
                                        "name" to name,
                                        "count" to result.sessions.toString(),
                                    ),
                                )
                            },
                        )
                        onChanged()
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale)) { actionError = it }
                    } finally {
                        busy = false
                    }
                }
            },
        )
    }
}

/**
 * One device. The place is in what pressing it opens, or with [showsPlace] in the row. The one in
 * the reader's hand is in use now.
 */
@Composable
private fun DeviceRow(device: FoldedDevice, showsPlace: Boolean = false, onOpen: (() -> Unit)? = null) {
    ItemRow(
        title = device.name,
        detail = if (device.current) null else lastActive(device, showsPlace),
        detailLines = 3,
        leading = {
            Icon(
                clientIcon(device.client),
                contentDescription = null,
                tint = if (device.current) {
                    MaterialTheme.colorScheme.primary
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                },
                modifier = Modifier.size(IconSize.Large),
            )
        },
        state = if (device.current) {
            { StatusPill(t("settings.devicesThisDevice"), PillTone.Neutral) }
        } else {
            null
        },
        onOpen = onOpen,
    )
}

@Composable
private fun lastActive(device: FoldedDevice, showsPlace: Boolean = false): TimedText = timeInWords { time ->
    listOfNotNull(
        device.location.takeIf { showsPlace },
        t("settings.devicesLastActive", "when" to time(device.lastActiveAt)),
    ).joinToString("\n")
}

/** What the app does on this phone only. Each is off until somebody turns it on. */
@Composable
private fun ThisPhoneCard(scope: SettingsScope) {
    val coroutines = rememberCoroutineScope()
    val context = LocalContext.current
    val prefs = scope.graph.prefs
    val locale = LocalAppLocale.current
    val isLockOn by prefs.appLockEnabled.collectAsStateWithLifecycle(initialValue = false)
    val isWifiOnly by prefs.wifiOnlyOriginals.collectAsStateWithLifecycle(initialValue = false)
    // A phone with nothing to unlock it cannot hold the lock, so the switch stays off
    // and says what to set up first (#330).
    val canLock = remember(context) { deviceCanLock(context) }

    SettingsCard(title = t("settings.devicesThisPhone")) {
        SettingsRowAnchor(anchor = "app-lock") {
            LabeledSwitchRow(
                label = t("settings.devicesAppLockLabel"),
                supporting = if (canLock) {
                    t("settings.devicesAppLockHelp")
                } else {
                    AppLock.cannotEnableNote(locale)
                },
                checked = isLockOn && canLock,
                enabled = canLock,
                onCheckedChange = { next -> coroutines.launch { prefs.setAppLockEnabled(next) } },
            )
        }
        SettingsRowAnchor(anchor = "mobile-data") {
            LabeledSwitchRow(
                label = MeteredMedia.settingLabel(locale),
                supporting = MeteredMedia.settingDescription(locale),
                checked = isWifiOnly,
                onCheckedChange = { next -> coroutines.launch { prefs.setWifiOnlyOriginals(next) } },
            )
        }
    }
}
