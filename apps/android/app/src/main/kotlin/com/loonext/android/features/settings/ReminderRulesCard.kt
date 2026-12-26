package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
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
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * #237 — the text that stops a no-show.
 *
 * Design notes, and the principles behind them:
 *
 * - **OFF is the honest starting state, and it says so.** No workspace sends
 *   reminders until somebody here turns them on, because seeding them would
 *   start texting a live customer base automatically. So the empty card is not
 *   a form waiting to be filled — it is the current, correct answer — and it
 *   reads as an offer. *Applying: Smart Defaults, without applying them.*
 * - **Two offsets, and no way to add a third.** The day before, so the customer
 *   can still move it, and a couple of hours out, so somebody is home. A crew
 *   that texts five times is a crew whose customers stop reading.
 * - **Chunking.** One row per rule: when it goes and the words. A picker with
 *   merge-field chips and a preview pane would be more product than this
 *   decision has.
 * - **A reminder is there or it isn't.** There is no switch beside Remove. One
 *   that was switched off before stays off until somebody turns it on.
 * - **Ethical friction where it belongs.** Removing a rule is one tap and
 *   undoable by adding it back; nothing has been sent. The friction is that
 *   nothing saves until Save, so an owner editing a text that reaches every
 *   customer can still walk away from it.
 *
 * Sits at the bottom of the hours section rather than in a section of its own:
 * every card above it answers "what do we send automatically, and in whose
 * words", and the settings list is already long enough that a two-rule form
 * does not earn another row. Mirrors the web card.
 */
@Composable
fun ReminderRulesCard(scope: SettingsScope, businessName: String) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    val coroutines = rememberCoroutineScope()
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
            draft = response.rules
            suggested = response.suggested
            cap = response.cap
            loaded = true
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            loadError = cause.userMessage(locale)
        }
    }

    val dirty = draft != saved

    fun commit() {
        if (!canEdit || saving) return
        saving = true
        coroutines.launch {
            try {
                val result = scope.repo.saveReminderRules(scope.companyId, draft)
                saved = result.rules
                draft = result.rules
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
            } catch (cause: Exception) {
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

        if (draft.isEmpty()) {
            // The honest empty state: off is a state, not a gap.
            Text(
                t(
                    if (dirty) "settingsMore.remindersRemovedUnsaved" else "settingsMore.remindersOffBody",
                ),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (canEdit && !dirty && suggested.isNotEmpty()) {
                SecondaryButton(
                    onClick = { draft = suggested.map { it.copy(enabled = true) } },
                    modifier = Modifier.padding(top = 10.dp),
                ) { Text(t("settingsMore.remindersSetUp")) }
            }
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
                onRemove = {
                    draft = draft.filterIndexed { i, _ -> i != index }
                },
                modifier = Modifier.padding(top = if (index == 0) 0.dp else 12.dp),
            )
        }

        if (canEdit && draft.isNotEmpty() && draft.size < cap) {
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

        // Removing the last reminder is a change to save too: it turns them off.
        if (canEdit && dirty) {
            Row(
                Modifier.padding(top = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Button(onClick = { commit() }, enabled = !saving) {
                    Text(t("settingsMore.remindersSave"))
                }
                SecondaryButton(onClick = { draft = saved }) {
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
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val locale = LocalAppLocale.current
    val spokenWhen = AppointmentReminders.offsetLabel(rule.offset_minutes, locale).lowercase()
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
            if (!rule.enabled) {
                SecondaryButton(
                    onClick = { onChange(rule.copy(enabled = true)) },
                    enabled = canEdit,
                    compact = true,
                ) {
                    Text(t("settingsMore.remindersTurnOn"))
                }
            }
            if (canEdit) {
                Spacer(Modifier.weight(1f))
                PaperIconButton(
                    icon = Icons.Outlined.Close,
                    contentDescription = t("settingsMore.remindersRemoveAria", "when" to spokenWhen),
                    onClick = onRemove,
                )
            }
        }
        MessageBox(
            value = rule.body,
            words = words,
            label = t("settingsMore.remindersBodyAria", "when" to spokenWhen),
            enabled = canEdit && rule.enabled,
            onChange = { onChange(rule.copy(body = it)) },
            modifier = Modifier.padding(top = 6.dp),
        )
    }
}
