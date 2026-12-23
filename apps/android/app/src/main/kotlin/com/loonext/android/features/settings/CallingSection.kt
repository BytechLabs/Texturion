package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.PaperIconButton
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.TextButton
import kotlinx.serialization.json.JsonObject
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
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
import com.loonext.android.features.compose.usSendApproved
import com.loonext.android.features.compose.usTextingOff
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.Usage
import com.loonext.android.ui.common.rememberDebouncedTextSave
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.Locale

/**
 * The default missed-call text-back, which the message box starts from.
 *
 * THE CATALOGUE ENTRY IS THE SENT MESSAGE, not a description of it. Both
 * languages are copied character for character out of
 * `packages/shared/src/locale.ts` (`EN_COPY.missedCallTextBack` /
 * `FR_CA_COPY.missedCallTextBack`), which is what the SERVER actually puts on
 * the wire — so the French reads without accents and inside GSM-7, exactly as
 * the text a customer receives does. A prettier French here would be a preview
 * of a message this product never sends, which is worse than no preview.
 *
 * `{business_name}` is a merge field the send path fills in, not a catalogue
 * token: an unknown token survives interpolation untouched, which is why the
 * box can show it and the preview can substitute it.
 */
private const val MCTB_DEFAULT_KEY = "settings.textBackDefault"

/** Call-screening values PATCH /v1/company accepts. */
private object CallScreening {
    const val OFF = "off"
    const val FLAG = "flag"
    const val DIVERT = "divert"
}

/** All live numbers are text-enabled landlines — in-app calling won't apply. */
private fun onlyHostedNumbers(company: CompanyView): Boolean {
    val live = company.numbers.filter { it.status != NumberStatus.RELEASED }
    return live.isNotEmpty() && live.all { it.source == "hosted" }
}

/**
 * Calling (#157): missed-call text-back, voicemail greeting, carrier call
 * screening, and caller ID — the D36..D43 voice surface, role-gated to O/A.
 */
@Composable
fun CallingSection(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    Text(
        t("settings.emergencyCallingDisclosure"),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp),
    )
    if (onlyHostedNumbers(company)) {
        Text(
            t("settings.callingHostedOnly"),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp),
        )
    }
    var recordings by remember { mutableStateOf(emptyList<VoicemailGreeting>()) }
    LaunchedEffect(scope.companyId) {
        recordings = try {
            scope.repo.voicemailGreetings(scope.companyId)
        } catch (_: Exception) {
            // Both cards still work without the list: they offer to record.
            emptyList()
        }
    }
    // Recording or deleting one also changes which greeting the workspace plays.
    suspend fun reloadGreetings() {
        recordings = scope.repo.voicemailGreetings(scope.companyId)
        onCompanyUpdated(scope.repo.company(scope.companyId))
    }

    TextBackCard(scope, company, onCompanyUpdated)
    VoicemailCard(scope, company, recordings, ::reloadGreetings, onCompanyUpdated)
    // #278: how they ring first, then the exception — "this is how a call
    // reaches you… except after hours" reads in that order.
    RingCard(scope, company, onCompanyUpdated)
    CallDeviceSettingsCard()
    // #278: after the voicemail cards, before screening — it is a routing
    // decision about the SAME calls those describe, so it reads as a qualifier
    // on them rather than a new subject.
    AfterHoursCard(scope, company, recordings, ::reloadGreetings, onCompanyUpdated)
    ScreeningCard(scope, company, onCompanyUpdated)
    CallerIdCard(scope, company, onCompanyUpdated)
    MinutesFooter(scope)
}

@Composable
private fun TextBackCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    // #228: every save on this card reports its failure from a coroutine, where
    // there is no composition left to read the reader's language out of.
    val locale = LocalAppLocale.current
    var enabled by remember(company.mctb_enabled) { mutableStateOf(company.mctb_enabled) }
    val defaultText = defaultMessage(
        company.locale,
        MCTB_DEFAULT_KEY,
        company.mctb_message,
        company.mctb_effective_message,
    )
    var message by remember(scope.companyId) {
        mutableStateOf(company.mctb_message ?: defaultText)
    }
    var error by remember { mutableStateOf<String?>(null) }
    // #192 autosave: null = idle, false = saving, true = saved.
    var savedState by remember { mutableStateOf<Boolean?>(null) }
    val coroutines = rememberCoroutineScope()

    // The server sends this with NO contact name (a missed call is usually a
    // brand-new caller) — the preview drops {first_name} exactly as the wire does.
    val preview = applyMergeFields(
        text = customMessage(message, defaultText) ?: defaultText,
        contactName = null,
        businessName = company.name,
    )

    // Saved as "" while the default is in effect, whatever the box shows.
    val autosave = rememberDebouncedTextSave(
        scope.companyId,
        scope.graph.appScope,
        company.mctb_message.orEmpty(),
    ) { value ->
        savedState = false
        try {
            val body = buildJsonObject {
                if (value.isEmpty()) put("mctb_message", JsonNull)
                else put("mctb_message", value)
            }
            val updated = scope.repo.updateCompany(scope.companyId, body)
            error = null
            savedState = true
            onCompanyUpdated(updated)
            true
        } catch (cause: Exception) {
            savedState = null
            error = cause.userMessage(locale)
            false
        }
    }
    LaunchedEffect(company.mctb_message, autosave) {
        val serverValue = company.mctb_message.orEmpty()
        val accepted = autosave.acceptServerValue(serverValue)
        // A box the owner has just cleared stays clear until they leave it.
        if (accepted && serverValue != customMessage(message, defaultText).orEmpty()) {
            message = serverValue.ifEmpty { defaultText }
        }
    }

    SettingsCard(
        anchor = "missed-call-text-back",
        title = t("settings.textBackTitle"),
        description = t("settings.textBackIntro"),
    ) {
        LabeledSwitchRow(
            label = t("settings.textBackSwitch"),
            supporting = t("settings.textBackSwitchHelp"),
            checked = enabled,
            onCheckedChange = { next ->
                // The toggle alone decides WHETHER the text-back fires; a
                // blank message means the default ships. Flip is optimistic,
                // reverted with the cause if the PATCH fails.
                if (!next) autosave.flush()
                enabled = next
                error = null
                coroutines.launch {
                    try {
                        val body = buildJsonObject { put("mctb_enabled", next) }
                        onCompanyUpdated(scope.repo.updateCompany(scope.companyId, body))
                    } catch (cause: Exception) {
                        enabled = !next
                        error = cause.userMessage(locale)
                    }
                }
            },
            enabled = canEdit,
        )
        // The send gates refuse a US destination until the campaign is
        // approved, and the text-back is skipped without a trace when they do.
        // A caller who is never texted back is the whole point of the feature.
        if (enabled && !usSendApproved(company)) {
            ReachNote(
                if (usTextingOff(company)) {
                    t("settings.textBackUsTextingOff")
                } else {
                    t("settings.textBackUsPending")
                },
            )
        }
        if (enabled) {
            if (canEdit) {
                AutoMessageField(
                    value = message,
                    defaultText = defaultText,
                    maxLength = 1000,
                    enabled = true,
                    onChange = {
                        message = it
                        savedState = null
                        autosave.schedule(customMessage(it, defaultText).orEmpty())
                    },
                    hint = t("settings.textBackHint"),
                    status = when (savedState) {
                        false -> t("common.saving")
                        true -> t("common.saved")
                        null -> null
                    },
                    onLeave = autosave::flush,
                )
            }
            if (!canEdit || preview != message.trim()) {
                PreviewBubble(label = t("settings.textBackPreviewLabel"), text = preview)
            }
        }
        InlineError(error)
        if (!canEdit) {
            Spacer(Modifier.height(4.dp))
            ReadOnlyLine(t("settings.textBackReadOnly"))
        }
    }
}

@Composable
private fun VoicemailCard(
    scope: SettingsScope,
    company: CompanyView,
    recordings: List<VoicemailGreeting>,
    reloadGreetings: suspend () -> Unit,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    // #228: every save on this card reports its failure from a coroutine, where
    // there is no composition left to read the reader's language out of.
    val locale = LocalAppLocale.current
    val defaultText = defaultVoicemailGreeting(company.name, company.locale)
    val saved = company.voicemail_greeting ?: defaultText
    val readsAloud = company.voicemail_greeting_id == null
    val playing = recordings.firstOrNull { it.id == company.voicemail_greeting_id }
    var greeting by remember(saved) { mutableStateOf(saved) }
    var saving by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf<VoicemailGreeting?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()

    val dirty = customMessage(greeting, defaultText) != customMessage(saved, defaultText)

    val greetingSaved = t("settings.voicemailSaved")
    val greetingDeleted = t("settingsMore.deletedToast")

    fun attempt(done: String, action: suspend () -> Unit) {
        error = null
        saving = true
        coroutines.launch {
            try {
                action()
                scope.showMessage(done)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    fun save(field: String, value: String?) = attempt(greetingSaved) {
        val body = buildJsonObject { put(field, value) }
        onCompanyUpdated(scope.repo.updateCompany(scope.companyId, body))
    }

    SettingsCard(
        anchor = "voicemail",
        title = t("settings.voicemailTitle"),
        description = t("settings.voicemailIntro"),
    ) {
        if (recordings.isNotEmpty()) {
            Text(t("settings.voicemailPreviewLabel"), style = MaterialTheme.typography.labelLarge)
            Row(verticalAlignment = Alignment.CenterVertically) {
                SelectField<String?>(
                    options = listOf(
                        SelectOption<String?>(null, t("settingsMore.writtenGreeting")),
                    ) + recordings.map {
                        SelectOption<String?>(it.id, "${it.name} (${formatGreetingDuration(it.duration_ms)})")
                    },
                    selected = company.voicemail_greeting_id,
                    onSelect = { save("voicemail_greeting_id", it) },
                    modifier = Modifier.weight(1f),
                    enabled = canEdit && !saving,
                    label = t("settings.voicemailPreviewLabel"),
                    fillWidth = true,
                )
                if (playing != null && canEdit) {
                    PaperIconButton(
                        icon = Icons.Outlined.Delete,
                        contentDescription = t("settingsMore.deleteGreeting", "name" to playing.name),
                        onClick = { deleting = playing },
                        modifier = Modifier.padding(start = 8.dp),
                        enabled = !saving,
                    )
                }
            }
        }
        if (readsAloud) {
            if (canEdit) {
                AutoMessageField(
                    value = greeting,
                    defaultText = defaultText,
                    maxLength = 500,
                    enabled = !saving,
                    onChange = { greeting = it },
                    hint = if (recordings.isEmpty()) t("settings.voicemailReadAloud") else null,
                )
            } else {
                PreviewBubble(label = t("settings.voicemailPreviewLabel"), text = saved)
            }
        }
        InlineError(error)
        if (canEdit) {
            if (dirty && readsAloud) {
                Button(
                    onClick = { save("voicemail_greeting", customMessage(greeting, defaultText)) },
                    enabled = !saving,
                    modifier = Modifier.padding(top = 10.dp),
                ) { Text(if (saving) t("common.saving") else t("settings.voicemailSaveAction")) }
            }
            GreetingRecorderControls(scope, GreetingUse.VOICEMAIL, recordings, reloadGreetings)
        } else {
            Spacer(Modifier.height(4.dp))
            ReadOnlyLine(t("settings.voicemailReadOnly"))
        }
    }

    deleting?.let { recording ->
        ConfirmDialog(
            title = t("settingsMore.deleteGreetingTitle", "name" to recording.name),
            body = t("settingsMore.deleteGreetingBody"),
            confirmLabel = t("common.delete"),
            onConfirm = {
                deleting = null
                attempt(greetingDeleted) {
                    scope.repo.deleteGreeting(scope.companyId, recording.id)
                    reloadGreetings()
                }
            },
            onDismiss = { deleting = null },
            dismissLabel = t("settingsMore.keepIt"),
        )
    }
}

/**
 * #228: the choice carries KEYS, not sentences.
 *
 * This list is a top-level `val`, so it is built once at class-init — long
 * before any composition and with no reader's locale anywhere near it. Holding
 * English here and translating at the radio row is the only shape that can say
 * the right thing to both readers; the alternative is a list rebuilt per
 * recomposition, which is worse for a reason that has nothing to do with words.
 */
private data class ScreeningChoice(
    val value: String,
    val labelKey: String,
    /** Null for the option whose label is the whole explanation. */
    val detailKey: String?,
)

private val SCREENING_CHOICES = listOf(
    ScreeningChoice(CallScreening.OFF, "settings.screeningOff", null),
    ScreeningChoice(
        CallScreening.FLAG,
        "settings.screeningFlag",
        "settings.screeningFlagDetail",
    ),
    ScreeningChoice(
        CallScreening.DIVERT,
        "settings.screeningDivert",
        "settings.screeningDivertDetail",
    ),
)

@Composable
private fun ScreeningCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    // #228: every save on this card reports its failure from a coroutine, where
    // there is no composition left to read the reader's language out of.
    val locale = LocalAppLocale.current
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()

    val screeningUpdated = t("settings.screeningUpdated")

    SettingsCard(
        anchor = "call-screening",
        title = t("settings.screeningTitle"),
        description = t("settings.screeningIntro"),
    ) {
        ChoiceCards(
            choices = SCREENING_CHOICES.map { choice ->
                Choice(choice.value, t(choice.labelKey), choice.detailKey?.let { key -> t(key) })
            },
            selected = company.call_screening,
            enabled = canEdit && !saving,
            onSelect = { value ->
                error = null
                saving = true
                coroutines.launch {
                    try {
                        val updated = scope.repo.updateCompany(
                            scope.companyId,
                            buildJsonObject {
                                put("call_screening", value)
                            },
                        )
                        onCompanyUpdated(updated)
                        scope.showMessage(screeningUpdated)
                    } catch (cause: Exception) {
                        error = cause.userMessage(locale)
                    } finally {
                        saving = false
                    }
                }

            },
        )
        InlineError(error)
        if (!canEdit) {
            Spacer(Modifier.height(4.dp))
            ReadOnlyLine(t("settings.screeningReadOnly"))
        }
        SettingChoiceNote(
            scope,
            "call_screening",
            JsonPrimitive(company.call_screening),
            t("settings.screeningFlag"),
        )
        CallEffectNote(scope, "screened")
    }
}

/**
 * #278 — how the phones ring, and for how long.
 *
 * Hand-port of `apps/web/src/components/settings/ring-card.tsx`, keeping the
 * two readings that make the controls legible together:
 *
 * - **Seconds are shown as rings.** Nobody has an intuition for "30 seconds of
 *   ringing"; everybody has one for "about five rings".
 * - **A short window with "one at a time" says who never rings.** That pairing
 *   is a rota which silently excludes half a crew, and nothing else on the
 *   screen would ever say so.
 */
@Composable
private fun RingCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    // #228: every save on this card reports its failure from a coroutine, where
    // there is no composition left to read the reader's language out of.
    val locale = LocalAppLocale.current
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()

    fun save(patch: JsonObject, message: String) {
        error = null
        saving = true
        coroutines.launch {
            try {
                onCompanyUpdated(scope.repo.updateCompany(scope.companyId, patch))
                scope.showMessage(message)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    val ringingUpdated = t("settings.ringUpdated")
    val ringLengthUpdated = t("settings.ringLengthUpdated")

    SettingsCard(
        anchor = "phone-ringing",
        title = t("settings.ringTitle"),
        description = t("settings.ringIntro"),
    ) {
        ChoiceCards(
            choices = RING_CHOICES.map { choice ->
                Choice(choice.value, t(choice.labelKey), t(choice.detailKey))
            },
            selected = company.ring_strategy,
            enabled = canEdit && !saving,
            onSelect = { value ->
                save(
                    buildJsonObject { put("ring_strategy", value) },
                    ringingUpdated,
                )

            },
        )

        Row(
            Modifier.fillMaxWidth().padding(top = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(t("settings.ringHowLong"), style = MaterialTheme.typography.labelLarge)
            Spacer(Modifier.weight(1f))
            SelectField(
                // The stored value always appears, even when it is not one of the four: a
                // picker that silently rounds somebody's setting is a picker lying about
                // what their line does.
                options = (RING_SECOND_CHOICES + company.ring_seconds)
                    .distinct()
                    .sorted()
                    .map { SelectOption(it, ringSecondsLabel(it)) },
                selected = company.ring_seconds,
                enabled = canEdit && !saving,
                onSelect = { value ->
                    save(
                        buildJsonObject { put("ring_seconds", value) },
                        ringLengthUpdated,
                    )
                },
            )
        }
        Text(
            if (company.ring_strategy == "in_turn") {
                val reached = phonesReached(company.ring_seconds)
                // One whole sentence per count: French agrees the verb with the
                // number, so "phone gets"/"phones get" cannot be a swappable tail.
                if (reached == 1) {
                    t(
                        "settings.ringInTurnNoteOne",
                        "seconds" to company.ring_seconds.toString(),
                    )
                } else {
                    t(
                        "settings.ringInTurnNote",
                        "seconds" to company.ring_seconds.toString(),
                        "phones" to reached.toString(),
                    )
                }
            } else {
                t("settings.ringAllNote")
            },
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        InlineError(error)
        if (!canEdit) {
            Spacer(Modifier.height(4.dp))
            ReadOnlyLine(t("settings.ringReadOnly"))
        }
        SettingChoiceNote(
            scope,
            "ring_strategy",
            JsonPrimitive(company.ring_strategy),
            t("settings.ringAll"),
        )
        SettingChoiceNote(
            scope,
            "ring_seconds",
            JsonPrimitive(company.ring_seconds),
            ringSecondsLabel(45),
        )
        CallEffectNote(scope, "no_answer_in_time")
    }
}

/** NANP ringing is roughly a six-second cadence. A reading, not a unit. */
internal fun ringsIn(seconds: Int): Int = maxOf(1, Math.round(seconds / 6f))

/** How long before the next phone joins, under "one at a time" — mirrors
 *  RING_STEP_SECS, where the machine reads it. */
private const val RING_STEP_SECS = 12

/** How many phones actually get a turn inside a window of this length. */
internal fun phonesReached(seconds: Int): Int =
    maxOf(1, (seconds - 1) / RING_STEP_SECS + 1)

@Composable
private fun ringSecondsLabel(seconds: Int): String = t(
    "settings.ringSecondsLabel",
    "seconds" to seconds.toString(),
    "rings" to ringsIn(seconds).toString(),
)

/** The same four the web card offers, so the two never disagree about what a
 *  reasonable ring length is. */
private val RING_SECOND_CHOICES = listOf(15, 20, 30, 45)

/** Keys rather than sentences — see [ScreeningChoice]. */
private data class RingChoice(val value: String, val labelKey: String, val detailKey: String)

private val RING_CHOICES = listOf(
    RingChoice("all", "settings.ringAll", "settings.ringAllDetail"),
    RingChoice("in_turn", "settings.ringInTurn", "settings.ringInTurnDetail"),
)

/**
 * #278 — what an inbound call does after hours.
 *
 * Hand-port of `apps/web/src/components/settings/after-hours-calls-card.tsx`,
 * keeping the three rules that shape it:
 *
 * - **The default is the product as it was.** #278's own devil's-advocate
 *   section is right that a badly-built phone tree makes a small business
 *   sound like a call centre, so ring-all stays the recommended shape and is
 *   first in the list.
 * - **Each option states its CONSEQUENCE.** "On-call only" is a label;
 *   "everyone else's phone stays quiet" is the decision being made.
 * - **A setting that cannot fire says so.** With no business hours there is no
 *   after-hours, and an owner who picks "take a message" and watches nothing
 *   happen has been failed silently — which is the worst way to fail somebody.
 */
@Composable
private fun AfterHoursCard(
    scope: SettingsScope,
    company: CompanyView,
    recordings: List<VoicemailGreeting>,
    reloadGreetings: suspend () -> Unit,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    // #228: every save on this card reports its failure from a coroutine, where
    // there is no composition left to read the reader's language out of.
    val locale = LocalAppLocale.current
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val hoursSet = hasBusinessHours(company.business_hours)

    val afterHoursUpdated = t("settings.afterHoursUpdated")

    fun save(field: String, value: String?) {
        error = null
        saving = true
        coroutines.launch {
            try {
                val body = buildJsonObject { put(field, value) }
                onCompanyUpdated(scope.repo.updateCompany(scope.companyId, body))
                scope.showMessage(afterHoursUpdated)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    SettingsCard(
        anchor = "after-hours-calls",
        title = t("settings.afterHoursTitle"),
        description = t("settings.afterHoursIntro"),
    ) {
        if (!hoursSet) {
            Text(
                t("settings.afterHoursNoHours"),
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(bottom = 8.dp),
            )
        }
        ChoiceCards(
            choices = AFTER_HOURS_CHOICES.map { choice ->
                Choice(choice.value, t(choice.labelKey), t(choice.detailKey))
            },
            selected = company.after_hours_calls,
            enabled = canEdit && !saving,
            onSelect = { save("after_hours_calls", it) },
        )
        if (company.after_hours_calls != "ring_everyone") {
            if (recordings.isNotEmpty()) {
                Text(
                    t("settings.voicemailPreviewLabel"),
                    modifier = Modifier.padding(top = 12.dp),
                    style = MaterialTheme.typography.labelLarge,
                )
                SelectField<String?>(
                    options = listOf(
                        SelectOption<String?>(null, t("settings.afterHoursUsualGreeting")),
                    ) + recordings.map { SelectOption<String?>(it.id, it.name) },
                    selected = company.after_hours_greeting_id,
                    onSelect = { save("after_hours_greeting_id", it) },
                    enabled = canEdit && !saving,
                    label = t("settings.voicemailPreviewLabel"),
                    fillWidth = true,
                )
            }
            if (canEdit) {
                GreetingRecorderControls(scope, GreetingUse.AFTER_HOURS, recordings, reloadGreetings)
            }
        }
        InlineError(error)
        if (!canEdit) {
            Spacer(Modifier.height(4.dp))
            ReadOnlyLine(t("settings.afterHoursReadOnly"))
        }
        SettingChoiceNote(
            scope,
            "after_hours_calls",
            JsonPrimitive(company.after_hours_calls),
            t("settings.afterHoursRingEveryone"),
        )
        CallEffectNote(scope, "after_hours")
    }
}

/**
 * The three shapes, in the order an owner grows through them.
 *
 * The middle option's second sentence is the one that stops somebody choosing
 * it by mistake: with nobody on call it behaves like the first, because every
 * uncertainty widens.
 */
private data class AfterHoursChoice(
    val value: String,
    val labelKey: String,
    val detailKey: String,
)

private val AFTER_HOURS_CHOICES = listOf(
    AfterHoursChoice(
        "ring_everyone",
        "settings.afterHoursRingEveryone",
        "settings.afterHoursRingEveryoneDetail",
    ),
    AfterHoursChoice(
        "on_call_only",
        "settings.afterHoursOnCallOnly",
        "settings.afterHoursOnCallOnlyDetail",
    ),
    AfterHoursChoice(
        "voicemail",
        "settings.afterHoursVoicemail",
        "settings.afterHoursVoicemailDetail",
    ),
)

/** #193: the change awaiting confirmation — value null = back to the
 *  company-name default. */
private data class CallerIdChange(val value: String?)

/**
 * #193: caller ID defaults to the company name platform-wide. The card shows
 * the server-resolved EFFECTIVE name; changing it is an explicit Change flow
 * with a confirmation step, because CNAM changes crawl through carrier
 * databases for days with no completion signal. The inbound name dip stays a
 * switch that saves on flip.
 */
@Composable
private fun CallerIdCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    // #228: every save on this card reports its failure from a coroutine, where
    // there is no composition left to read the reader's language out of.
    val locale = LocalAppLocale.current
    var editing by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf("") }
    var confirming by remember { mutableStateOf<CallerIdChange?>(null) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()

    val usingCompanyName = company.caller_id_source == "company_name"
    val trimmedDraft = draft.trim()
    val draftInvalid = trimmedDraft.isNotEmpty() && !isValidCnam(trimmedDraft)
    // Both are reported from press handlers, so they are read in composition.
    val cnamSubmitted = t("settings.callerIdSubmitted")
    val cnamInvalid = t("settings.callerIdInvalidError")

    fun submit(change: CallerIdChange) {
        error = null
        saving = true
        coroutines.launch {
            try {
                val body = buildJsonObject {
                    if (change.value == null) put("cnam_display_name", JsonNull)
                    else put("cnam_display_name", change.value)
                }
                val updated = scope.repo.updateCompany(scope.companyId, body)
                onCompanyUpdated(updated)
                editing = false
                confirming = null
                scope.showMessage(cnamSubmitted)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    fun saveLookup(next: Boolean) {
        error = null
        saving = true
        coroutines.launch {
            try {
                val updated = scope.repo.updateCompany(
                    scope.companyId,
                    buildJsonObject { put("caller_id_lookup", next) },
                )
                onCompanyUpdated(updated)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    SettingsCard(
        anchor = "caller-id",
        title = t("settings.callerIdTitle"),
        description = t("settings.callerIdIntro"),
    ) {
        Text(
            t("settings.callerIdOutboundHeading"),
            style = MaterialTheme.typography.labelLarge,
        )
        Row(
            Modifier
                .fillMaxWidth()
                .padding(top = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    company.caller_id_effective ?: t("settings.callerIdNone"),
                    style = MaterialTheme.typography.bodyLarge,
                )
                Text(
                    if (usingCompanyName) {
                        t("settings.callerIdUsingCompanyName")
                    } else {
                        t("settings.callerIdCustom")
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (canEdit && !editing) {
                LinkButton(
                    onClick = {
                        draft = company.cnam_display_name.orEmpty()
                        error = null
                        confirming = null
                        editing = true
                    },
                    enabled = !saving,
                ) { Text(t("settings.callerIdChange")) }
            }
        }
        if (cnamChangePending(company.cnam_submitted_at)) {
            Text(
                t("settings.callerIdPending"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
        }

        if (editing && confirming == null) {
            OutlinedTextField(
                value = draft,
                onValueChange = { if (it.length <= 15) draft = it },
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 10.dp),
                singleLine = true,
                enabled = !saving,
                isError = draftInvalid,
                label = { Text(t("settings.callerIdNewNameLabel")) },
                placeholder = { Text(cnamFromCompanyName(company.name)) },
                supportingText = {
                    Text(
                        if (draftInvalid) {
                            t("settings.callerIdInvalid")
                        } else {
                            t("settings.callerIdNewNameHelp")
                        },
                    )
                },
            )
            if (!usingCompanyName) {
                LinkButton(
                    onClick = { confirming = CallerIdChange(null) },
                    enabled = !saving,
                ) { Text(t("settings.callerIdUseCompanyName")) }
            }
            Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(
                    onClick = {
                        if (draftInvalid || trimmedDraft.isEmpty()) {
                            error = cnamInvalid
                            return@Button
                        }
                        if (trimmedDraft == company.cnam_display_name) {
                            editing = false
                            return@Button
                        }
                        error = null
                        confirming = CallerIdChange(trimmedDraft)
                    },
                    enabled = !saving,
                ) { Text(t("settings.callerIdReview")) }
                Spacer(Modifier.width(8.dp))
                LinkButton(
                    onClick = { editing = false },
                    enabled = !saving,
                ) { Text(t("common.cancel")) }
            }
        }

        confirming?.let { change ->
            val target = change.value ?: cnamFromCompanyName(company.name)
            Column(Modifier.padding(top = 10.dp)) {
                Text(
                    if (change.value == null) {
                        t("settings.callerIdConfirmCompanyName", "name" to target)
                    } else {
                        t("settings.callerIdConfirm", "name" to target)
                    },
                    style = MaterialTheme.typography.bodyLarge,
                )
                Text(
                    t("settings.callerIdConfirmNote"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 2.dp),
                )
                Row(
                    Modifier.padding(top = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Button(
                        onClick = { submit(change) },
                        enabled = !saving,
                    ) {
                        Text(
                            if (saving) {
                                t("settings.callerIdSubmitting")
                            } else {
                                t("settings.callerIdSubmit")
                            },
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    LinkButton(
                        onClick = { confirming = null },
                        enabled = !saving,
                    ) { Text(t("settings.callerIdGoBack")) }
                }
            }
        }

        LabeledSwitchRow(
            label = t("settings.callerIdLookup"),
            supporting = t("settings.callerIdLookupHelp"),
            checked = company.caller_id_lookup,
            onCheckedChange = { saveLookup(it) },
            enabled = canEdit && !saving,
        )
        InlineError(error)
        if (!canEdit) {
            Spacer(Modifier.height(4.dp))
            ReadOnlyLine(t("settings.callerIdReadOnly"))
        }
    }
}

/** The quiet fair-use line — live figures from GET /v1/usage, hidden if it fails. */
@Composable
private fun MinutesFooter(scope: SettingsScope) {
    var usage by remember(scope.companyId) { mutableStateOf<Usage?>(null) }
    LaunchedEffect(scope.companyId) {
        usage = try {
            scope.repo.usage(scope.companyId)
        } catch (_: Exception) {
            null
        }
    }
    val voice = usage?.voice ?: return
    if (voice.included_minutes <= 0) return
    val minutes = String.format(Locale.US, "%,d", voice.included_minutes)
    Text(
        // Two whole sentences rather than a clause spliced into the middle of
        // one: the overage sentence sits between the allowance and the pointer,
        // and a French translator cannot place a fragment they never see whole.
        if (voice.overage_billed) {
            t("settings.minutesFooterOverage", "minutes" to minutes)
        } else {
            t("settings.minutesFooter", "minutes" to minutes)
        },
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
    )
}
