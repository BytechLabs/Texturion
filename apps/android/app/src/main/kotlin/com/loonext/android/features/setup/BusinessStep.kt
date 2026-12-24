package com.loonext.android.features.setup

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.features.settings.NumberPick
import com.loonext.android.features.settings.NumberPicker
import com.loonext.android.features.settings.PortabilityCheck
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.areaCodeOf
import com.loonext.android.features.settings.normalizeNanpInput
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private const val MAX_NAME = 200

/** The business's name and its number: a new one near here, already picked, or the one it has. */
@Composable
internal fun BusinessStep(
    repo: SettingsRepository,
    /** Set once the workspace is made. It can be changed until it's paid for. */
    company: CompanyView?,
    onContinue: suspend (name: String, number: NumberPick) -> Unit,
    /** Checks that [e164] can come over, and goes on when it can. */
    onMoveNumber: suspend (name: String, place: NumberPick, e164: String) -> PortabilityCheck,
    onBack: (() -> Unit)?,
    onSignOut: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val scope = rememberCoroutineScope()
    var name by rememberSaveable { mutableStateOf(company?.name.orEmpty()) }
    var nameError by remember { mutableStateOf<String?>(null) }
    var startAt by rememberSaveable { mutableStateOf(company?.requested_area_code) }
    var pick by rememberSaveable {
        mutableStateOf(company?.let { NumberPick(it.country, it.requested_area_code, it.chosen_number_e164) })
    }
    var bringsNumber by rememberSaveable { mutableStateOf(false) }
    var ownNumber by rememberSaveable { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        if (startAt != null) return@LaunchedEffect
        // Without an answer the search starts empty, and they type where they are.
        startAt = runCatching { repo.areaCodes(locale = locale) }.getOrNull()?.firstOrNull()?.code.orEmpty()
    }

    fun text(key: String) = AppStrings.translate(locale, key)

    /** What stops their own number from coming over, or null once it's on its way. */
    suspend fun bringNumber(): String? {
        val e164 = normalizeNanpInput(ownNumber) ?: return text("setup.ownNumberInvalid")
        val areaCode = areaCodeOf(e164)
        val place = repo.areaCodes(areaCode, locale = locale).find { it.code == areaCode }
            ?: return text("setup.ownNumberTollFree")
        val check = onMoveNumber(name.trim(), NumberPick(place.country, areaCode), e164)
        return if (check.portable) null else check.reason ?: text("settingsMore.notPortable")
    }

    fun submit() {
        nameError = if (name.isBlank()) text("setup.nameMissing") else null
        val number = pick
        error = if (!bringsNumber && number == null) text("setup.numberMissing") else null
        if (nameError != null || error != null) return
        saving = true
        scope.launch {
            try {
                if (bringsNumber) error = bringNumber() else onContinue(name.trim(), requireNotNull(number))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    SetupPage(t("setup.title"), onSignOut, onBack) {
        OutlinedTextField(
            value = name,
            onValueChange = {
                name = it.take(MAX_NAME)
                nameError = null
            },
            modifier = Modifier.fillMaxWidth().padding(bottom = 16.dp),
            singleLine = true,
            enabled = !saving,
            label = { Text(t("setup.name")) },
            isError = nameError != null,
            supportingText = nameError?.let { { Text(it) } },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
        val start = startAt
        if (bringsNumber) {
            val focus = remember { FocusRequester() }
            LaunchedEffect(Unit) { if (ownNumber.isEmpty()) focus.requestFocus() }
            OutlinedTextField(
                value = ownNumber,
                onValueChange = {
                    ownNumber = it
                    error = null
                },
                modifier = Modifier.fillMaxWidth().focusRequester(focus),
                singleLine = true,
                enabled = !saving,
                label = { Text(t("setup.ownNumber")) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            )
            Note(t("setup.ownNumberNote"))
        } else if (start == null) {
            Box(Modifier.fillMaxWidth().heightIn(min = 300.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
        } else {
            NumberPicker(
                repo = repo,
                country = null,
                startAt = start,
                selected = pick,
                onSelect = {
                    pick = it
                    if (it != null) error = null
                },
                enabled = !saving,
            )
        }
        SecondaryButton(
            onClick = {
                bringsNumber = !bringsNumber
                error = null
            },
            enabled = !saving,
            compact = true,
        ) { Text(t(if (bringsNumber) "setup.useNewNumber" else "setup.useOwnNumber")) }
        InlineError(error)
        Button(onClick = ::submit, modifier = Modifier.fillMaxWidth().padding(top = 12.dp), enabled = !saving) {
            Text(t(if (saving) "setup.saving" else "setup.continue"))
        }
        Note(t("contactsTasks.emergencyCallsUnavailable"))
        if (company == null) Note(t("setup.joiningTeam"))
    }
}

@Composable
internal fun Note(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(top = 8.dp),
    )
}
