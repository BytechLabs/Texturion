package com.loonext.android.features.notifications

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.NotificationPrefs
import com.loonext.android.core.oncall.OnCallSilence
import com.loonext.android.features.settings.LabeledSwitchRow
import com.loonext.android.features.settings.PillTone
import com.loonext.android.features.settings.SettingRow
import com.loonext.android.features.settings.SettingsCard
import com.loonext.android.features.settings.SettingsScope
import com.loonext.android.features.settings.StatusPill
import com.loonext.android.push.PushPrefs
import com.loonext.android.push.PushRegistrar
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Whether this phone itself may show notifications. */
internal enum class PhonePushState {
    On,

    /** Never asked, so Android's own question can still be shown. */
    Off,

    /** Refused: only the phone's settings can undo it. */
    Blocked,

    /** This build has no push service set up. */
    Unavailable,
}

/**
 * One person's notification settings: how we reach them, and when push arrives.
 * GET/PUT /v1/notification-prefs, shown at once and put back when a save fails.
 */
@Composable
fun NotificationPrefsCards(scope: SettingsScope) {
    val companyId = scope.companyId
    val repo = remember(scope.graph) { NotificationsFeedRepository(scope.graph.api) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    var state by remember(companyId) {
        mutableStateOf<LoadState<NotificationPrefs>>(LoadState.Loading)
    }
    var retryKey by remember(companyId) { mutableIntStateOf(0) }
    // #538: customers' urgent texts go to whoever is on call. Switching off then
    // means nobody hears them, so that one case asks first. A failed read counts
    // as not on call, and the switches work as usual.
    var onCall by remember(companyId) { mutableStateOf(false) }
    var silencing by remember(companyId) { mutableStateOf<TurningOff?>(null) }

    fun confirmOff(channel: String, turnOff: () -> Unit) {
        if (onCall) silencing = TurningOff(channel, turnOff) else turnOff()
    }

    LaunchedEffect(companyId, retryKey) {
        state = try {
            LoadState.Ready(repo.prefs(companyId))
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    LaunchedEffect(companyId) {
        onCall = try {
            OnCallSilence.isOnCallNow(
                scope.repo.onCallShifts(companyId).data.map {
                    OnCallSilence.Shift(it.user_id, it.starts_at, it.ends_at)
                },
                scope.me.user_id,
                System.currentTimeMillis(),
            )
        } catch (_: Exception) {
            false
        }
    }

    // Saves run one after another, so a slow answer never lands on a newer choice.
    val saving = remember(companyId) { Mutex() }
    var saveCount by remember(companyId) { mutableIntStateOf(0) }

    fun save(next: NotificationPrefs, previous: NotificationPrefs) {
        state = LoadState.Ready(next)
        val thisSave = ++saveCount
        coroutines.launch {
            saving.withLock {
                val saved = try {
                    repo.updatePrefs(companyId, next)
                } catch (cause: Exception) {
                    scope.showMessage(cause.userMessage(locale))
                    previous
                }
                if (thisSave == saveCount) state = LoadState.Ready(saved)
            }
        }
    }

    when (val current = state) {
        is LoadState.Loading -> Box(
            Modifier
                .fillMaxWidth()
                .padding(vertical = 24.dp),
            contentAlignment = Alignment.Center,
        ) { LoadingIndicator() }

        is LoadState.Failed -> LoadError(
            current.message,
            onRetry = {
                state = LoadState.Loading
                retryKey++
            },
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
            variant = LoadErrorVariant.Inline,
        )

        is LoadState.Ready -> {
            val prefs = current.value
            val phone = rememberPhonePush(scope, prefs.push_enabled)
            SettingsCard(
                title = t("contactsTasks.notifCardTitle"),
                anchor = "notification-types",
            ) {
                PushSetting(
                    enabled = prefs.push_enabled,
                    phone = phone.state,
                    onEnable = { save(prefs.copy(push_enabled = true), prefs) },
                    onTurnOnHere = phone.askOrOpenSettings,
                    onTurnOffHere = { confirmOff("push", phone.askOrOpenSettings) },
                )
                RowDivider(Modifier.padding(vertical = 4.dp))
                PushTimingRows(
                    prefs,
                    onSave = { save(it, prefs) },
                    onNever = {
                        confirmOff("push") { save(prefs.copy(push_enabled = false), prefs) }
                    },
                )
                RowDivider(Modifier.padding(vertical = 4.dp))
                val keepsBillingEmails =
                    !prefs.email_enabled && (scope.role == "owner" || scope.role == "admin")
                LabeledSwitchRow(
                    label = t("contactsTasks.notifEmailTitle"),
                    supporting = t(
                        if (keepsBillingEmails) {
                            "contactsTasks.notifEmailOffSupporting"
                        } else {
                            "contactsTasks.notifEmailSupporting"
                        },
                    ),
                    checked = prefs.email_enabled,
                    onCheckedChange = { on ->
                        if (on) save(prefs.copy(email_enabled = true), prefs)
                        else confirmOff("email") { save(prefs.copy(email_enabled = false), prefs) }
                    },
                )
            }

            silencing?.let { asked ->
                ConfirmDialog(
                    title = t("contactsTasks.notifOnCallTitle"),
                    body = OnCallSilence.warning(true, true, asked.channel, locale) ?: "",
                    confirmLabel = t(OnCallSilence.CONFIRM_KEY),
                    onConfirm = {
                        silencing = null
                        asked.turnOff()
                    },
                    onDismiss = { silencing = null },
                    dismissLabel = t(OnCallSilence.CANCEL_KEY),
                )
            }
        }
    }
}

/**
 * Notifications on this phone: one switch that is on only while they arrive here. Where they
 * can't, what is wrong and how to allow it take the switch's place. Turning them off here is
 * done in the phone's own settings, and on all of somebody's devices under "When they arrive".
 * The web twin is `apps/web/src/components/notifications/push-setting.tsx`.
 */
@Composable
internal fun PushSetting(
    /** Push belongs to the person: while it is off, no device gets any. */
    enabled: Boolean,
    phone: PhonePushState,
    onEnable: () -> Unit,
    onTurnOnHere: () -> Unit,
    onTurnOffHere: () -> Unit,
) {
    val label = t("contactsTasks.notifPushTitle")
    when {
        enabled && phone == PhonePushState.Unavailable ->
            SettingRow(label, hint = t("contactsTasks.notifPushUnavailable"))
        enabled && phone == PhonePushState.Blocked -> SettingRow(
            label = label,
            hint = t("contactsTasks.notifDeviceBlockedBody"),
            control = {
                StatusPill(
                    t("contactsTasks.notifDeviceBlocked"),
                    PillTone.Warn,
                    icon = Icons.Outlined.WarningAmber,
                )
            },
        ) {
            SecondaryButton(onClick = onTurnOnHere, modifier = Modifier.padding(top = 8.dp)) {
                Text(t("contactsTasks.notifOpenSettings"))
            }
        }
        else -> LabeledSwitchRow(
            label = label,
            supporting = t("contactsTasks.notifPushSupporting"),
            checked = enabled && phone == PhonePushState.On,
            onCheckedChange = { on ->
                if (on && !enabled) onEnable()
                if (on && phone == PhonePushState.Off) onTurnOnHere()
                if (!on) onTurnOffHere()
            },
        )
    }
}

private class PhonePush(val state: PhonePushState, val askOrOpenSettings: () -> Unit)

/** What somebody on call is about to stop hearing on. */
private class TurningOff(val channel: String, val turnOff: () -> Unit)

/**
 * This phone's own permission, read again on every return from Android's
 * question or its settings. While it is on, the phone's push token is sent
 * again, because the server drops tokens that stopped working (#143).
 */
@Composable
private fun rememberPhonePush(scope: SettingsScope, pushEnabled: Boolean): PhonePush {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    val registrar = remember(scope.graph) {
        PushRegistrar(context.applicationContext, scope.graph.api)
    }
    var reads by remember { mutableIntStateOf(0) }
    LifecycleResumeEffect(Unit) {
        reads++
        onPauseOrDispose { }
    }
    val state = remember(reads) { phonePushState(context) }

    val askAndroid = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        PushPrefs.setPermissionRequested(context)
        reads++
        if (granted) coroutines.launch { registrar.register(scope.companyId) }
    }

    LaunchedEffect(state, pushEnabled, scope.companyId) {
        if (state == PhonePushState.On && pushEnabled) registrar.register(scope.companyId)
    }

    return PhonePush(state) {
        if (state == PhonePushState.Off && Build.VERSION.SDK_INT >= 33) {
            askAndroid.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        } else {
            openNotificationSettings(context)
        }
    }
}

private fun phonePushState(context: Context): PhonePushState {
    if (!PushRegistrar.isFirebaseAvailable(context)) return PhonePushState.Unavailable
    if (NotificationManagerCompat.from(context).areNotificationsEnabled()) {
        return PhonePushState.On
    }
    if (Build.VERSION.SDK_INT < 33) {
        // Pre-13: off means someone flipped the system switch — settings only.
        return PhonePushState.Blocked
    }
    val activity = context.findActivity()
    val canPromptAgain = activity?.let {
        ActivityCompat.shouldShowRequestPermissionRationale(
            it,
            android.Manifest.permission.POST_NOTIFICATIONS,
        )
    } ?: false
    // Never asked (or the system says a prompt would still show) = Off with a
    // real 'Turn on'; asked and permanently denied = Blocked with recovery.
    return if (!PushPrefs.permissionRequested(context) || canPromptAgain) {
        PhonePushState.Off
    } else {
        PhonePushState.Blocked
    }
}

private fun openNotificationSettings(context: Context) {
    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
