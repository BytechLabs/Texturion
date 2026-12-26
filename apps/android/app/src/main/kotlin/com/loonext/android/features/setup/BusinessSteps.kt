package com.loonext.android.features.setup

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.features.settings.NumberPick
import com.loonext.android.features.settings.NumberPicker
import com.loonext.android.features.settings.PortabilityCheck
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.areaCodeOf
import com.loonext.android.features.settings.normalizeNanpInput
import com.loonext.android.features.settings.portRefusal
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

private const val MAX_NAME = 200

/** What the business is called. */
@Composable
internal fun NameStep(
    name: String,
    onName: (String) -> Unit,
    onContinue: () -> Unit,
    /** Somebody without a workspace may have meant to join one. */
    canJoinTeam: Boolean,
    onBack: (() -> Unit)?,
    onSignOut: () -> Unit,
) {
    val locale = LocalAppLocale.current
    var error by remember { mutableStateOf<String?>(null) }

    fun submit() {
        if (name.isBlank()) error = AppStrings.translate(locale, "setup.nameMissing") else onContinue()
    }

    SetupPage(t("setup.nameTitle"), onSignOut, onBack) {
        OutlinedTextField(
            value = name,
            onValueChange = {
                onName(it.take(MAX_NAME))
                error = null
            },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            label = { Text(t("setup.name")) },
            isError = error != null,
            supportingText = error?.let { { Text(it) } },
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Words,
                imeAction = ImeAction.Next,
            ),
            keyboardActions = KeyboardActions(onNext = { submit() }),
        )
        Button(onClick = ::submit, modifier = Modifier.fillMaxWidth().padding(top = 16.dp)) {
            Text(t("setup.continue"))
        }
        if (canJoinTeam) Note(t("setup.joiningTeam"))
    }
}

/** A new number near them, already picked. */
@Composable
internal fun NumberStep(
    repo: SettingsRepository,
    pick: NumberPick?,
    onPick: (NumberPick?) -> Unit,
    onContinue: suspend (NumberPick) -> Unit,
    onUseOwn: () -> Unit,
    onBack: () -> Unit,
    onSignOut: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val step = rememberStepAttempt()
    var startAt by rememberSaveable { mutableStateOf(pick?.areaCode) }

    LaunchedEffect(Unit) {
        if (startAt != null) return@LaunchedEffect
        // Without an answer the search starts empty, and they type where they are.
        startAt = runCatching { repo.areaCodes(locale = locale) }.getOrNull()?.firstOrNull()?.code.orEmpty()
    }

    SetupPage(t("setup.numberTitle"), onSignOut, onBack) {
        val start = startAt
        if (start == null) {
            Box(Modifier.fillMaxWidth().heightIn(min = 300.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
        } else {
            NumberPicker(
                repo = repo,
                country = null,
                startAt = start,
                selected = pick,
                onSelect = {
                    onPick(it)
                    if (it != null) step.error = null
                },
                enabled = !step.saving,
                onUseOwn = onUseOwn,
            )
        }
        ContinueButton(step) {
            if (pick == null) AppStrings.translate(locale, "setup.numberMissing") else null.also { onContinue(pick) }
        }
        Note(t("setup.emergencyCalls"))
    }
}

/** The number they already have at another carrier. */
@Composable
internal fun OwnNumberStep(
    repo: SettingsRepository,
    number: String,
    onNumber: (String) -> Unit,
    /** Checks that [e164] can come over, and goes on when it can. */
    onMove: suspend (place: NumberPick, e164: String) -> PortabilityCheck,
    onBack: () -> Unit,
    onSignOut: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val step = rememberStepAttempt()
    /** Why the other carrier won't let this number go. */
    var refusal by remember { mutableStateOf<String?>(null) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (number.isEmpty()) focus.requestFocus() }

    fun text(key: String) = AppStrings.translate(locale, key)

    /** What stops the number from coming over, or null once it's on its way. */
    suspend fun move(): String? {
        val e164 = normalizeNanpInput(number) ?: return text("setup.ownNumberInvalid")
        val areaCode = areaCodeOf(e164)
        val place = repo.areaCodes(areaCode, locale = locale).find { it.code == areaCode }
            ?: return text("setup.ownNumberTollFree")
        val check = onMove(NumberPick(place.country, areaCode), e164)
        if (!check.portable) refusal = portRefusal(check.reason, locale)
        return null
    }

    SetupPage(t("setup.ownNumberTitle"), onSignOut, onBack) {
        OutlinedTextField(
            value = number,
            onValueChange = {
                onNumber(it)
                step.error = null
                refusal = null
            },
            modifier = Modifier.fillMaxWidth().focusRequester(focus),
            singleLine = true,
            enabled = !step.saving,
            label = { Text(t("setup.ownNumber")) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
        )
        val reason = refusal
        if (reason != null) {
            Text(reason, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 12.dp))
            Button(onClick = onBack, modifier = Modifier.fillMaxWidth().padding(top = 16.dp)) {
                Text(t("setup.newNumberInstead"))
            }
        } else {
            Note(t("setup.ownNumberNote"))
            ContinueButton(step) { move() }
        }
    }
}

/** One press of Continue: busy while it runs, and what went wrong after. */
internal class StepAttempt(private val scope: CoroutineScope, private val locale: String) {
    var saving by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)

    fun run(action: suspend () -> String?) {
        saving = true
        error = null
        scope.launch {
            try {
                error = action()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }
}

@Composable
internal fun rememberStepAttempt(): StepAttempt {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    return remember(scope, locale) { StepAttempt(scope, locale) }
}

/** [action] returns what to fix, or null when it went through. */
@Composable
internal fun ContinueButton(step: StepAttempt, action: suspend () -> String?) {
    InlineError(step.error)
    Button(
        onClick = { step.run(action) },
        modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
        enabled = !step.saving,
    ) {
        Text(t(if (step.saving) "setup.saving" else "setup.continue"))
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
