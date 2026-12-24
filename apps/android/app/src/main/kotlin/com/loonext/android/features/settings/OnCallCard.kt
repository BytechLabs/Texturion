package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.common.OutlinedButton
import com.loonext.android.ui.common.PickerOption
import com.loonext.android.ui.common.SearchablePicker
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.OnCallShift
import com.loonext.android.core.model.OnCallShiftBody
import com.loonext.android.core.oncall.OnCall
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.userMessage
import java.text.SimpleDateFormat
import com.loonext.android.core.time.TimestampFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * #244 — who is holding the phone tonight.
 *
 * Design notes, and the principles behind them:
 *
 * - **The empty state is the default, and it states the CONSEQUENCE.** Every
 *   existing workspace has no rota, so a blank card would read as a gap
 *   somebody forgot to fill. What an owner needs to know is what "nobody on
 *   call" costs them — everyone gets woken. *Applying: Loss Aversion — frame
 *   the choice around what the crew is currently losing, their nights.*
 * - **Three presets, not a datetime builder.** The real decision is "Dana has
 *   tonight". *Applying: Chunking & Smart Defaults.*
 * - **The escalation promise is on the card.** Putting one person on call is
 *   only a good decision if the owner knows what happens when that person
 *   sleeps through it.
 * - **Ending a shift takes one tap and no confirmation.** It is instantly
 *   reversible and it FAILS SAFE — with nobody on call everyone is woken,
 *   which is the pre-#244 behaviour. *Applying: Ethical Friction, on the
 *   irreversible edge only, and this edge is the opposite of that.*
 *
 * Mirrors the web card; `OnCallCopyTest` keeps the sentences identical.
 */
@Composable
fun OnCallCard(scope: SettingsScope) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    // Read here because `nameOf` and the confirmations below run outside
    // composition — a shift is created from a coroutine, not from a redraw.
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()

    var loaded by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var shifts by remember { mutableStateOf<List<OnCallShift>>(emptyList()) }
    var roster by remember { mutableStateOf<List<Member>>(emptyList()) }
    var chosen by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    suspend fun reload() {
        try {
            shifts = scope.repo.onCallShifts(scope.companyId).data
            loaded = true
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            loadError = cause.userMessage(locale)
        }
    }

    LaunchedEffect(scope.companyId) {
        runCatching { scope.repo.members(scope.companyId) }
            .onSuccess { roster = it.data }
        reload()
    }

    fun nameOf(userId: String): String =
        roster.firstOrNull { it.user_id == userId }?.display_name
            ?: AppStrings.translate(locale, "settingsMore.someone")

    val now = System.currentTimeMillis()
    val live = shifts.firstOrNull {
        parseIso(it.starts_at) <= now && parseIso(it.ends_at) > now
    }
    val upcoming = shifts.filter { it !== live }
    val alone = roster.size == 1

    fun put(preset: String) {
        val target = chosen ?: roster.firstOrNull()?.user_id ?: return
        if (busy) return
        busy = true
        coroutines.launch {
            try {
                // getOffset(instant), NOT rawOffset. `rawOffset` is the
                // zone's standard offset and ignores daylight saving, so all
                // summer it would put every shift out by an hour — a "6pm"
                // window that starts at 5pm, silently, and only for half the
                // year.
                val at = Date()
                val offset = TimeZone.getDefault().getOffset(at.time) / 60_000
                val window = OnCall.window(preset, at, offset)
                scope.repo.createOnCallShift(
                    scope.companyId,
                    OnCallShiftBody(
                        user_id = target,
                        starts_at = window.startsAt,
                        ends_at = window.endsAt,
                    ),
                )
                reload()
                scope.showMessage(
                    AppStrings.translate(
                        locale,
                        "settingsMore.onCallNowOn",
                        mapOf("name" to nameOf(target)),
                    ),
                )
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                busy = false
            }
        }
    }

    fun end(id: String) {
        if (busy) return
        busy = true
        coroutines.launch {
            try {
                scope.repo.endOnCallShift(scope.companyId, id)
                reload()
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                busy = false
            }
        }
    }

    SettingsCard(
        title = t("settingsMore.onCallTitle"),
        anchor = "on-call",
        description = if (alone) null else t(OnCall.ESCALATION_KEY),
    ) {
        val failure = loadError
        when {
            !loaded && failure != null ->
                LoadError(
                    failure,
                    onRetry = {
                        loadError = null
                        coroutines.launch { reload() }
                    },
                    variant = LoadErrorVariant.Inline,
                )

            !loaded ->
                Text(
                    t("settingsMore.onCallChecking"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

            live != null ->
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        OnCall.line(nameOf(live.user_id), until(live.ends_at), locale),
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.weight(1f),
                    )
                    if (canEdit) {
                        TextButton(onClick = { end(live.id) }, enabled = !busy) {
                            Text(t("settingsMore.onCallEndShift"))
                        }
                    }
                }

            // Not "no shifts". The sentence says what the current state costs.
            else ->
                Text(
                    t(if (alone) "settingsMore.onCallAlone" else OnCall.NOBODY_KEY),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
        }

        if (upcoming.isNotEmpty()) {
            HorizontalDivider(
                Modifier.padding(vertical = 8.dp),
                color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
            )
            for (shift in upcoming) {
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        t(
                            "settingsMore.onCallUpcoming",
                            "name" to nameOf(shift.user_id),
                            "start" to until(shift.starts_at),
                            "end" to until(shift.ends_at),
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f),
                    )
                    if (canEdit) {
                        TextButton(onClick = { end(shift.id) }, enabled = !busy) {
                            Text(t("settingsMore.remove"))
                        }
                    }
                }
            }
        }

        if (!canEdit) {
            Text(
                t(OnCall.READ_ONLY_KEY),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp),
            )
            return@SettingsCard
        }
        if (alone) return@SettingsCard

        HorizontalDivider(
            Modifier.padding(vertical = 10.dp),
            color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
        )
        Text(
            t("settingsMore.onCallPut"),
            style = MaterialTheme.typography.labelMedium,
            modifier = Modifier.padding(bottom = 6.dp),
        )
        SearchablePicker(
            options = roster.map { PickerOption(it.user_id, it.display_name) },
            selected = chosen ?: roster.firstOrNull()?.user_id,
            enabled = roster.isNotEmpty(),
            onSelect = { chosen = it },
        )
        for (preset in OnCall.presets(locale)) {
            OutlinedButton(
                onClick = { put(preset.key) },
                enabled = !busy && roster.isNotEmpty(),
                shape = MaterialTheme.shapes.medium,
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
            ) {
                Column(Modifier.fillMaxWidth()) {
                    Text(preset.label)
                    Text(
                        preset.detail,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

private fun parseIso(value: String): Long =
    runCatching {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }.parse(value.substring(0, 19))?.time ?: 0L
    }.getOrDefault(0L)

/** "Sat 8:00 AM" — the crew's own clock, because that is when they wake up. */
private fun until(iso: String): String =
    TimestampFormat.label(iso, TimestampFormat.Style.LONG)
