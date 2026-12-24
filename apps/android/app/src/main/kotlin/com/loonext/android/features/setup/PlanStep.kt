package com.loonext.android.features.setup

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
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.FAIR_USE_URL
import com.loonext.android.features.settings.LabeledSwitchRow
import com.loonext.android.features.settings.PLAN_PRICE_CENTS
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
    val movingNumber: String?,
)

/** The plan, what it costs, and Stripe's payment page in the browser. */
@Composable
internal fun PlanStep(
    repo: SettingsRepository,
    companyId: String,
    onLoaded: (CompanyView) -> Unit,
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
            LoadState.Ready(loadOffer(repo, companyId).also { onLoaded(it.company) })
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

    SetupPage(t("setup.planTitle"), onSignOut) {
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
                        onLoaded(company)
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
        Note(t("setup.moneyBack"))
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
    val fee = formatMoney(US_REGISTRATION_FEE_CENTS.getValue(BillingCurrency.USD), BillingCurrency.USD, audience, locale)

    ChoiceCards(
        choices = PLANS.mapNotNull { id ->
            val facts = planFacts(id, company.billing_currency, company.country, locale) ?: return@mapNotNull null
            val currency = billingCurrencyOrNull(offer.currencies[id]) ?: audience
            val price = formatMoney(PLAN_PRICE_CENTS.getValue(currency).getValue(id), currency, audience, locale)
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
    Note(t("setup.plansInclude"))
    LinkButton(onClick = { openExternal(context, FAIR_USE_URL) }) { Text(t("setup.fairUse")) }

    Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(
                t("setup.yourNumber"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            val number = offer.movingNumber ?: company.chosen_number_e164
            if (number != null) {
                CopyablePhoneNumber(number, style = MaterialTheme.typography.bodyLarge)
            } else {
                Text(t("setup.numberInAreaCode", "code" to company.requested_area_code), style = MaterialTheme.typography.bodyLarge)
            }
        }
        if (offer.movingNumber == null) {
            SecondaryButton(onClick = onChangeNumber, enabled = enabled, compact = true) { Text(t("setup.change")) }
        }
    }

    if (company.country == "CA") {
        LabeledSwitchRow(
            label = t("setup.usTexting"),
            supporting = t("setup.usTextingNote", "fee" to fee),
            checked = company.us_texting_enabled,
            onCheckedChange = onUsTexting,
            enabled = enabled,
            modifier = Modifier.padding(top = 12.dp),
        )
    } else if (company.registration_fee_paid_at == null) {
        Note(t("setup.usFee", "fee" to fee))
    }

    Note(
        t(
            when {
                offer.movingNumber != null -> "setup.startsWhenMoved"
                company.country == "CA" -> "setup.startsCa"
                else -> "setup.startsUs"
            },
        ),
    )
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
        movingNumber = ports.await().data.firstOrNull { it.status != PortStatus.CANCELLED }?.phone_e164,
    )
}
