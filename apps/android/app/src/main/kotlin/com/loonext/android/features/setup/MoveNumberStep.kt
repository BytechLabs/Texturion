package com.loonext.android.features.setup

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.features.settings.DayField
import com.loonext.android.features.settings.DayPicker
import com.loonext.android.features.settings.LabeledSwitchRow
import com.loonext.android.features.settings.PortForm
import com.loonext.android.features.settings.PortFormFields
import com.loonext.android.features.settings.needsTransferPin
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.core.time.TimestampFormat
import java.time.LocalDate
import java.util.UUID

private enum class MovePage { CARRIER, ADDRESS, TIMING }

private val ADDRESS_FIELDS = setOf(
    "service_street", "service_extended", "service_locality", "service_admin_area", "service_postal_code",
)

/** What the other carrier checks before letting the number go, then when it should move. */
@Composable
internal fun MoveNumberStep(
    repo: SettingsRepository,
    moving: MovingNumber,
    company: CompanyView,
    authorizedPerson: String,
    onBack: () -> Unit,
    onBeforeSave: suspend () -> Unit,
    onDone: () -> Unit,
    onSignOut: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val step = rememberStepAttempt()
    val idempotencyKey = remember { UUID.randomUUID().toString() }
    var page by remember { mutableStateOf(MovePage.CARRIER) }
    var form by remember { mutableStateOf(PortForm(entityName = company.name, authPersonName = authorizedPerson)) }
    var day by remember { mutableStateOf<String?>(null) }
    var wantsTemporaryNumber by remember { mutableStateOf(false) }
    val isWireless = moving.check.is_wireless
    val country = moving.check.country ?: company.country

    fun text(key: String, vararg vars: Pair<String, String>) = AppStrings.translate(locale, key, mapOf(*vars))

    fun open(next: MovePage) {
        step.error = null
        page = next
    }

    @Composable
    fun fields(shows: (String) -> Boolean) = PortFormFields(
        form = form,
        onForm = {
            form = it
            step.error = null
        },
        asksForPin = isWireless,
        country = country,
        enabled = !step.saving,
        intro = null,
        asksForExtras = true,
        shows = shows,
    )

    when (page) {
        MovePage.CARRIER -> SetupPage(
            t("setup.moveCarrierTitle"), onSignOut, onBack, note = t("settingsMore.portFormIntro"),
        ) {
            fields { it !in ADDRESS_FIELDS }
            if (!moving.check.messaging_capable) Note(t("settingsMore.mayNotText"))
            ContinueButton(step) {
                when {
                    !form.hasAccount() -> text("setup.moveCarrierMissing")
                    needsTransferPin(country, isWireless) && !form.hasPin() -> text("setup.movePinMissing")
                    else -> null.also { open(MovePage.ADDRESS) }
                }
            }
        }

        MovePage.ADDRESS -> SetupPage(
            t("setup.moveAddressTitle"), onSignOut, { open(MovePage.CARRIER) }, note = t("setup.moveAddressNote"),
        ) {
            fields { it in ADDRESS_FIELDS }
            ContinueButton(step) {
                if (form.hasAddress()) {
                    null.also { open(MovePage.TIMING) }
                } else {
                    val isUs = country == "US"
                    text(
                        "setup.moveAddressMissing",
                        "region" to text(if (isUs) "settingsMore.stateLabel" else "settingsMore.provinceLabel").lowercase(),
                        "postal" to if (isUs) text("settingsMore.zipLabel") else text("settingsMore.postalLabel").lowercase(),
                    )
                }
            }
        }

        MovePage.TIMING -> SetupPage(
            t("setup.moveTimingTitle"),
            onSignOut,
            onBack = { open(MovePage.ADDRESS) }.takeUnless { step.saving },
            note = t("setup.moveTimingNote"),
        ) {
            SwitchDay(day, onDay = { day = it }, enabled = !step.saving)
            LabeledSwitchRow(
                label = t("settingsMore.wantBridge"),
                checked = wantsTemporaryNumber,
                onCheckedChange = { wantsTemporaryNumber = it },
                enabled = !step.saving,
                modifier = Modifier.padding(top = 8.dp),
            )
            Note(t("setup.moveNote"))
            ContinueButton(step) {
                onBeforeSave()
                repo.createPort(
                    company.id,
                    idempotencyKey,
                    form.createBody(moving.e164, isWireless, wantsTemporaryNumber, day),
                )
                null.also { onDone() }
            }
        }
    }
}

@Composable
private fun SwitchDay(day: String?, onDay: (String?) -> Unit, enabled: Boolean) {
    var isPicking by remember { mutableStateOf(false) }
    val locale = LocalAppLocale.current
    DayField(
        label = t("setup.moveDate"),
        day = day?.let { TimestampFormat.weekdayDate(LocalDate.parse(it), includeYear = true, locale = locale) }
            ?: t("thread.pickADate"),
        onClick = { isPicking = true },
        modifier = Modifier.fillMaxWidth(),
        enabled = enabled,
    )
    if (day != null) {
        SecondaryButton(onClick = { onDay(null) }, enabled = enabled, compact = true) {
            Text(t("contactsTasks.removeDate"))
        }
    }
    if (isPicking) {
        DayPicker(
            day = day.orEmpty(),
            onPick = {
                onDay(it)
                isPicking = false
            },
            onDismiss = { isPicking = false },
            earliest = LocalDate.now(),
        )
    }
}
