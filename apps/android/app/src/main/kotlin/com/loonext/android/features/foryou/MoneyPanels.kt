package com.loonext.android.features.foryou

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.HourglassEmpty
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.calls.missedInk
import com.loonext.android.features.payments.MoneyOwed
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentRequest
import com.loonext.android.features.payments.WorkToBill
import com.loonext.android.features.payments.paidWays
import com.loonext.android.features.payments.waysToBill
import com.loonext.android.features.quotes.Quote
import com.loonext.android.features.quotes.QuoteChaser
import com.loonext.android.features.quotes.QuoteStatus
import com.loonext.android.features.quotes.WhichPriceDialog
import com.loonext.android.features.quotes.price
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.billingCurrencyOrNull
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.features.thread.PaymentPrefill
import com.loonext.android.features.thread.answerDay
import com.loonext.android.features.thread.isLate
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.formatPhone
import java.time.Duration
import java.time.Instant

/**
 * Who still owes money, oldest first: they paid, or they need a reminder (D259).
 * Finished work nobody asked the money for stands above it, because the customer
 * doesn't know yet (D338). A dispute to answer is first: its money is gone if nobody
 * does in time (D365).
 */
@Composable
internal fun MoneyOwedPanel(
    owed: MoneyOwed,
    changer: PaymentChanger?,
    onOpenConversation: (String) -> Unit,
    /** Null for somebody who can't text, or without card payments. */
    onAsk: ((conversationId: String, about: PaymentPrefill) -> Unit)?,
) {
    var showsAll by rememberSaveable { mutableStateOf(false) }
    val (lost, asked) = owed.data.partition { it.failed_text != null }
    val all: List<Any> = owed.to_answer + lost + owed.to_bill + asked
    val rows = if (showsAll) all else all.firstMenuRows()
    val locale = LocalAppLocale.current
    val late = owed.data.count(::isLate)
    // One sum for each currency.
    val sums = (owed.totals.map { it.currency to it.amount_cents } + owed.to_bill.map { it.currency to it.amount_cents.toLong() })
        .groupBy({ it.first }, { it.second })
    PanelSection(
        t("payments.owedTitle"),
        figure = sums.entries.joinToString(" + ") { (currency, cents) ->
            formatMoney(cents.sum().toInt(), billingCurrencyOrNull(currency) ?: BillingCurrency.USD, locale = locale)
        }.ifEmpty { null },
        alert = listOfNotNull(
            if (owed.to_answer.isEmpty()) null else t("inbox.forYouDisputed", "count" to owed.to_answer.size.toString()),
            if (owed.to_bill.isEmpty()) null else t("inbox.forYouToBill", "count" to owed.to_bill.size.toString()),
            if (late > 0) t("inbox.forYouLate", "count" to late.toString()) else null,
        ).joinToString(", ").ifEmpty { null },
        failure = lostWords(lost.size),
    ) {
        rows.forEachIndexed { index, row ->
            if (index > 0) RowDivider()
            when (row) {
                is WorkToBill -> WorkToBillRow(
                    row,
                    changer,
                    onAsk = onAsk?.let { ask -> { ask(row.conversation_id, PaymentPrefill(row.description, row.amount_cents, quoteId = row.quote_id)) } },
                    onOpen = { onOpenConversation(row.conversation_id) },
                )
                in owed.to_answer -> DisputeRow(row as PaymentRequest, onOpen = { onOpenConversation(row.conversation_id) })
                is PaymentRequest -> MoneyOwedRow(row, changer, onOpen = { onOpenConversation(row.conversation_id) })
            }
        }
        if (all.size > rows.size) ShowAllRow(all.size) { showsAll = true }
    }
}

@Composable
private fun DisputeRow(row: PaymentRequest, onOpen: () -> Unit) = MenuRow(
    title = row.contact?.let { it.name?.ifBlank { null } ?: formatPhone(it.phone_e164) } ?: row.description,
    detail = t("payments.stateDisputed"),
    amount = formatMoney(row.amount_cents, row.money, locale = LocalAppLocale.current),
    note = row.dispute?.let { answerDay(it) }?.let { t("payments.answerBy", "date" to it) },
    noteColor = warningInk(),
    onOpen = onOpen,
    actions = emptyList(),
)

@Composable
private fun WorkToBillRow(row: WorkToBill, changer: PaymentChanger?, onAsk: (() -> Unit)?, onOpen: () -> Unit) {
    MenuRow(
        title = row.contact?.let { it.name?.ifBlank { null } ?: formatPhone(it.phone_e164) } ?: row.description,
        detail = row.description.takeIf { row.contact != null },
        amount = formatMoney(row.amount_cents, row.money, locale = LocalAppLocale.current),
        note = t("quotes.unbilled"),
        noteColor = MaterialTheme.colorScheme.onSurface,
        // The sign its line has in the conversation.
        sign = Icons.Outlined.Payments,
        busy = changer?.busyId == row.quote_id,
        onOpen = onOpen,
        actions = buildList {
            if (changer == null || !row.can_ask) return@buildList
            if (onAsk != null) add(LineAction(t("quotes.askForPayment"), onSelect = onAsk))
            addAll(changer.waysToBill(row))
        },
    )
}

@Composable
private fun MoneyOwedRow(row: PaymentRequest, changer: PaymentChanger?, onOpen: () -> Unit) {
    val sending = changer?.textingId == row.id
    val reminded = row.reminded_at != null && !row.can("remind")
    val since = parseServerTime(row.created_at)?.let { Duration.between(it, Instant.now()).toDays().coerceAtLeast(1) } ?: 1
    // They never got the request, so a reminder of it says nothing. It is sent again instead.
    val failed = row.failed_text.takeUnless { sending }
    val overdue = !sending && failed == null && isLate(row)
    MenuRow(
        title = row.contact?.let { it.name?.ifBlank { null } ?: formatPhone(it.phone_e164) } ?: row.description,
        detail = row.description.takeIf { row.contact != null },
        amount = formatMoney(row.amount_cents, row.money, locale = LocalAppLocale.current),
        note = when {
            sending -> t("quotes.sending")
            failed != null -> t(failed.note)
            reminded -> t(if (overdue) "payments.lateReminded" else "quotes.reminded")
            overdue -> t(if (since == 1L) "payments.forDay" else "payments.forDays", "days" to since.toString())
            else -> t("quotes.waiting")
        },
        noteColor = when {
            failed != null -> missedInk()
            overdue -> warningInk()
            else -> MaterialTheme.colorScheme.onSurfaceVariant
        },
        sign = when {
            failed != null -> Icons.Outlined.ErrorOutline
            sending || overdue && !reminded -> null
            reminded -> Icons.AutoMirrored.Outlined.Send
            else -> Icons.Outlined.HourglassEmpty
        },
        busy = changer?.busyId == row.id,
        onOpen = onOpen,
        actions = buildList {
            if (changer?.canSendAgain(row) == true) add(LineAction(t("thread.sendAgain")) { changer.sendAgain(row) })
            if (changer != null && row.can("remind") && row.failed_text == null) add(LineAction(t("quotes.remind")) { changer.remind(row) })
            if (changer != null && row.can("mark_paid")) addAll(paidWays { changer.markPaid(row, it) })
        },
    )
}

/** What never arrived is said on the closed line too, and stands first once it is open. */
@Composable
private fun lostWords(count: Int): String? = if (count > 0) t("inbox.forYouLost", "count" to count.toString()) else null

/** Quotes nobody has answered yet, oldest first: one sent this morning needs nothing (#287). */
@Composable
internal fun OutstandingQuotesPanel(
    quotes: List<Quote>,
    chaser: QuoteChaser?,
    onOpenConversation: (String) -> Unit,
) {
    var showsAll by rememberSaveable { mutableStateOf(false) }
    val waiting = quotes.sortedWith(compareBy<Quote> { it.failed_text == null }.thenBy(nullsLast()) { it.sent_at })
    val rows = if (showsAll) waiting else waiting.firstMenuRows()
    PanelSection(
        t("quotes.outstandingTitle"),
        figure = waiting.size.toString(),
        failure = lostWords(waiting.count { it.failed_text != null }),
    ) {
        rows.forEachIndexed { index, quote ->
            if (index > 0) RowDivider()
            OutstandingQuoteRow(quote, chaser, onOpen = { onOpenConversation(quote.conversation_id) })
        }
        if (waiting.size > rows.size) ShowAllRow(waiting.size) { showsAll = true }
    }
}

@Composable
private fun OutstandingQuoteRow(quote: Quote, chaser: QuoteChaser?, onOpen: () -> Unit) {
    val sending = chaser?.textingId == quote.id
    val failed = quote.failed_text.takeUnless { sending }
    val canRemind = quote.failed_text == null && quote.allowed_actions?.contains("remind") == true
    val reminded = quote.reminded_at != null && !canRemind
    val opened = quote.shownStatus(System.currentTimeMillis()) == QuoteStatus.VIEWED
    val name = quote.contact?.let { it.name?.ifBlank { null } ?: formatPhone(it.phone_e164) }
    var isChoosing by remember { mutableStateOf(false) }
    if (isChoosing && chaser != null) {
        WhichPriceDialog(
            quote,
            onPick = { option ->
                isChoosing = false
                chaser.saidYes(quote, name, option)
            },
            onDismiss = { isChoosing = false },
        )
    }
    MenuRow(
        title = name ?: quote.description,
        detail = quote.description.takeIf { name != null },
        amount = quote.price(LocalAppLocale.current),
        // What decides whether to chase, never the deadline.
        note = t(
            when {
                sending -> "quotes.sending"
                failed != null -> failed.note
                reminded -> "quotes.reminded"
                opened -> "quotes.opened"
                else -> "quotes.statusSent"
            },
        ),
        noteColor = if (failed != null) missedInk() else MaterialTheme.colorScheme.onSurfaceVariant,
        sign = when {
            sending -> null
            failed != null -> Icons.Outlined.ErrorOutline
            reminded -> Icons.AutoMirrored.Outlined.Send
            opened -> Icons.Outlined.Visibility
            else -> null
        },
        busy = chaser?.busyId == quote.id,
        onOpen = onOpen,
        actions = buildList {
            if (chaser == null) return@buildList
            if (chaser.canSendAgain(quote)) add(LineAction(t("thread.sendAgain")) { chaser.sendAgain(quote) })
            if (canRemind) add(LineAction(t("quotes.remind")) { chaser.remind(quote) })
            if (quote.allowed_actions?.contains("accept") == true) {
                add(LineAction(t("quotes.markAccepted")) { if (quote.options == null) chaser.saidYes(quote, name) else isChoosing = true })
            }
        },
    )
}
