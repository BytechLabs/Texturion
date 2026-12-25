package com.loonext.android.features.settings

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.features.compose.usSendApproved
import com.loonext.android.features.compose.usTextingOff
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.userMessage
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/** The cards behind "More options", which open it when a search asks for one. */
private val MORE_ANCHORS = setOf("auto-text-reply", "auto-text-wait")

/**
 * Every text the product sends by itself, one card for each (#689).
 *
 * Numbers are picked from a short list, never typed, and the list says which
 * one is the default. Each change is one PATCH of the one field that moved,
 * and the reply replaces the company, so a refused change snaps back.
 */
@Composable
fun AutomaticTextsSection(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
    onOpenHours: () -> Unit,
) {
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    val locale = LocalAppLocale.current
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun save(patch: JsonObject) {
        if (saving) return
        saving = true
        error = null
        // Outlives the screen, so pressing Back right after a change keeps it.
        scope.graph.appScope.launch(Dispatchers.Main.immediate) {
            try {
                onCompanyUpdated(scope.repo.updateCompany(scope.companyId, patch))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    val enabled = canEdit && !saving

    // A text to a US number is dropped without a trace until US texting is
    // approved, so the page has to say so.
    if (!usSendApproved(company)) {
        ReachNote(
            t(if (usTextingOff(company)) "domain.autoTextsUsOff" else "domain.autoTextsUsPending"),
            Modifier.padding(horizontal = 16.dp),
        )
    }
    MissedCallTextCard(scope, company, onCompanyUpdated)
    AwayReplyCard(scope, company, onCompanyUpdated, onOpenHours)
    // #460: under the away reply, whose words tell a customer what to text.
    EmergencyCard(scope, company, onCompanyUpdated)
    ReminderRulesCard(scope)
    RatingQuestionCard(company, enabled, ::save)
    MoreOptions(company, enabled, ::save)

    InlineError(error, Modifier.padding(horizontal = 16.dp))
    if (!canEdit) {
        ReadOnlyLine(t("domain.autoTextsReadOnly"), Modifier.padding(horizontal = 16.dp))
    }
    ReadOnlyLine(
        t("domain.autoTextsFixedRules"),
        Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
    )
}

/** The question a customer gets once their task is done. */
@Composable
private fun RatingQuestionCard(
    company: CompanyView,
    enabled: Boolean,
    save: (JsonObject) -> Unit,
) {
    SettingsCard(title = t("domain.autoTextsRatingTitle"), anchor = "auto-text-rating") {
        SwitchRow(AutoTexts.ratingEnabled, company, enabled, save)
        if (!AutoTexts.ratingEnabled.read(company)) return@SettingsCard
        PreviewBubble(
            label = t("domain.autoTextsRatingPreview"),
            text = applyMergeFields(
                AppStrings.translate(company.locale, "settings.ratingAskDefault"),
                contactName = null,
                businessName = company.name,
            ),
            modifier = Modifier.padding(bottom = 8.dp),
        )
        AutoTexts.ratingGroup.forEach { PickerRow(it, company, enabled, save) }
    }
}

/** When a text waits for somebody, and for how long. Folded away until a value here is changed. */
@Composable
private fun MoreOptions(
    company: CompanyView,
    enabled: Boolean,
    save: (JsonObject) -> Unit,
) {
    val anchor = LocalSettingsAnchor.current
    var open by remember(anchor) {
        mutableStateOf(anchor in MORE_ANCHORS || AutoTexts.isAnyHoldingSettingChanged(company))
    }
    val turn by animateFloatAsState(if (open) 180f else 0f, label = "more-options")

    SecondaryButton(
        onClick = { open = !open },
        modifier = Modifier
            .padding(horizontal = 16.dp, vertical = 6.dp)
            .semantics {
                if (open) collapse { open = false; true } else expand { open = true; true }
            },
    ) {
        Text(t("domain.autoTextsMore"))
        Spacer(Modifier.width(6.dp))
        Icon(
            Icons.Outlined.ExpandMore,
            contentDescription = null,
            modifier = Modifier.size(IconSize.Default).rotate(turn),
        )
    }
    if (!open) return

    SettingsCard(
        anchor = "auto-text-reply",
        title = t("domain.autoTextsHoldTitle"),
        description = t("domain.autoTextsHoldIntro"),
    ) {
        AutoTexts.holdGroup.forEach { SwitchRow(it, company, enabled, save) }
    }
    SettingsCard(title = t("domain.autoTextsWaitTitle"), anchor = "auto-text-wait") {
        AutoTexts.waitGroup.forEach { PickerRow(it, company, enabled, save) }
        SwitchRow(AutoTexts.holdUnverified, company, enabled, save)
    }
}

@Composable
private fun SwitchRow(
    field: AutoTexts.BoolField,
    company: CompanyView,
    enabled: Boolean,
    save: (JsonObject) -> Unit,
) {
    LabeledSwitchRow(
        label = t(field.labelKey),
        supporting = field.captionKey?.let { t(it) },
        checked = field.read(company),
        onCheckedChange = { save(AutoTexts.patch(field, it)) },
        enabled = enabled,
        modifier = Modifier.padding(vertical = 4.dp),
    )
}

@Composable
private fun PickerRow(
    field: AutoTexts.IntField,
    company: CompanyView,
    enabled: Boolean,
    save: (JsonObject) -> Unit,
) {
    val locale = LocalAppLocale.current
    val current = field.read(company)
    val label = t(field.labelKey)

    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        Box(Modifier.padding(top = 6.dp)) {
            SelectField(
                options = AutoTexts.choicesWithCurrent(field, current).map {
                    SelectOption(it, AutoTexts.choiceLabel(field, it, locale))
                },
                selected = current,
                enabled = enabled,
                label = label,
                onSelect = { save(AutoTexts.patch(field, it)) },
            )
        }
    }
}
