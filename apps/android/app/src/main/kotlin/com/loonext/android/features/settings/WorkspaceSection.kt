package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.SegmentedSize
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/** The longest name the API accepts. */
private const val COMPANY_NAME_MAX = 200

/** The Workspace page: the business, first texts, extra contact fields, then what is rarely needed. */
@Composable
fun WorkspaceSection(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
    onOpenNumbers: () -> Unit,
    onClosed: () -> Unit,
) {
    val registration = rememberCacheFirst(
        cache = scope.graph.storeCache,
        key = CacheKeys.workspace(scope.companyId),
    ) { scope.repo.registration(scope.companyId) }
    val brand = (registration as? LoadState.Ready)?.value?.brand
    val identity = brand?.let { identityRows(it, company.country) }.orEmpty()

    BusinessCard(scope, company, onCompanyUpdated)
    NewCustomerCard(scope, company, onCompanyUpdated)
    ContactFieldsCard(scope)
    RowsCard(
        if (identity.isEmpty()) null else ({ BusinessIdentificationRow(identity, onOpenNumbers) }),
        if (MemberRole.has(scope.role, Capability.CONTACTS_BULK)) ({ WorkspaceExportRow(scope) }) else null,
        if (scope.role == MemberRole.OWNER) ({ CloseWorkspaceRow(scope, company.name, onClosed) }) else null,
    )
}

/**
 * What the business is called, which clock it keeps, and the language its
 * automatic texts go out in. Only the name needs a save button, and it appears
 * once the name differs.
 */
@Composable
private fun BusinessCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    var name by remember(company.name) { mutableStateOf(company.name) }
    // The field being saved and its new value, shown until the server answers.
    var pending by remember { mutableStateOf<Pair<String, String>?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val haptics = rememberHaptics()
    val nameSaved = t("settingsMore.workspaceNameSaved")
    val trimmedName = name.trim()

    fun shown(key: String, saved: String) = pending?.takeIf { it.first == key }?.second ?: saved

    fun save(key: String, value: String, onSaved: () -> Unit = {}) {
        pending = key to value
        coroutines.launch {
            try {
                val patch = buildJsonObject { put(key, value) }
                onCompanyUpdated(scope.repo.updateCompany(scope.companyId, patch))
                haptics.confirm()
                onSaved()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                scope.showMessage(cause.userMessage(locale))
            } finally {
                pending = null
            }
        }
    }

    SettingsCard(anchor = "workspace-name", title = t("settingsMore.workspaceBusinessTitle")) {
        OutlinedTextField(
            value = name,
            onValueChange = { name = it.take(COMPANY_NAME_MAX) },
            label = { Text(t("settingsMore.workspaceName")) },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
        )
        if (trimmedName != company.name) {
            Button(
                onClick = { save("name", trimmedName) { scope.showMessage(nameSaved) } },
                enabled = trimmedName.isNotEmpty() && pending == null,
                modifier = Modifier.padding(top = 10.dp),
            ) { Text(if (pending?.first == "name") t("common.saving") else t("common.save")) }
        }
        Spacer(Modifier.height(SETTING_GAP))
        SettingsRowAnchor(anchor = "time-zone") {
            val zone = shown("timezone", company.timezone)
            LabelAndHint(
                t("settingsMore.timezone"),
                t("settingsMore.timezoneDesc", "time" to rememberClock(zone, locale)),
            )
            TimezoneSelect(
                value = zone,
                onSelect = { save("timezone", it) },
                enabled = pending == null,
            )
        }
        Spacer(Modifier.height(SETTING_GAP))
        SettingsRowAnchor(anchor = "language") {
            LabelAndHint(
                t("settingsMore.automatedLanguageTitle"),
                t("settingsMore.automatedLanguageDesc"),
            )
            // A language this build has not heard of still shows as the chosen one.
            val languages = (MessageLocale.ALL + company.locale).distinct()
            val language = shown("locale", company.locale)
            SegmentedControl(
                segments = languages.map { Segment(it, MessageLocale.label(it)) },
                selected = language,
                onSelect = { if (it != language && pending == null) save("locale", it) },
                size = SegmentedSize.Sm,
                fill = true,
            )
        }
    }
}

/** The time in [timezone], kept up to date while it is on screen. */
@Composable
private fun rememberClock(timezone: String, locale: String?): String {
    val now by produceState(ZonedDateTime.now()) {
        while (true) {
            value = ZonedDateTime.now()
            delay(15_000)
        }
    }
    val zone = runCatching { ZoneId.of(timezone) }.getOrDefault(ZoneId.systemDefault())
    return TimestampFormat.clock(now.withZoneSameInstant(zone), locale)
}

/**
 * The two things that happen only on a first text: signing it (#393) and
 * asking before it goes out at night (#225).
 *
 * The night switch turns off a question, never quiet hours. Automatic texts
 * wait for the customer's morning whatever it says, so its words say so.
 */
@Composable
private fun NewCustomerCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    // The server's wording, so what is shown here is what goes out.
    val suffix = company.first_message_identification_suffix?.trim().orEmpty()

    SettingsCard(anchor = "signature", title = t("settingsMore.newCustomerTitle")) {
        CompanySwitchRow(
            scope = scope,
            settingKey = "first_message_identification",
            saved = company.first_message_identification,
            onByDefault = false,
            label = t("settingsMore.signFirstText"),
            supporting = t("settingsMore.signFirstTextSupporting"),
            onCompanyUpdated = onCompanyUpdated,
        ) { on ->
            if (on && suffix.isNotEmpty()) {
                ReadOnlyLine(t("settingsMore.signaturePreview", "suffix" to suffix))
            }
        }
        Spacer(Modifier.height(SETTING_GAP))
        SettingsRowAnchor(anchor = "night-texting") {
            CompanySwitchRow(
                scope = scope,
                settingKey = "quiet_hours_confirm_enabled",
                saved = company.quiet_hours_confirm_enabled,
                onByDefault = true,
                label = t("settingsMore.nightTextTitle"),
                supporting = t("settingsMore.nightTextDesc"),
                onCompanyUpdated = onCompanyUpdated,
            ) { on ->
                if (!on) ReadOnlyLine(t("settingsMore.nightTextOff"))
            }
        }
    }
}

/** What carriers have on file. */
@Composable
private fun BusinessIdentificationRow(details: List<Pair<String, String>>, onOpenNumbers: () -> Unit) {
    var isOpen by remember { mutableStateOf(false) }
    SettingsRowAnchor("business-identification") {
        ItemRow(
            t("settingsMore.businessIdCard"),
            detail = plain(details.first().second),
            onOpen = { isOpen = true },
        )
    }
    if (!isOpen) return
    SettingSheet(
        title = t("settingsMore.businessIdCard"),
        body = plain(t("settingsMore.businessIdCardDesc")),
        onDismiss = { isOpen = false },
    ) {
        details.forEach { (label, value) ->
            Row(Modifier.padding(vertical = 3.dp)) {
                ReadOnlyLine(label, Modifier.width(110.dp))
                Spacer(Modifier.width(12.dp))
                Text(
                    value,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        SecondaryButton(
            onClick = {
                isOpen = false
                onOpenNumbers()
            },
            modifier = Modifier.padding(top = 12.dp),
        ) { Text(t("settingsMore.manageRegistration")) }
    }
}

/** Each detail on file with its label; the ones left blank are dropped. */
@Composable
private fun identityRows(brand: RegistrationDetail, country: String): List<Pair<String, String>> {
    fun field(key: String): String = brand.data?.get(key)?.jsonPrimitive?.content.orEmpty()

    val legalName = if (brand.sole_proprietor) {
        "${field("firstName")} ${field("lastName")}".trim()
    } else {
        field("companyName")
    }
    val identifierLabel =
        if (country == "US") t("settingsMore.einLabel") else t("settingsMore.businessNumberLabel")
    val address = listOf("street", "city", "state", "postalCode")
        .map(::field)
        .filter { it.isNotEmpty() }
        .joinToString(", ")

    return listOf(
        t("settingsMore.legalName") to legalName,
        identifierLabel to if (brand.sole_proprietor) "" else field("ein"),
        t("settingsMore.addressLabel") to address,
        t("settingsMore.websiteLabel") to field("website"),
        t("settingsMore.contactLabel") to field("email"),
    ).filter { it.second.isNotEmpty() }
}
