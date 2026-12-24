package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import com.loonext.android.ui.common.IconSize
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val WORDS_CAP = 10
private const val WORD_MAX_LENGTH = 15

/**
 * Everything about an emergency in one place: whether a word alerts the whole
 * crew, which words, and what goes back to the customer (#414, #460, #553).
 */
@Composable
fun EmergencyCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    // The line every reply ends with, in the language the customer is sent.
    val safetyLine = AppStrings.translate(company.locale, EMERGENCY_SAFETY_LINE_KEY)

    SettingsCard(anchor = "emergency-words", title = t("settings.emergencyTitle")) {
        CompanySwitchRow(
            scope = scope,
            settingKey = "emergency_keyword_enabled",
            saved = company.emergency_keyword_enabled,
            onByDefault = true,
            label = t("settings.emergencyAlertLabel"),
            supporting = t("settings.emergencyAlertHelp"),
            onCompanyUpdated = onCompanyUpdated,
        ) { alerting ->
            if (!alerting) {
                if (company.away_enabled) {
                    EmergencyNotice(
                        awayEmergencyNotice(
                            emergencyEnabled = false,
                            awayMessage = company.away_message ?: awayDefaultText(company),
                            keywords = company.effectiveEmergencyWords,
                            locale = LocalAppLocale.current,
                        ),
                    )
                }
                return@CompanySwitchRow
            }
            EmergencyWords(scope, company, onCompanyUpdated)
            Spacer(Modifier.height(16.dp))
            CompanySwitchRow(
                scope = scope,
                settingKey = "emergency_reply_enabled",
                saved = company.emergency_reply_enabled,
                onByDefault = true,
                label = t("settings.emergencyTextBack"),
                supporting = t("settings.emergencyTextBackHelp"),
                onCompanyUpdated = onCompanyUpdated,
            ) { replying ->
                if (!replying) return@CompanySwitchRow
                AutoMessageForm(
                    scope = scope,
                    settingKey = "emergency_message",
                    label = t("settings.emergencyReplyHeading"),
                    // Nobody can remove this line, so say so before a customer does.
                    hint = t("settings.emergencySafetyLineNote", "line" to safetyLine),
                    saved = company.emergency_message,
                    defaultText = defaultMessage(
                        company.locale,
                        "settings.emergencyDefault",
                        company.emergency_message,
                        company.emergency_effective_message.removeSuffix(" $safetyLine"),
                    ),
                    saveLabel = t("settings.emergencySaveAction"),
                    savedNotice = t("settings.emergencySaved"),
                    onCompanyUpdated = onCompanyUpdated,
                )
            }
        }
        if (!SettingsRoleGate.canEditWorkspace(scope.role)) {
            Spacer(Modifier.height(4.dp))
            ReadOnlyLine(t("settings.emergencyReadOnly"))
        }
    }
}

/** The words that count. Adding or removing one saves it. */
@Composable
private fun EmergencyWords(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    val coroutines = rememberCoroutineScope()
    // The buttons below run outside composition, so their words are read here.
    val locale = LocalAppLocale.current
    val saved = company.effectiveEmergencyWords
    var words by remember(saved) { mutableStateOf(saved) }
    var draft by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun save(next: List<String>) {
        error = null
        words = next
        saving = true
        coroutines.launch {
            try {
                val patch = buildJsonObject {
                    put("emergency_keywords", buildJsonArray { next.forEach { add(it) } })
                }
                onCompanyUpdated(scope.repo.updateCompany(scope.companyId, patch))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                words = saved
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    fun addWord() {
        val word = draft.trim().uppercase()
        val problem = emergencyKeywordError(word, locale)
        when {
            problem != null -> error = problem
            word in words -> error = AppStrings.translate(
                locale,
                "settings.emergencyDuplicateWord",
                mapOf("word" to word),
            )
            words.size >= WORDS_CAP ->
                error = AppStrings.translate(locale, "settings.emergencyTooManyWords")
            else -> {
                save(words + word)
                draft = ""
            }
        }
    }

    fun removeWord(word: String) {
        if (words.size == 1) {
            error = AppStrings.translate(locale, "settings.emergencyKeepOneWord")
        } else {
            save(words - word)
        }
    }

    Text(
        t("settings.emergencyWordsHeading"),
        style = MaterialTheme.typography.labelLarge,
        modifier = Modifier.padding(top = 12.dp),
    )
    FlowRow(
        Modifier.fillMaxWidth().padding(top = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        for (word in words) {
            InputChip(
                selected = false,
                enabled = canEdit && !saving,
                onClick = { removeWord(word) },
                label = { Text(word) },
                trailingIcon = if (canEdit) {
                    {
                        Icon(
                            Icons.Outlined.Close,
                            contentDescription = t("settings.emergencyRemoveWordLabel", "word" to word),
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                } else {
                    null
                },
            )
        }
    }
    if (canEdit) {
        Row(
            Modifier.fillMaxWidth().padding(top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OutlinedTextField(
                value = draft,
                onValueChange = { if (it.length <= WORD_MAX_LENGTH) draft = it },
                modifier = Modifier.weight(1f),
                singleLine = true,
                enabled = !saving,
                label = { Text(t("settings.emergencyAddWordLabel")) },
                placeholder = { Text(t("settings.emergencyAddWordPlaceholder")) },
            )
            Spacer(Modifier.width(8.dp))
            SecondaryButton(
                enabled = !saving && draft.isNotBlank(),
                onClick = ::addWord,
            ) { Text(t("settings.emergencyAddWordAction")) }
        }
    }
    InlineError(error)
}

/**
 * The one sentence appended to every emergency reply, mirroring
 * `EMERGENCY_SAFETY_LINE` in shared.
 *
 * BOTH LANGUAGES ARE THE SERVER'S OWN, copied character for character from
 * `packages/shared/src/locale.ts`. This is the one sentence in the product with
 * a SAFETY property: the rest degrades to "the customer reads English" when a
 * translation is missing, and this degrades to somebody in danger being told
 * what to do in a language they may not read. A prettier French written here
 * would preview a sentence the server never sends, which is the same failure
 * with better spelling. 911 is the number in Canada and the US alike, so it is
 * as region-neutral in French as it is in English.
 */
const val EMERGENCY_SAFETY_LINE_KEY = "settings.emergencySafetyLine"
