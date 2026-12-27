package com.loonext.android.features.quotes

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.RemoveCircleOutline
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.features.contacts.FormAddButton
import com.loonext.android.features.payments.Payments
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.features.thread.typedAmount
import com.loonext.android.ui.common.IconSize

/*
 * The one or several prices of a quote (D282), read and typed the same in a
 * conversation and on the customer's page.
 *
 * Mirrors apps/web/src/components/thread/quote-prices.tsx.
 */

/** "$450", or "$450 to $2,100". An amount stays in one piece where the line has to wrap. */
internal fun priceRange(lowest: Int, highest: Int?, currency: BillingCurrency, locale: String?): String {
    fun money(cents: Int) = formatMoney(cents, currency, locale = locale).replace(' ', '\u00A0')
    if (highest == null || highest <= lowest) return money(lowest)
    return AppStrings.translate(locale, "quotes.priceRange", mapOf("low" to money(lowest), "high" to money(highest)))
}

/** The prices they can still pick from. Once one is picked, the quote is that one. */
private val Quote.onOffer: List<QuoteOption>?
    get() = options?.takeIf { chosen_option == null }

data class OfferedPrice(val name: String, val amount: String)

/** What they are choosing between, to read out when they ring. */
internal fun Quote.pricesOnOffer(locale: String?): List<OfferedPrice>? =
    onOffer?.map { OfferedPrice(it.name, priceRange(it.amount_cents, null, money, locale)) }

/** How far it goes while they can still pick, then the one they picked. */
internal fun Quote.price(locale: String?): String =
    priceRange(amount_cents, onOffer?.maxOfOrNull { it.amount_cents }, money, locale)

/** One price as it is typed. The name is only asked for once there are several. */
internal data class TypedPrice(val name: String = "", val amount: String = "")

internal val ONE_PRICE = listOf(TypedPrice())

internal val TypedPricesSaver: Saver<List<TypedPrice>, Any> = listSaver(
    save = { prices -> prices.flatMap { listOf(it.name, it.amount) } },
    restore = { saved -> saved.chunked(2) { (name, amount) -> TypedPrice(name, amount) } },
)

internal fun typedPrices(quote: Quote): List<TypedPrice> =
    quote.onOffer?.map { TypedPrice(it.name, typedAmount(it.amount_cents)) }
        ?: listOf(TypedPrice(amount = typedAmount(quote.amount_cents)))

internal class ReadPrices(
    /** Null until every price has an amount. */
    val amountCents: Int?,
    val options: List<QuoteOption>?,
    /** What is still missing, in the order it is asked for. */
    val missing: String?,
) {
    fun price(currency: BillingCurrency, locale: String?): String? =
        amountCents?.let { lowest -> priceRange(lowest, options?.maxOf { it.amount_cents }, currency, locale) }
}

internal fun readPrices(prices: List<TypedPrice>, locale: String): ReadPrices {
    val options = prices.map { QuoteOption(it.name.trim(), Payments.parseAmountToCents(it.amount, locale) ?: 0) }
    val priced = options.all { it.amount_cents > 0 }
    val several = options.size > 1
    return ReadPrices(
        amountCents = if (priced) options.minOf { it.amount_cents } else null,
        options = options.takeIf { several },
        missing = when {
            !priced -> "quotes.needAmount"
            several && options.any { it.name.isEmpty() } -> "quotes.needPriceNames"
            else -> null
        },
    )
}

/** The amount, or two or three named ones the customer picks from. */
@Composable
internal fun QuotePrices(prices: List<TypedPrice>, onChange: (List<TypedPrice>) -> Unit) {
    fun change(at: Int, price: TypedPrice) = onChange(prices.mapIndexed { index, old -> if (index == at) price else old })
    val several = prices.size > 1
    val firstName = remember { FocusRequester() }
    var count by remember { mutableIntStateOf(prices.size) }
    LaunchedEffect(prices.size) {
        // The first price is the one with an amount and no name yet.
        if (count == 1 && prices.size == 2) firstName.requestFocus()
        count = prices.size
    }
    Column(Modifier.fillMaxWidth()) {
        if (several) {
            Row(horizontalArrangement = Arrangement.spacedBy(GAP)) {
                Heading(t("quotes.priceName"), Modifier.weight(1f))
                Heading(t("quotes.amountLabel"), Modifier.width(AMOUNT_WIDTH))
                Spacer(Modifier.width(END_WIDTH))
            }
            prices.forEachIndexed { index, price ->
                val number = "number" to "${index + 1}"
                val nameLabel = t("quotes.priceNameOf", number)
                val amountLabel = t("quotes.priceAmountOf", number)
                Row(
                    Modifier.height(IntrinsicSize.Min).padding(bottom = GAP),
                    horizontalArrangement = Arrangement.spacedBy(GAP),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // Not one line only: a long name is read whole on a small phone.
                    OutlinedTextField(
                        value = price.name,
                        onValueChange = { change(index, price.copy(name = it.replace('\n', ' ').take(MAX_NAME))) },
                        textStyle = MaterialTheme.typography.bodyMedium,
                        keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
                        modifier = Modifier
                            .weight(1f)
                            .then(if (index == 0) Modifier.focusRequester(firstName) else Modifier)
                            .semantics { contentDescription = nameLabel },
                    )
                    OutlinedTextField(
                        value = price.amount,
                        onValueChange = { change(index, price.copy(amount = it)) },
                        textStyle = MaterialTheme.typography.bodyMedium,
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.width(AMOUNT_WIDTH).fillMaxHeight().semantics { contentDescription = amountLabel },
                    )
                    AtTheEnd {
                        IconButton(onClick = { onChange(prices.filterIndexed { at, _ -> at != index }) }) {
                            Icon(
                                Icons.Outlined.RemoveCircleOutline,
                                contentDescription = t("quotes.removePrice", number),
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(IconSize.Large),
                            )
                        }
                    }
                }
            }
        } else {
            OutlinedTextField(
                value = prices.first().amount,
                onValueChange = { change(0, TypedPrice(amount = it)) },
                label = { Text(t("quotes.amountLabel")) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (prices.size < MAX_PRICES) FormAddButton(t("quotes.addPrice")) { onChange(prices + TypedPrice()) }
    }
}

/** Said once for the whole column. Each box says its own to a screen reader. */
@Composable
private fun Heading(text: String, modifier: Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(bottom = 4.dp).clearAndSetSemantics {},
    )
}

/**
 * A whole touch target that takes only its picture's width from the boxes. It starts at the
 * box beside it and reaches into the margin, so its picture ends where the boxes end.
 */
@Composable
private fun AtTheEnd(content: @Composable () -> Unit) {
    Box(Modifier.width(END_WIDTH), contentAlignment = Alignment.Center) {
        Box(Modifier.offset(x = 3.dp).requiredSize(48.dp), contentAlignment = Alignment.Center) { content() }
    }
}

private val GAP = 6.dp
private val AMOUNT_WIDTH = 92.dp
private val END_WIDTH = 30.dp

/** The server's limits. */
private const val MAX_PRICES = 3
private const val MAX_NAME = 60
