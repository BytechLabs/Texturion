package com.loonext.android.features.settings

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.OnCallShift
import com.loonext.android.core.model.OnCallShiftBody
import com.loonext.android.core.model.hasTeammates
import com.loonext.android.core.model.workers
import com.loonext.android.core.oncall.OnCall
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * #244: who is holding the phone tonight. Mirrors the web card.
 *
 * - With nobody on call, the card says what that means under the workspace's own
 *   after-hours setting.
 * - Three presets instead of start and end times. "Dana has tonight" is the
 *   decision, and a form does not get filled in from a van.
 * - What being on call does is said where the person is chosen.
 * - A shift is a row, and pressing it ends it. The question only says which one:
 *   ending one fails safe. Shifts that have not started are under "Coming up".
 */
@Composable
fun OnCallCard(scope: SettingsScope, company: CompanyView) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    // Read here because the failures below are written from a coroutine.
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    val saves = rememberSaves(scope.graph)

    var loaded by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var shifts by remember { mutableStateOf<List<OnCallShift>>(emptyList()) }
    var members by remember { mutableStateOf<List<Member>>(emptyList()) }
    var isAdding by remember { mutableStateOf(false) }
    var ending by remember { mutableStateOf<OnCallShift?>(null) }
    var busy by remember { mutableStateOf(false) }
    var endError by remember { mutableStateOf<String?>(null) }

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
            .onSuccess { members = it.data }
        reload()
    }

    val workers = members.workers()
    val alone = !members.hasTeammates
    val hasHours = hasBusinessHours(company.business_hours)

    fun isLive(shift: OnCallShift): Boolean {
        val now = System.currentTimeMillis()
        return parseIso(shift.starts_at) <= now && parseIso(shift.ends_at) > now
    }

    fun lineOf(shift: OnCallShift): String {
        val name = members.firstOrNull { it.user_id == shift.user_id }?.display_name
            ?: AppStrings.translate(locale, "settingsMore.someone")
        if (isLive(shift)) return OnCall.line(name, shiftTime(shift.ends_at), locale)
        return AppStrings.translate(
            locale,
            "settingsMore.onCallUpcoming",
            mapOf("name" to name, "start" to shiftTime(shift.starts_at), "end" to shiftTime(shift.ends_at)),
        )
    }

    fun end(shift: OnCallShift) {
        busy = true
        endError = null
        saves.launch {
            try {
                scope.repo.endOnCallShift(scope.companyId, shift.id)
                ending = null
                reload()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale)) { endError = it }
            } finally {
                busy = false
            }
        }
    }

    SettingsCard(title = t("settingsMore.onCallTitle"), anchor = "on-call") {
        if (!loaded) {
            val failure = loadError
            if (failure == null) {
                ReadOnlyLine(t("settingsMore.onCallChecking"))
            } else {
                LoadError(
                    failure,
                    onRetry = {
                        loadError = null
                        coroutines.launch { reload() }
                    },
                    variant = LoadErrorVariant.Inline,
                )
            }
            return@SettingsCard
        }

        val (live, later) = shifts.partition(::isLive)
        if (live.isEmpty()) {
            ReadOnlyLine(t(OnCall.nobodyKey(alone, hasHours, company.after_hours_calls)))
        }
        ShiftRows(live, ::lineOf, onOpen = if (canEdit) ({ ending = it }) else null)
        if (later.isNotEmpty()) {
            Text(
                t("settingsMore.onCallLater"),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 12.dp).semantics { heading() },
            )
            ShiftRows(later, ::lineOf, onOpen = if (canEdit) ({ ending = it }) else null)
        }

        if (!canEdit) {
            ReadOnlyLine(t(OnCall.READ_ONLY_KEY), Modifier.padding(top = 8.dp))
        } else if (!alone && workers.isNotEmpty()) {
            SecondaryButton(onClick = { isAdding = true }, modifier = Modifier.padding(top = 10.dp)) {
                Text(t("settingsMore.onCallPut"))
            }
        }
    }

    if (isAdding) {
        PutOnCallSheet(
            scope,
            workers,
            rings = t(OnCall.ringsKey(hasHours, company.after_hours_calls)),
            onPut = ::reload,
            onDismiss = { isAdding = false },
        )
    }
    ending?.let { shift ->
        val endWords = t(
            if (isLive(shift)) "settingsMore.onCallEndShift" else "settingsMore.onCallRemoveShift",
        )
        ConfirmDialog(
            title = endWords,
            body = lineOf(shift),
            confirmLabel = endWords,
            dismissLabel = t("settingsMore.keepIt"),
            pending = busy,
            error = endError,
            onConfirm = { end(shift) },
            onDismiss = {
                ending = null
                endError = null
            },
        )
    }
}

@Composable
private fun ShiftRows(
    shifts: List<OnCallShift>,
    lineOf: (OnCallShift) -> String,
    onOpen: ((OnCallShift) -> Unit)?,
) {
    shifts.forEachIndexed { index, shift ->
        if (index > 0) RowDivider()
        ItemRow(lineOf(shift), onOpen = onOpen?.let { { it(shift) } })
    }
}

/** Who, and for how long. */
@Composable
private fun PutOnCallSheet(
    scope: SettingsScope,
    /** Only those who answer customers: a call rings nobody else. */
    people: List<Member>,
    /** What being on call does under the workspace's own after-hours setting. */
    rings: String,
    onPut: suspend () -> Unit,
    onDismiss: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val saves = rememberSaves(scope.graph)
    val presets = OnCall.presets(locale)
    var person by remember { mutableStateOf(people.first()) }
    var preset by remember { mutableStateOf(presets.first().key) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun put() {
        busy = true
        error = null
        saves.launch {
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
                        user_id = person.user_id,
                        starts_at = window.startsAt,
                        ends_at = window.endsAt,
                    ),
                )
                onPut()
                scope.showMessage(
                    AppStrings.translate(
                        locale,
                        "settingsMore.onCallNowOn",
                        mapOf("name" to person.display_name),
                    ),
                )
                onDismiss()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale)) { error = it }
            } finally {
                busy = false
            }
        }
    }

    SettingSheet(
        t("settingsMore.onCallPut"),
        body = plain(rings),
        onDismiss = onDismiss,
    ) {
        SelectField(
            options = people.map { SelectOption(it, it.display_name) },
            selected = person,
            enabled = !busy,
            label = t("settingsMore.onCallWho"),
            fillWidth = true,
            onSelect = { person = it },
        )
        ChoiceCards(
            choices = presets.map { Choice(it.key, it.label, it.detail) },
            selected = preset,
            enabled = !busy,
            onSelect = { preset = it },
            modifier = Modifier.padding(vertical = 12.dp),
        )
        InlineError(error)
        Button(onClick = ::put, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text(t("settingsMore.onCallPutConfirm"))
        }
    }
}

private fun parseIso(value: String): Long =
    runCatching {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }.parse(value.substring(0, 19))?.time ?: 0L
    }.getOrDefault(0L)

/** "Sat 8 AM", on the crew's own clock, because that is when they wake up. */
private fun shiftTime(iso: String): String =
    TimestampFormat.label(iso, TimestampFormat.Style.SCHEDULE)
