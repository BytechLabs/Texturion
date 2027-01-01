package com.loonext.android.features.quotes

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.tasks.TaskNotice
import com.loonext.android.ui.common.AppSheet
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.asHeading
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * D233: a price for a customer, from their own page. It goes out as a text in
 * their conversation, which is where [onSaved] lands to watch for the answer.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QuoteCustomerSheet(
    graph: AppGraph,
    companyId: String,
    contactId: String,
    customerName: String,
    currency: BillingCurrency,
    onSaved: (conversationId: String) -> Unit,
    onDismiss: () -> Unit,
) {
    val repo = remember(graph) { QuotesRepository(graph.api) }
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    var prices by rememberSaveable(contactId, stateSaver = TypedPricesSaver) { mutableStateOf(ONE_PRICE) }
    var work by rememberSaveable(contactId) { mutableStateOf("") }
    var remindChoice by rememberSaveable(contactId) { mutableStateOf<Boolean?>(null) }
    val lastReminded = rememberLastReminded(repo, companyId)
    val autoRemind = remindChoice ?: lastReminded
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val read = readPrices(prices, locale)
    val workField = remember { FocusRequester() }

    fun save(sendNow: Boolean) {
        val cents = read.amountCents
        if (cents == null || read.missing != null || work.isBlank()) {
            problem = AppStrings.translate(locale, read.missing ?: "quotes.needDescription")
            return
        }
        problem = null
        busy = true
        scope.launch {
            try {
                val expiry = Quotes.defaultExpiry(System.currentTimeMillis())
                val quote = repo.createForContact(companyId, contactId, cents, read.options, work.trim(), expiry, autoRemind)
                if (sendNow) {
                    try {
                        repo.send(companyId, quote.id)
                        haptics.confirm()
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (cause: Exception) {
                        // The price is saved, and waits in the conversation with its Send button.
                        graph.taskNotices.tryEmit(TaskNotice(cause.userMessage(locale)))
                    }
                }
                onSaved(quote.conversation_id)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                problem = cause.userMessage(locale)
            } finally {
                busy = false
            }
        }
    }

    AppSheet(
        onDismissRequest = { if (!busy) onDismiss() },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        closesOnTouch = !busy && prices.all { it.name.isBlank() && it.amount.isBlank() } && work.isBlank(),
    ) {
        LaunchedEffect(Unit) { workField.requestFocus() }
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                t("quotes.quoteFor", "name" to customerName),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.asHeading(),
            )
            OutlinedTextField(
                value = work,
                onValueChange = {
                    work = it.take(MAX_WORK)
                    problem = null
                },
                label = { Text(t("quotes.descriptionLabel")) },
                modifier = Modifier.fillMaxWidth().focusRequester(workField),
            )
            QuotePrices(
                prices = prices,
                onChange = {
                    prices = it
                    problem = null
                },
            )
            Text(
                t(if (read.options == null) "quotes.expiresInDays" else "quotes.pricesExpireInDays", "days" to Quotes.EXPIRY_DAYS.toString()),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            RemindChoice(autoRemind, { remindChoice = it }, enabled = !busy)
            problem?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
            }
            Button(onClick = { save(sendNow = true) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                val price = read.price(currency, locale)
                Text(
                    when {
                        busy -> t("quotes.sending")
                        price == null -> t("quotes.sendQuote")
                        else -> t("quotes.sendFor", "amount" to price)
                    },
                    textAlign = TextAlign.Center,
                )
            }
            SecondaryButton(onClick = { save(sendNow = false) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text(t("quotes.saveDraft"), textAlign = TextAlign.Center)
            }
        }
    }
}

/** The server's limit. */
private const val MAX_WORK = 2_000
