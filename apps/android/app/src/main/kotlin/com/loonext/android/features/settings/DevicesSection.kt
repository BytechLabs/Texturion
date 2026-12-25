package com.loonext.android.features.settings

import com.loonext.android.ui.common.IconSize
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.features.attachments.MeteredMedia
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Computer
import androidx.compose.material.icons.outlined.DeviceUnknown
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.PhoneIphone
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.height
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.loonext.android.ui.common.InitialsAvatar
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.loonext.android.core.security.AppLock
import com.loonext.android.features.security.deviceCanLock
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.spokenAs
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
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
    // "This device" first, always: it is the row the reader has to identify
    // and dismiss before any of the others mean anything.
    val ordered = orderMyDevices(sessions)
    val others = sessions.count { !it.current }
    var busy by remember { mutableStateOf(false) }
    var confirmingAll by remember { mutableStateOf(false) }
    var actionError by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    // Every sentence below is reported from a coroutine a press started, so the
    // locale is captured while composition still has it.
    val locale = LocalAppLocale.current
    val signedOutOne = t("settings.devicesSignedOutThatOne")
    val noOtherDevices = t("settings.devicesNothingElseSignedIn")
    var showsAll by remember { mutableStateOf(false) }
    val shown = if (showsAll) ordered else ordered.take(DEVICES_SHOWN)

    SettingsCard(anchor = "my-devices", title = t("settings.devicesMineTitle")) {
        if (ordered.isEmpty()) {
            ReadOnlyLine(t("settings.devicesNoneSignedIn"))
        }
        shown.forEachIndexed { index, session ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            DeviceRow(
                client = session.client,
                location = session.location,
                lastActiveAt = session.last_active_at,
                userAgent = session.user_agent,
                current = session.current,
                action = {
                    // No confirm on a single device of your own: it is small
                    // and reversible (they sign back in). The pause is spent
                    // on the two actions that are not.
                    if (!session.current) {
                        SecondaryButton(
                            onClick = {
                                busy = true
                                coroutines.launch {
                                    try {
                                        scope.repo.revokeMySession(session.id)
                                        haptics.confirm()
                                        scope.showMessage(signedOutOne)
                                        onChanged()
                                    } catch (cause: Exception) {
                                        scope.showMessage(cause.userMessage(locale))
                                    } finally {
                                        busy = false
                                    }
                                }
                            },
                            enabled = !busy,
                            compact = true,
                        ) {
                            Text(
                                t("settings.devicesSignOut"),
                            )
                        }
                    }
                },
            )
        }

        if (others > 0) {
            Spacer(Modifier.height(4.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (ordered.size > shown.size) {
                    SecondaryButton(onClick = { showsAll = true }) {
                        Text(t("settings.devicesShowAll", "count" to ordered.size.toString()))
                    }
                }
                SecondaryButton(onClick = { confirmingAll = true }, enabled = !busy) {
                    Text(t("settings.devicesSignOutEverywhere"))
                }
            }
        }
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
            onDismiss = { confirmingAll = false },
            onConfirm = {
                haptics.reject()
                busy = true
                actionError = null
                coroutines.launch {
                    try {
                        val result = scope.repo.revokeMyOtherSessions()
                        confirmingAll = false
                        scope.showMessage(
                            when (result.sessions) {
                                0 -> noOtherDevices
                                1 -> AppStrings.translate(
                                    locale,
                                    "settings.devicesSignedOutOne",
                                )

                                else -> AppStrings.translate(
                                    locale,
                                    "settings.devicesSignedOutMany",
                                    mapOf("count" to result.sessions.toString()),
                                )
                            },
                        )
                        onChanged()
                    } catch (cause: Exception) {
                        actionError = cause.userMessage(locale)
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
    if (teammates.isEmpty()) return

    val locale = LocalAppLocale.current
    val nothingSignedIn = t("settings.devicesTheyHadNothing")
    val rows = devicesByTeammate(sessions, teammates, t("settings.devicesCrewMemberFallback"))
    var target by remember { mutableStateOf<TeammateDevices?>(null) }
    var busy by remember { mutableStateOf(false) }
    var actionError by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()

    SettingsCard(anchor = "crew-devices", title = t("settings.devicesCrewTitle")) {
        if (rows.isEmpty()) {
            ReadOnlyLine(t("settings.devicesCrewNoneSignedIn"))
        }
        rows.forEachIndexed { index, row ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            val summary = timedText { time ->
                t(
                    if (row.count == 1) "settings.devicesCrewCountOne" else "settings.devicesCrewCount",
                    "count" to row.count.toString(),
                    "when" to time(row.lastActiveAt),
                )
            }
            Row(
                Modifier.fillMaxWidth().padding(vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                InitialsAvatar(row.name, size = 36.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(row.name, style = MaterialTheme.typography.bodyLarge)
                    Text(
                        summary.visible,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.spokenAs(summary),
                    )
                }
                Spacer(Modifier.width(8.dp))
                val spokenLabel = t("settings.devicesSignMemberOutAria", "name" to row.name)
                SecondaryButton(
                    onClick = { target = row },
                    enabled = !busy,
                    compact = true,
                    modifier = Modifier.semantics { contentDescription = spokenLabel },
                ) { Text(t("settings.devicesSignOut")) }
            }
        }
    }

    val current = target
    if (current != null) {
        val name = current.name
        ConfirmDialog(
            title = t("settings.devicesSignMemberOutTitle", "name" to name),
            body = t("settings.devicesSignMemberOutBody"),
            confirmLabel = t("settings.devicesSignThemOut"),
            destructive = true,
            pending = busy,
            error = actionError,
            onDismiss = { target = null },
            onConfirm = {
                haptics.reject()
                busy = true
                actionError = null
                coroutines.launch {
                    try {
                        val result = scope.repo.revokeMemberSessions(scope.companyId, current.memberId)
                        target = null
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
                        actionError = cause.userMessage(locale)
                    } finally {
                        busy = false
                    }
                }
            },
        )
    }
}

/**
 * The person reads down the list looking for the one that is not theirs, so
 * which app and roughly where come first. A browser is named from its user
 * agent; the string itself tells nobody anything and never shows.
 */
@Composable
private fun DeviceRow(
    client: String,
    location: String?,
    lastActiveAt: String,
    userAgent: String?,
    current: Boolean,
    action: @Composable () -> Unit,
) {
    val locale = LocalAppLocale.current
    val browser = userAgent?.takeIf { client == SessionClient.WEB }?.let { browserOnSystem(it, locale) }
    Row(
        Modifier.fillMaxWidth().padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            clientIcon(client),
            contentDescription = null,
            tint = if (current) {
                MaterialTheme.colorScheme.primary
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.size(IconSize.Large),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    browser ?: deviceClientLabel(client, locale),
                    style = MaterialTheme.typography.bodyLarge,
                )
                if (current) {
                    Spacer(Modifier.width(8.dp))
                    StatusPill(t("settings.devicesThisDevice"), PillTone.Neutral)
                }
            }
            if (location != null) {
                Text(
                    location,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (!current) {
                val activity = timedText { time ->
                    t("settings.devicesLastActive", "when" to time(lastActiveAt))
                }
                Text(
                    activity.visible,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.spokenAs(activity),
                )
            }
        }
        Spacer(Modifier.width(4.dp))
        action()
    }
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
