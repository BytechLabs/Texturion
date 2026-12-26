package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.SelectField
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ReminderRule
import com.loonext.android.core.reminders.AppointmentReminders
import com.loonext.android.features.compose.MergeFields
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** What the card starts from: the saved reminders, or the suggested ones, off. */
private fun startingRules(saved: List<ReminderRule>, suggested: List<ReminderRule>) =
    saved.ifEmpty { suggested.map { it.copy(enabled = false) } }

/**
 * #237: the text that stops a no-show. Mirrors the web card.
 *
 * - No workspace sends reminders until somebody switches one on. Until then the
 *   suggested ones are here, off.
 * - A switch saves when it is pressed, like every other automatic text. Changed
 *   words or times wait for Save, because saving them moves reminders that are
 *   already planned. A switch pressed in between waits for that same Save.
 * - One that is off is its row and nothing more, and keeps its words. Only then
 *   can it be removed, to make room for another.
 * - Two at most, at fixed times: the day before, so the customer can still move
 *   it, and a couple of hours out, so somebody is home.
 */
@Composable
fun ReminderRulesCard(scope: SettingsScope, businessName: String) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    val locale = LocalAppLocale.current
    val words = rememberMessageWords(MergeFields.TOKENS, businessName)

    var loaded by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var saved by remember { mutableStateOf<List<ReminderRule>>(emptyList()) }
    var draft by remember { mutableStateOf<List<ReminderRule>>(emptyList()) }
    var suggested by remember { mutableStateOf<List<ReminderRule>>(emptyList()) }
    var cap by remember { mutableStateOf(AppointmentReminders.RULES_CAP) }
    var saving by remember { mutableStateOf(false) }

    LaunchedEffect(scope.companyId, attempt) {
        try {
            val response = scope.repo.reminderRules(scope.companyId)
            saved = response.rules
            suggested = response.suggested
            draft = startingRules(response.rules, response.suggested)
            cap = response.cap
            loaded = true
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            loadError = cause.userMessage(locale)
        }
    }

    val starting = startingRules(saved, suggested)
    val dirty = draft != starting

    fun commit(rules: List<ReminderRule>) {
        if (!canEdit || saving) return
        val isSwitch = !dirty
        draft = rules
        saving = true
        // Outlives the screen, so pressing Back right after a switch keeps it.
        scope.graph.appScope.launch(Dispatchers.Main.immediate) {
            try {
                val result = scope.repo.saveReminderRules(scope.companyId, rules)
                saved = result.rules
                draft = startingRules(result.rules, suggested)
                val count = result.replanned_jobs
                val message = when {
                    result.rules.none { it.enabled } -> "settingsMore.remindersNowOff"
                    count == 1 -> "settingsMore.remindersUpdatingOne"
                    count > 1 -> "settingsMore.remindersUpdatingMany"
                    else -> "settingsMore.remindersSaved"
                }
                scope.showMessage(
                    AppStrings.translate(locale, message, mapOf("count" to count.toString())),
                )
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                if (isSwitch) draft = starting
                scope.showMessage(cause.userMessage(locale))
            } finally {
                saving = false
            }
        }
    }

    SettingsCard(
        anchor = "appointment-reminders",
        title = t("settingsMore.remindersTitle"),
        description = t("settingsMore.remindersDesc"),
    ) {
        loadError?.let { message ->
            LoadError(
                message,
                onRetry = {
                    loadError = null
                    attempt += 1
                },
                variant = LoadErrorVariant.Inline,
            )
            return@SettingsCard
        }
        if (!loaded) {
            Text(
                t("settingsMore.loading"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            return@SettingsCard
        }

        draft.forEachIndexed { index, rule ->
            ReminderRuleRow(
                rule = rule,
                words = words,
                canEdit = canEdit && !saving,
                takenOffsets = draft.map { it.offset_minutes },
                onChange = { updated ->
                    draft = draft.toMutableList().also { it[index] = updated }
                },
                onToggle = { isOn ->
                    val next = draft.toMutableList().also { it[index] = rule.copy(enabled = isOn) }
                    if (dirty) draft = next else commit(next)
                },
                onRemove = { draft = draft - rule }
                    .takeIf { canEdit && saved.isNotEmpty() && draft.size > 1 && !rule.enabled },
                modifier = Modifier.padding(top = if (index == 0) 0.dp else 12.dp),
            )
        }

        if (canEdit && draft.size < cap) {
            SecondaryButton(
                onClick = {
                    val free = AppointmentReminders.OFFSET_CHOICES
                        .firstOrNull { choice ->
                            draft.none { it.offset_minutes == choice }
                        } ?: 120
                    draft = draft + ReminderRule(
                        offset_minutes = free,
                        body = suggested.getOrNull(1)?.body.orEmpty(),
                        enabled = true,
                    )
                },
                modifier = Modifier.padding(top = 8.dp),
            ) { Text(t("settingsMore.remindersAddAnother")) }
        }

        if (canEdit && dirty && !saving) {
            Row(
                Modifier.padding(top = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Button(onClick = { commit(draft) }) {
                    Text(t("settingsMore.remindersSave"))
                }
                SecondaryButton(onClick = { draft = starting }) {
                    Text(t("settingsMore.discard"))
                }
            }
        }
    }
}

@Composable
private fun ReminderRuleRow(
    rule: ReminderRule,
    words: Map<String, String>,
    canEdit: Boolean,
    takenOffsets: List<Int>,
    onChange: (ReminderRule) -> Unit,
    onToggle: (Boolean) -> Unit,
    onRemove: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val locale = LocalAppLocale.current
    val whenLabel = AppointmentReminders.offsetLabel(rule.offset_minutes, locale)
    val spokenWhen = whenLabel.lowercase()
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            // A fixed list rather than a free number field: "how many minutes
            // before?" is a question nobody in a van wants to answer, and the
            // ones that matter are already the industry's.
            SelectField(
                options = AppointmentReminders.OFFSET_CHOICES.map { minutes ->
                    SelectOption(
                        minutes,
                        AppointmentReminders.offsetLabel(minutes, locale),
                        // Two rules at the same offset is the same reminder arriving
                        // twice, which is the failure a customer notices and blames the
                        // business for.
                        enabled = minutes == rule.offset_minutes ||
                            !takenOffsets.contains(minutes),
                    )
                },
                selected = rule.offset_minutes,
                enabled = canEdit,
                onSelect = { onChange(rule.copy(offset_minutes = it)) },
            )
            Spacer(Modifier.weight(1f))
            if (onRemove != null) {
                IconButton(onClick = onRemove) {
                    Icon(
                        Icons.Outlined.Close,
                        contentDescription = t("settingsMore.remindersRemoveAria", "when" to spokenWhen),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(IconSize.Small),
                    )
                }
            }
            Switch(
                checked = rule.enabled,
                onCheckedChange = onToggle,
                enabled = canEdit,
                modifier = Modifier.semantics { contentDescription = whenLabel },
            )
        }
        if (!rule.enabled) return@Column
        MessageBox(
            value = rule.body,
            words = words,
            label = t("settingsMore.remindersBodyAria", "when" to spokenWhen),
            enabled = canEdit,
            onChange = { onChange(rule.copy(body = it)) },
            modifier = Modifier.padding(top = 6.dp),
        )
    }
}
