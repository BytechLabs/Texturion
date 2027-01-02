package com.loonext.android.features.foryou

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.PipelineReportResponse
import com.loonext.android.features.quotes.priceRange
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.billingCurrencyOrNull
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.plainText

/**
 * #354, D262 — how many of the quotes were won. The page leaves it out when
 * nothing has been quoted, since "0%" would be untrue and discouraging.
 *
 * It opens on whose they were (D381): first what somebody may still do something
 * about, then the lost ones with the reason the customer gave, then the won ones.
 * From five answers on the rate stands above them, with the 30 days before. How many
 * quotes have no answer is "Quotes to follow up", and isn't said again here.
 */
@Composable
fun PipelineCard(report: PipelineReportResponse, onOpenConversation: (String) -> Unit) {
    val headline = pipelineHeadline(report, LocalAppLocale.current)
    val before = report.previous_win_rate.takeIf { report.win_rate != null && it != report.win_rate }
    val marked = report.current.open_items.filter { it.id == it.conversation_id }
    val (lost, won) = report.current.decided.partition { it.outcome == "lost" }
    val locale = LocalAppLocale.current
    val unknown = t("inbox.forYouUnknownCaller")
    val figure = t("inbox.pipelineWonOf", "won" to report.current.won.toString(), "quoted" to report.current.quoted.toString())
    PanelSection(
        t("inbox.pipelineTitle"),
        figure = figure.takeIf { headline == null },
        glance = report.win_rate?.takeIf { headline != null }?.let { plainText("$it%") },
        action = if (headline == null) null else {
            {
                Text(
                    t("inbox.pipelineWindow"),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        opens = headline != null || marked.isNotEmpty() || report.current.decided.isNotEmpty(),
    ) {
        if (headline != null) {
            Column(Modifier.padding(16.dp)) {
                Text(headline, style = MaterialTheme.typography.bodyLarge)
                if (before != null) {
                    Text(
                        t("inbox.pipelineBefore", "rate" to before.toString()),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        QuoteRows(t("inbox.pipelineChase"), marked) { item ->
            val label = item.label ?: unknown
            MenuRow(
                title = if (label.startsWith("+")) formatPhone(label) else label,
                detail = null,
                onOpen = { onOpenConversation(item.conversation_id) },
                actions = emptyList(),
            )
        }
        listOf("inbox.pipelineLost" to lost, "inbox.pipelineWon" to won).forEach { (title, quotes) ->
            QuoteRows(t(title), quotes) { quote ->
                MenuRow(
                    title = quote.contact.name?.takeIf { it.isNotBlank() } ?: formatPhone(quote.contact.phone_e164),
                    // Why it was lost says more than what it was for.
                    detail = quote.decline_reason ?: quote.description,
                    detailLines = if (quote.decline_reason == null) 1 else 3,
                    onOpen = { onOpenConversation(quote.conversation_id) },
                    actions = emptyList(),
                    amount = quote.amount_cents?.let {
                        priceRange(it, quote.highest_cents, billingCurrencyOrNull(quote.currency) ?: BillingCurrency.USD, locale)
                    },
                )
            }
        }
    }
}

@Composable
private fun <T> QuoteRows(title: String, all: List<T>, row: @Composable (T) -> Unit) {
    if (all.isEmpty()) return
    var showsAll by rememberSaveable { mutableStateOf(false) }
    val shown = if (showsAll) all else all.firstMenuRows()
    Text(
        title,
        style = MaterialTheme.typography.bodySmall,
        fontWeight = FontWeight.Medium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 4.dp),
    )
    shown.forEachIndexed { index, item ->
        if (index > 0) RowDivider()
        row(item)
    }
    if (shown.size < all.size) ShowAllRow(all.size) { showsAll = true }
}

/**
 * The sentence this card leads with, or null while too little is decided to say
 * anything honest. `insight_key` comes first, because the reader's own language
 * answers it (#228). `insight` is English the server composed, for an older server.
 */
internal fun pipelineHeadline(report: PipelineReportResponse, locale: String): String? =
    report.insight_key?.let { AppStrings.translate(locale, it, report.insight_vars ?: emptyMap()) } ?: report.insight
