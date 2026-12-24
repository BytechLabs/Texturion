package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.PrepayOffer
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Stripe tells our server about a payment a moment after its page closes. */
private const val PAID_CHECK_MS = 2_000L
private const val PAID_CHECKS = 10

internal data class PrepaidYearFigures(
    val price: Int,
    val monthlyTotal: Int,
    val saving: Int,
    val perDay: Int,
    val currency: BillingCurrency,
) {
    fun money(cents: Int, locale: String) = formatMoney(cents, currency, locale = locale)
}

/** The offer in cents, or null when there is none to make. */
internal fun prepaidYearFigures(offer: PrepayOffer): PrepaidYearFigures? {
    val currency = billingCurrencyOrNull(offer.currency) ?: return null
    val price = offer.price_cents ?: return null
    val monthlyTotal = (offer.monthly_cents ?: return null) * offer.months
    val saving = monthlyTotal - price
    if (!offer.eligible || saving <= 0) return null
    return PrepaidYearFigures(price, monthlyTotal, saving, (price / 365.0).roundToInt(), currency)
}

/**
 * Paying for a year up front (D107). The server decides who may, so this shows nothing
 * until it has said yes, and no error when it can't be asked: it is only an offer.
 */
@Composable
internal fun PrepaidYearCard(scope: SettingsScope, canBuy: Boolean) {
    val context = LocalContext.current
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    var offer by remember(scope.companyId) { mutableStateOf<PrepayOffer?>(null) }
    var isPaying by rememberSaveable { mutableStateOf(false) }
    var returns by remember { mutableIntStateOf(0) }
    var isOpening by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun pay() {
        isOpening = true
        error = null
        coroutines.launch {
            try {
                val page = scope.repo.buyPrepaidYear(scope.companyId)
                isPaying = true
                openExternal(context, page.url)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                isPaying = false
                error = cause.userMessage(locale)
            } finally {
                isOpening = false
            }
        }
    }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        if (isPaying) {
            isPaying = false
            returns++
        }
    }

    LaunchedEffect(scope.companyId, returns) {
        repeat(if (returns == 0) 1 else PAID_CHECKS) {
            try {
                offer = scope.repo.prepayOffer(scope.companyId)
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                // The next check may work, and an offer that can't be read is not shown.
            }
            if (offer?.open != null) return@LaunchedEffect
            delay(PAID_CHECK_MS)
        }
    }

    val shown = offer ?: return
    val paidUntil = TimestampFormat.longDate(shown.open?.granted_through, locale)
    val figures = prepaidYearFigures(shown).takeIf { canBuy }
    if (paidUntil == null && figures == null) return
    SettingsCard(
        title = if (paidUntil == null) {
            t("settingsMore.prepaidYearTitle")
        } else {
            t("settingsMore.prepaidYearOpenTitle", "date" to paidUntil)
        },
        anchor = "prepaid-year",
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (figures != null) {
                Text(
                    t(
                        "settingsMore.prepaidYearOffer",
                        "price" to figures.money(figures.price, locale),
                        "monthly" to figures.money(figures.monthlyTotal, locale),
                        "months" to shown.months.toString(),
                        "perDay" to figures.money(figures.perDay, locale),
                        "saving" to figures.money(figures.saving, locale),
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            Text(
                t("settingsMore.prepaidYearExtras"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (figures != null) {
                SecondaryButton(onClick = ::pay, enabled = !isOpening) {
                    Text(t("settingsMore.prepaidYearPayAction", "price" to figures.money(figures.price, locale)))
                }
                InlineError(error)
            }
        }
    }
}
