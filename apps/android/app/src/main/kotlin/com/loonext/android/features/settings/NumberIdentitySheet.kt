package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.features.compose.MergeFields
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.choicesBesideDefault
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** The settings in the window, each by the name the server gives it. */
private const val NAME = "label"
private const val RING = "ring_strategy"
private const val SECONDS = "ring_seconds"
private const val AFTER_HOURS = "after_hours_calls"
private const val GREETING = "voicemail_greeting"
private const val RECORDING = "voicemail_greeting_id"
private const val AWAY = "away_message"
private const val MISSED = "mctb_enabled"
private const val MISSED_TEXT = "mctb_message"

/**
 * #307: how one number answers, where it differs from the workspace. Hand-port of
 * `apps/web/src/components/settings/number-identity-dialog.tsx`.
 *
 * One row for each setting, and the row says either that it follows the workspace or what
 * this number has of its own, so what is special about a number is read without opening
 * anything. Pressing a row opens that one setting under it. A choice is saved as it is
 * made. Words are saved with their own button, because callers hear them straight away,
 * and a row with unsaved words stays open.
 */
@Composable
internal fun NumberIdentitySheet(
    scope: SettingsScope,
    company: CompanyView,
    number: PhoneNumberSummary,
    onDismiss: () -> Unit,
    onChanged: () -> Unit,
) {
    val locale = LocalAppLocale.current
    var loaded by remember { mutableStateOf<LoadState<NumberIdentity>>(LoadState.Loading) }
    var attempt by remember { mutableIntStateOf(0) }
    // #309: only to put NAMES on the id the identity already carries.
    var recordings by remember { mutableStateOf(emptyList<VoicemailGreeting>()) }
    var openRow by remember { mutableStateOf<String?>(null) }
    /** Words typed and not saved, by the setting they are for. */
    val drafts = remember { mutableStateMapOf<String, String>() }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val saves = rememberSaves(scope.graph)

    LaunchedEffect(scope.companyId) {
        // A list that doesn't load leaves out that one choice, not the whole window.
        recordings = runCatching { scope.repo.voicemailGreetings(scope.companyId) }.getOrDefault(emptyList())
    }
    LaunchedEffect(number.id, attempt) {
        loaded = LoadState.Loading
        loaded = try {
            LoadState.Ready(scope.repo.numberIdentity(scope.companyId, number.id))
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    /** Null follows the workspace again. Only what somebody changed is ever sent. */
    fun change(patch: Map<String, JsonElement>) {
        if (saving) return
        saving = true
        error = null
        saves.launch {
            try {
                val next = scope.repo.setNumberIdentity(
                    scope.companyId,
                    number.id,
                    JsonObject(patch),
                )
                loaded = LoadState.Ready(next)
                patch.keys.forEach(drafts::remove)
                onChanged()
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale)) { error = it }
            } finally {
                saving = false
            }
        }
    }

    SettingSheet(
        title = t("settingsMore.numberIdentityTitle"),
        body = number.number_e164?.let { plain(formatPhone(it)) },
        onDismiss = onDismiss,
        closesOnTouch = drafts.isEmpty(),
    ) {
        when (val state = loaded) {
            is LoadState.Loading -> Text(t("settingsMore.loading"), style = MaterialTheme.typography.bodyMedium)
            is LoadState.Failed -> LoadError(
                state.message,
                onRetry = { attempt += 1 },
                variant = LoadErrorVariant.Inline,
            )
            is LoadState.Ready -> IdentityRows(
                own = state.value,
                company = company,
                recordings = recordings,
                enabled = !saving,
                openRow = openRow,
                onPress = { openRow = if (openRow == it) null else it },
                drafts = drafts,
                save = ::change,
            )
        }
        error?.let {
            Text(
                it,
                modifier = Modifier.padding(top = 8.dp),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
    }
}

@Composable
private fun IdentityRows(
    own: NumberIdentity,
    company: CompanyView,
    recordings: List<VoicemailGreeting>,
    enabled: Boolean,
    openRow: String?,
    onPress: (String) -> Unit,
    drafts: MutableMap<String, String>,
    save: (Map<String, JsonElement>) -> Unit,
) {
    val onChange = { setting: String, value: JsonElement -> save(mapOf(setting to value)) }
    val same = t("settingsMore.inheritSame")
    val name = own.label.value ?: company.name

    @Composable
    fun ChoiceRow(setting: String, title: String, value: String, choices: @Composable () -> Unit) =
        SettingRow(title, value, isOpen = openRow == setting, onPress = { onPress(setting) }) { choices() }

    @Composable
    fun WordsRow(
        setting: String,
        title: String,
        field: ResolvedField,
        defaultText: String,
        /** The row's key, where the row is about more than its words. */
        row: String = setting,
        value: String? = null,
        label: String = title,
        hint: String? = null,
        words: Map<String, String> = emptyMap(),
        isOneLine: Boolean = false,
        /** Whether the words are used as things are set now. */
        hasWords: Boolean = true,
        /** Whether going back to the workspace's words is offered under them. */
        hasWayBack: Boolean = true,
        onSave: (JsonElement) -> Unit = { onChange(setting, it) },
        before: (@Composable () -> Unit)? = null,
    ) {
        val current = field.value.takeUnless { field.inherited } ?: defaultText
        val draft = drafts[setting]
        val isChanged = hasWords && draft != null && draft.trim() != current.trim()
        SettingRow(
            title,
            value ?: if (field.inherited) same else MergeFields.messageInBox(current, words),
            isOpen = openRow == row || isChanged,
            // Shut, it would take what was typed with it.
            onPress = if (isChanged) null else ({ onPress(row) }),
        ) {
            before?.invoke()
            if (!hasWords) return@SettingRow
            val type = { text: String -> if (text == current) drafts.remove(setting) else drafts[setting] = text }
            if (isOneLine) {
                OutlinedTextField(
                    value = draft ?: current,
                    onValueChange = { type(it) },
                    modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
                    singleLine = true,
                    enabled = enabled,
                    supportingText = hint?.let { { Text(it) } },
                )
            } else {
                MessageBox(draft ?: current, words, label, enabled, onChange = { type(it) }, note = hint)
            }
            if (isChanged) {
                Button(
                    // An emptied box goes back to the workspace's words, and so do the workspace's own.
                    onClick = { onSave(JsonPrimitive(customMessage(draft.orEmpty(), defaultText))) },
                    enabled = enabled,
                    modifier = Modifier.padding(top = 8.dp),
                ) { Text(t("common.save")) }
            } else if (hasWayBack && !field.inherited) {
                SecondaryButton(
                    onClick = { onChange(setting, JsonPrimitive(null as String?)) },
                    enabled = enabled,
                    compact = true,
                    modifier = Modifier.padding(top = 8.dp),
                ) { Text(t("settingsMore.inheritUse")) }
            }
        }
    }

    WordsRow(
        NAME,
        t("settingsMore.lineNameTitle"),
        own.label,
        defaultText = company.name,
        hint = t("settingsMore.lineNameHint"),
        isOneLine = true,
    )
    RowDivider()
    ChoiceRow(RING, t("settingsMore.ringHow"), ringLabel(own.ring_strategy.value.takeUnless { own.ring_strategy.inherited })) {
        InheritableChoice(
            RING_CHOICES,
            own.ring_strategy.value,
            own.ring_strategy.inherited,
            company.ring_strategy,
            enabled,
            labelOf = { ringLabel(it) },
        ) { onChange(RING, JsonPrimitive(it)) }
    }
    RowDivider()
    ChoiceRow(
        SECONDS,
        t("settingsMore.ringHowLong"),
        own.ring_seconds.value.takeUnless { own.ring_seconds.inherited }
            ?.let { t("settingsMore.ringSeconds", "seconds" to "$it") } ?: same,
    ) {
        InheritableChoice(
            RING_SECOND_CHOICES,
            own.ring_seconds.value,
            own.ring_seconds.inherited,
            company.ring_seconds,
            enabled,
            labelOf = { t("settingsMore.ringSeconds", "seconds" to "$it") },
        ) { onChange(SECONDS, JsonPrimitive(it)) }
    }
    RowDivider()
    ChoiceRow(
        AFTER_HOURS,
        t("settingsMore.afterHoursCalls"),
        afterHoursLabel(own.after_hours_calls.value.takeUnless { own.after_hours_calls.inherited }),
    ) {
        InheritableChoice(
            AFTER_HOURS_CHOICES,
            own.after_hours_calls.value,
            own.after_hours_calls.inherited,
            company.after_hours_calls,
            enabled,
            labelOf = { afterHoursLabel(it) },
            detailOf = { if (it == "on_call_only") t("settings.afterHoursOnCallOnlyDetail") else null },
        ) { onChange(AFTER_HOURS, JsonPrimitive(it)) }
    }
    RowDivider()
    val recordingId = own.voicemail_greeting_id.value.takeUnless { own.voicemail_greeting_id.inherited }
    val recording = recordings.firstOrNull { it.id == recordingId }
    val nothing = JsonPrimitive(null as String?)
    // Its own words were chosen and none are saved yet.
    var isWriting by remember(own.voicemail_greeting, own.voicemail_greeting_id) { mutableStateOf(false) }
    val hasOwnWords = isWriting || (recording == null && !own.voicemail_greeting.inherited)
    WordsRow(
        GREETING,
        t("settingsMore.voicemailGreetingTitle"),
        own.voicemail_greeting,
        defaultText = company.voicemail_greeting ?: defaultVoicemailGreeting(name, company.locale),
        // A recording is what plays, whatever the words are.
        value = recording?.name,
        hasWords = recordings.isEmpty() || hasOwnWords,
        // The first choice is the way back.
        hasWayBack = recordings.isEmpty(),
        onSave = { words ->
            save(if (recording == null) mapOf(GREETING to words) else mapOf(GREETING to words, RECORDING to nothing))
        },
        before = recordings.takeIf { it.isNotEmpty() }?.let {
            {
                val followed = recordings.firstOrNull { it.id == company.voicemail_greeting_id }
                // Its own words come last, so their box is right under them.
                ChoiceCards(
                    choices = listOf(Choice<String?>(null, inheritChoiceLabel(followed?.name))) +
                        choicesBesideDefault(recordings.map { it.id }, followed?.id, recording?.id)
                            .map { id -> Choice<String?>(id, recordings.first { it.id == id }.name) } +
                        Choice<String?>(OWN_WORDS, t("settingsMore.ownGreeting")),
                    selected = if (hasOwnWords) OWN_WORDS else recording?.id,
                    onSelect = { next ->
                        isWriting = next == OWN_WORDS && own.voicemail_greeting.inherited
                        when {
                            isWriting -> Unit
                            next == null -> save(mapOf(GREETING to nothing, RECORDING to nothing))
                            next == OWN_WORDS -> onChange(RECORDING, nothing)
                            else -> onChange(RECORDING, JsonPrimitive(next))
                        }
                    },
                    enabled = enabled,
                )
            }
        },
    )
    RowDivider()
    WordsRow(
        AWAY,
        t("settingsMore.afterHoursReplyTitle"),
        own.away_message,
        defaultText = company.away_message ?: awayDefaultText(company),
        words = rememberMessageWords(AWAY_REPLY_TOKENS, name),
    )
    RowDivider()
    val on = t("account.on")
    val off = t("account.off")
    WordsRow(
        MISSED_TEXT,
        t("settingsMore.missedCallBackTitle"),
        own.mctb_message,
        defaultText = company.mctb_message ?: missedCallDefaultText(company),
        row = MISSED,
        value = when {
            own.mctb_enabled.inherited && own.mctb_message.inherited -> null
            own.mctb_enabled.value -> on
            else -> off
        },
        label = t("settingsMore.missedCallTextTitle"),
        words = rememberMessageWords(MISSED_CALL_TOKENS, name),
        hasWords = own.mctb_enabled.value,
        before = {
            InheritableChoice(
                listOf(true, false),
                own.mctb_enabled.value,
                own.mctb_enabled.inherited,
                company.mctb_enabled,
                enabled,
                labelOf = { if (it) on else off },
            ) { onChange(MISSED, JsonPrimitive(it)) }
        },
    )
}

/** One setting: its name, what it is set to, and the setting itself once it is pressed. */
@Composable
private fun SettingRow(
    title: String,
    value: String,
    isOpen: Boolean,
    onPress: (() -> Unit)?,
    content: @Composable ColumnScope.() -> Unit,
) {
    // Open, the setting itself says it.
    ItemRow(title = title, detail = if (isOpen) null else plain(value), detailLines = 1, isExpanded = isOpen, onOpen = onPress)
    if (isOpen) Column(Modifier.fillMaxWidth().padding(bottom = 16.dp), content = content)
}

/** #717: following the workspace comes first and names its answer, which isn't offered twice. */
@Composable
private fun <T : Any> InheritableChoice(
    values: List<T>,
    value: T?,
    inherited: Boolean,
    workspace: T?,
    enabled: Boolean,
    labelOf: @Composable (T) -> String,
    detailOf: @Composable (T) -> String? = { null },
    onSelect: (T?) -> Unit,
) {
    val known = knownWorkspaceValue(inherited, value, workspace)
    val own = value.takeUnless { inherited }
    ChoiceCards(
        choices = listOf(Choice<T?>(null, inheritChoiceLabel(known?.let { labelOf(it) }))) +
            choicesBesideDefault(values, known, own).map { Choice<T?>(it, labelOf(it), detailOf(it)) },
        selected = own,
        onSelect = onSelect,
        enabled = enabled,
    )
}

/** The greeting this number has written for itself, beside the ids of the recordings. */
private const val OWN_WORDS = "words"

private val RING_CHOICES = listOf("all", "in_turn")

/**
 * #717: what the workspace sets for a field, for the inherit choice to name.
 * A field that follows the workspace carries the workspace's value itself,
 * which is the freshest answer; otherwise the company's. Null is "unknown",
 * and an unknown default names nothing and hides nothing.
 */
private fun <T> knownWorkspaceValue(inherited: Boolean, value: T?, workspace: T?): T? =
    if (inherited && value != null) value else workspace

/** "Same as your workspace", naming the value when it is known. */
@Composable
private fun inheritChoiceLabel(valueLabel: String?): String =
    if (valueLabel == null) {
        t("settingsMore.inheritSame")
    } else {
        t("settingsMore.inheritSameNamed", "value" to valueLabel)
    }

private val RING_SECOND_CHOICES = listOf(15, 20, 30, 45)

private val AFTER_HOURS_CHOICES = listOf("ring_everyone", "on_call_only", "voicemail")

/** The words for [RING_CHOICES]. Anything unknown reads as the inherited state. */
@Composable
private fun ringLabel(value: String?): String = when (value) {
    "all" -> t("settingsMore.ringAll")
    "in_turn" -> t("settingsMore.ringInTurn")
    else -> t("settingsMore.inheritSame")
}

/** The words for [AFTER_HOURS_CHOICES], by the same rule. */
@Composable
private fun afterHoursLabel(value: String?): String = when (value) {
    "ring_everyone" -> t("settingsMore.afterHoursRingEveryone")
    "on_call_only" -> t("settingsMore.afterHoursOnCallOnly")
    "voicemail" -> t("settingsMore.afterHoursVoicemail")
    else -> t("settingsMore.inheritSame")
}
