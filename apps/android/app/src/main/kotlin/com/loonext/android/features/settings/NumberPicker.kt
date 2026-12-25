package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.assertAboveIme
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.userMessage
import java.io.Serializable
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

private const val TYPING_PAUSE_MS = 300L
private const val MIN_SEARCH_DIGITS = 2
private const val MAX_SEARCH_DIGITS = 7
private const val NUMBERS_AT_FIRST = 5
private const val NUMBERS_PER_MORE = 10

/** A number to order. [e164] is null in Canada, where carriers show the digits only once it's yours. */
data class NumberPick(val country: String, val areaCode: String, val e164: String? = null) : Serializable

/** What one search found. */
private data class NumberOffer(
    val area: AreaCode,
    val digits: String?,
    val result: AvailableNumbersResult,
    val isNearby: Boolean,
)

fun areaCodeOf(e164: String): String = e164.substring(2, 5)

private fun searchable(digits: String?): String? = digits?.takeIf { it.length >= MIN_SEARCH_DIGITS }

/**
 * Finds a number by city or area code. The first one is picked, so agreeing takes no press.
 * [onSelect] gets null once the search no longer covers the last pick.
 */
@Composable
fun NumberPicker(
    repo: SettingsRepository,
    /** The workspace's own country once it has a number. Null searches both. */
    country: String?,
    startAt: String,
    selected: NumberPick?,
    onSelect: (NumberPick?) -> Unit,
    enabled: Boolean = true,
) {
    val locale = LocalAppLocale.current
    var search by rememberSaveable { mutableStateOf(startAt) }
    var digits by rememberSaveable { mutableStateOf<String?>(null) }
    var places by remember { mutableStateOf<LoadState<List<AreaCode>>>(LoadState.Loading) }
    var offer by remember { mutableStateOf<LoadState<NumberOffer>>(LoadState.Loading) }
    var tries by remember { mutableIntStateOf(0) }

    val typed = search.trim()
    val area = (places as? LoadState.Ready)?.value?.find { it.code == typed }

    LaunchedEffect(typed, country, locale, tries) {
        if (typed.isEmpty()) {
            places = LoadState.Ready(emptyList())
            return@LaunchedEffect
        }
        if (typed != startAt) delay(TYPING_PAUSE_MS)
        places = load(locale) { repo.areaCodes(typed, country, locale) }
    }

    val wantedDigits = searchable(digits)
    LaunchedEffect(area, wantedDigits, tries) {
        if (area == null) return@LaunchedEffect
        if (wantedDigits != null) delay(TYPING_PAUSE_MS)
        if ((offer as? LoadState.Ready)?.value?.area != area) offer = LoadState.Loading
        offer = load(locale) {
            val exact = repo.availableNumbers(area.country, area.code, contains = wantedDigits)
            val isNearby = !exact.masked && exact.data.isEmpty()
            val result = if (isNearby) {
                repo.availableNumbers(area.country, area.code, bestEffort = true, contains = wantedDigits)
            } else {
                exact
            }
            NumberOffer(area, wantedDigits, result, isNearby)
        }
    }

    val currentOffer = (offer as? LoadState.Ready)?.value?.takeIf { it.area == area && it.digits == wantedDigits }
    LaunchedEffect(currentOffer) {
        if (currentOffer != null && selected == null) onSelect(currentOffer.firstPick())
    }

    Column {
        OutlinedTextField(
            value = search,
            onValueChange = {
                search = it
                if (selected != null) onSelect(null)
            },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            enabled = enabled,
            label = { Text(t("numberPicker.areaCode")) },
            placeholder = {
                val isCanadian = (country ?: Locale.getDefault().country) == "CA"
                Text(t(if (isCanadian) "numberPicker.exampleCa" else "numberPicker.exampleUs"))
            },
            supportingText = area?.let { { Text(it.region) } },
        )
        when (val found = places) {
            is LoadState.Loading -> Finding()
            is LoadState.Failed -> LoadError(found.message, onRetry = { tries++ }, variant = LoadErrorVariant.Inline)
            is LoadState.Ready -> when {
                area != null -> Numbers(
                    offer = offer,
                    digits = digits,
                    onDigits = {
                        digits = it
                        if (selected != null && searchable(it) != wantedDigits) onSelect(null)
                    },
                    selected = selected,
                    onSelect = onSelect,
                    onRetry = { tries++ },
                    enabled = enabled,
                )

                typed.isNotEmpty() && found.value.isEmpty() -> Quiet(t("numberPicker.noMatch"))

                else -> found.value.forEach { place ->
                    SecondaryButton(onClick = { search = place.code }, enabled = enabled, compact = true) {
                        Text("(${place.code}) ${place.region}")
                    }
                }
            }
        }
    }
}

@Composable
private fun Numbers(
    offer: LoadState<NumberOffer>,
    digits: String?,
    onDigits: (String) -> Unit,
    selected: NumberPick?,
    onSelect: (NumberPick) -> Unit,
    onRetry: () -> Unit,
    enabled: Boolean,
) {
    when (offer) {
        is LoadState.Loading -> Finding()
        is LoadState.Failed -> LoadError(offer.message, onRetry = onRetry, variant = LoadErrorVariant.Inline)
        is LoadState.Ready -> {
            val (area, _, result, isNearby) = offer.value
            if (result.masked) {
                Text(
                    t(if (isNearby) "numberPicker.assignedNearby" else "numberPicker.assigned", "code" to area.code),
                    style = MaterialTheme.typography.bodyLarge,
                    modifier = Modifier.padding(top = 12.dp),
                )
                if (!isNearby) Quiet(t("numberPicker.assignedNote", "code" to area.code))
                return
            }
            val numbers = result.withPick(selected)
            var shown by rememberSaveable(area) { mutableIntStateOf(NUMBERS_AT_FIRST) }
            when {
                numbers.isEmpty() && digits.isNullOrEmpty() -> Quiet(t("numberPicker.none"))
                numbers.isEmpty() -> Quiet(t("numberPicker.noneWithDigits", "digits" to digits.orEmpty()))
                isNearby -> Quiet(t("numberPicker.nearby", "code" to area.code))
            }
            ChoiceCards(
                choices = numbers.take(shown).map { number ->
                    Choice(
                        value = number.phone_number,
                        label = formatPhone(number.phone_number),
                        trailing = number.region?.takeIf { isNearby },
                        phoneNumber = number.phone_number,
                    )
                },
                selected = selected?.e164,
                onSelect = { onSelect(NumberPick(area.country, areaCodeOf(it), it)) },
                enabled = enabled,
            )
            if (numbers.size > shown) {
                SecondaryButton(onClick = { shown += NUMBERS_PER_MORE }, enabled = enabled, compact = true) {
                    Text(t("numberPicker.more"))
                }
            }
            if (digits == null) {
                SecondaryButton(onClick = { onDigits("") }, enabled = enabled, compact = true) { Text(t("numberPicker.byDigits")) }
            } else {
                val focus = remember { FocusRequester() }
                LaunchedEffect(Unit) { if (digits.isEmpty()) focus.requestFocus() }
                OutlinedTextField(
                    value = digits,
                    onValueChange = { typed -> onDigits(typed.filter(Char::isDigit).take(MAX_SEARCH_DIGITS)) },
                    modifier = Modifier.fillMaxWidth().focusRequester(focus),
                    singleLine = true,
                    enabled = enabled,
                    label = { Text(t("numberPicker.digits")) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
            }
        }
    }
}

@Composable
private fun Finding() {
    Box(Modifier.fillMaxWidth().heightIn(min = 240.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
}

@Composable
private fun Quiet(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(vertical = 6.dp),
    )
}

private fun NumberOffer.firstPick(): NumberPick? =
    if (result.masked) {
        NumberPick(area.country, area.code)
    } else {
        result.data.firstOrNull()?.let { NumberPick(area.country, areaCodeOf(it.phone_number), it.phone_number) }
    }

/** The list, with a number picked earlier on top when this search didn't return it. */
private fun AvailableNumbersResult.withPick(pick: NumberPick?): List<AvailableNumber> {
    val e164 = pick?.e164
    if (e164 == null || data.any { it.phone_number == e164 }) return data
    return listOf(AvailableNumber(e164)) + data
}

private suspend fun <T> load(locale: String, read: suspend () -> T): LoadState<T> =
    try {
        LoadState.Ready(read())
    } catch (cause: CancellationException) {
        throw cause
    } catch (cause: Exception) {
        LoadState.Failed(cause.userMessage(locale))
    }

/** [NumberPicker] for a workspace that already pays. [onPick] places the order. */
@Composable
fun NumberPickerDialog(
    scope: SettingsScope,
    country: String,
    initialAreaCode: String?,
    title: String,
    pending: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onPick: (NumberPick) -> Unit,
    note: String? = null,
) {
    var pick by remember { mutableStateOf<NumberPick?>(null) }
    AlertDialog(
        onDismissRequest = { if (!pending) onDismiss() },
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()).assertAboveIme("dialog")) {
                note?.let { ReadOnlyLine(it, Modifier.padding(bottom = 12.dp)) }
                NumberPicker(
                    repo = scope.repo,
                    country = country,
                    startAt = initialAreaCode.orEmpty(),
                    selected = pick,
                    onSelect = { pick = it },
                    enabled = !pending,
                )
                InlineError(error)
            }
        },
        confirmButton = {
            Button(onClick = { pick?.let(onPick) }, enabled = pick != null && !pending) {
                Text(t(if (pending) "numberPicker.ordering" else "numberPicker.order"))
            }
        },
        dismissButton = {
            SecondaryButton(onClick = onDismiss, enabled = !pending) { Text(t("common.cancel")) }
        },
    )
}
