package com.loonext.android.features.setup

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.allows
import com.loonext.android.features.settings.FAIR_USE_URL
import com.loonext.android.features.settings.LabeledSwitchRow
import com.loonext.android.features.settings.PLAN_PRICE_CENTS
import com.loonext.android.features.settings.PortRequest
import com.loonext.android.features.settings.PortStatus
import com.loonext.android.features.settings.SettingsRepository
import com.loonext.android.features.settings.US_REGISTRATION_FEE_CENTS
import com.loonext.android.features.settings.billingCurrencyOrNull
import com.loonext.android.features.settings.currencyForCountry
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.features.settings.openExternal
import com.loonext.android.features.settings.planFacts
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.CopyablePhoneNumber
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val PAID_RECHECK_MS = 2_000L
private val PLANS = listOf("starter", "pro")

private data class Offer(
    val company: CompanyView,
    /** What each plan would be charged in. */
    val currencies: Map<String, String>,
    /** Their own number, on its way from another carrier. */
    val moving: PortRequest?,
) {
    /** A number on the move can be swapped while its request can still be withdrawn. */
    val canChangeNumber get() = moving == null || moving.allowed_actions.allows("cancel")
}

/** The plan, what it costs, and Stripe's payment page in the browser. */
@Composable
internal fun PlanStep(
    repo: SettingsRepository,
    companyId: String,
    onLoaded: (CompanyView, moving: PortRequest?) -> Unit,
    onChangeNumber: () -> Unit,
    /** Looks again whether the workspace is paid for, which ends setup. */
    onRecheck: suspend () -> Unit,
    onSignOut: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var offer by remember { mutableStateOf<LoadState<Offer>>(LoadState.Loading) }
    var tries by remember { mutableIntStateOf(0) }
    var plan by rememberSaveable { mutableStateOf(PLANS.first()) }
    var paymentId by rememberSaveable { mutableStateOf<String?>(null) }
    var isPaid by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun attempt(action: suspend () -> Unit) {
        busy = true
        error = null
        scope.launch {
            try {
                action()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                busy = false
            }
        }
    }

    LaunchedEffect(companyId, tries) {
        offer = LoadState.Loading
        offer = try {
            LoadState.Ready(loadOffer(repo, companyId).also { onLoaded(it.company, it.moving) })
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            LoadState.Failed(cause.userMessage(locale))
        }
    }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        val opened = paymentId
        if (opened != null && !isPaid && !busy) attempt { isPaid = repo.confirmCheckout(companyId, opened) }
    }

    LaunchedEffect(isPaid) {
        while (isPaid) {
            onRecheck()
            delay(PAID_RECHECK_MS)
        }
    }

    if (isPaid) {
        SetupPage(t("setup.paid"), onSignOut) { Waiting() }
        return
    }

    val canGoBack = !busy && (offer as? LoadState.Ready)?.value?.canChangeNumber == true
    SetupPage(t("setup.planTitle"), onSignOut, onBack = onChangeNumber.takeIf { canGoBack }) {
        when (val loaded = offer) {
            is LoadState.Loading -> Waiting()
            is LoadState.Failed -> LoadError(loaded.message, onRetry = { tries++ }, variant = LoadErrorVariant.Inline)
            is LoadState.Ready -> PlanFields(
                offer = loaded.value,
                plan = plan,
                onPlan = { plan = it },
                onChangeNumber = onChangeNumber,
                onUsTexting = { wanted ->
                    attempt {
                        val company = repo.updateCompany(companyId, buildJsonObject { put("us_texting_enabled", wanted) })
                        offer = LoadState.Ready(loaded.value.copy(company = company))
                        onLoaded(company, loaded.value.moving)
                    }
                },
                enabled = !busy,
            )
        }
        val ready = (offer as? LoadState.Ready)?.value ?: return@SetupPage
        InlineError(error)
        Button(
            onClick = {
                attempt {
                    val page = repo.checkout(companyId, plan, ready.currencies.getValue(plan))
                    paymentId = page.session_id
                    openExternal(context, page.url)
                }
            },
            modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
            enabled = !busy,
        ) { Text(t("setup.pay")) }
        Note(t("setup.cancelAnyTime"))
    }
}

@Composable
private fun ColumnScope.PlanFields(
    offer: Offer,
    plan: String,
    onPlan: (String) -> Unit,
    onChangeNumber: () -> Unit,
    onUsTexting: (Boolean) -> Unit,
    enabled: Boolean,
) {
    val locale = LocalAppLocale.current
    val context = LocalContext.current
    val company = offer.company
    val audience = currencyForCountry(company.country)
    fun currencyOf(planId: String) = billingCurrencyOrNull(offer.currencies[planId]) ?: audience
    fun priceOf(planId: String) = PLAN_PRICE_CENTS.getValue(currencyOf(planId)).getValue(planId)
    fun money(cents: Int) = formatMoney(cents, currencyOf(plan), audience, locale)
    val fee = US_REGISTRATION_FEE_CENTS.getValue(currencyOf(plan))
    val textsUs = company.country == "US" || company.us_texting_enabled
    val owesFee = textsUs && company.registration_fee_paid_at == null

    ChoiceCards(
        choices = PLANS.mapNotNull { id ->
            val facts = planFacts(id, company.billing_currency, company.country, locale) ?: return@mapNotNull null
            val price = formatMoney(priceOf(id), currencyOf(id), audience, locale)
            Choice(
                value = id,
                label = facts.name,
                description = t(
                    if (facts.numbers == 1) "setup.planFitsOneNumber" else "setup.planFits",
                    "seats" to facts.seats.toString(),
                    "numbers" to facts.numbers.toString(),
                ),
                trailing = t("setup.perMonth", "price" to price),
            )
        },
        selected = plan,
        onSelect = onPlan,
        enabled = enabled,
    )
    LinkButton(onClick = { openExternal(context, FAIR_USE_URL) }) { Text(t("setup.fairUse")) }

    Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(
                t("setup.yourNumber"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            val number = offer.moving?.phone_e164 ?: company.chosen_number_e164
            if (number != null) {
                CopyablePhoneNumber(number, style = MaterialTheme.typography.bodyLarge)
            } else {
                Text(t("setup.numberInAreaCode", "code" to company.requested_area_code), style = MaterialTheme.typography.bodyLarge)
            }
        }
        if (offer.canChangeNumber) {
            SecondaryButton(onClick = onChangeNumber, enabled = enabled, compact = true) { Text(t("setup.change")) }
        }
    }

    if (company.country == "CA") {
        LabeledSwitchRow(
            label = t("setup.usTexting"),
            supporting = if (owesFee) null else t("setup.usTextingNote", "fee" to money(fee)),
            checked = company.us_texting_enabled,
            onCheckedChange = onUsTexting,
            enabled = enabled,
            modifier = Modifier.padding(top = 12.dp),
        )
    }
    if (owesFee) AmountRow(t("setup.registrationFee"), money(fee), Modifier.padding(top = 12.dp))
    val dueToday = priceOf(plan) + if (owesFee) fee else 0
    AmountRow(t("setup.dueToday"), money(dueToday), Modifier.padding(top = 8.dp), FontWeight.SemiBold)

    when {
        offer.moving != null -> Note(t("setup.startsWhenMoved"))
        textsUs -> Note(t("setup.usTextingStarts"))
    }
}

@Composable
private fun AmountRow(label: String, amount: String, modifier: Modifier, weight: FontWeight = FontWeight.Normal) {
    Row(
        modifier.fillMaxWidth().semantics(mergeDescendants = true) {},
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, fontWeight = weight)
        Text(amount, style = MaterialTheme.typography.bodyLarge, fontWeight = weight)
    }
}

@Composable
private fun Waiting() {
    Box(Modifier.fillMaxWidth().heightIn(min = 300.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
}

private suspend fun loadOffer(repo: SettingsRepository, companyId: String): Offer = coroutineScope {
    val company = async { repo.company(companyId) }
    val currencies = async { repo.checkoutCurrencies(companyId) }
    val ports = async { repo.ports(companyId) }
    Offer(
        company = company.await(),
        currencies = currencies.await(),
        moving = ports.await().data.firstOrNull { it.status != PortStatus.CANCELLED },
    )
}
