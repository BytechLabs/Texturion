package com.loonext.android.features.thread

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.HourglassEmpty
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentDispute
import com.loonext.android.features.payments.PaymentRequest
import com.loonext.android.features.payments.PaymentState
import com.loonext.android.features.payments.Payments
import com.loonext.android.features.payments.paidByKey
import com.loonext.android.features.payments.paidWays
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.features.settings.openExternal
import com.loonext.android.ui.common.LineAction
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

/**
 * The rows worth putting above a composer, newest first.
 *
 * Kept out of the composable so the rule is a function with vectors on it
 * rather than a filter buried in a layout — this is the half of the strip that
 * can be wrong without looking wrong.
 */
fun paymentRowsToShow(
    rows: List<PaymentRequest>,
    now: Long = System.currentTimeMillis(),
): List<PaymentRequest> = rows.filter {
    // Money still owed stays, however long ago its link ran out.
    it.can("mark_paid") || isUndecided(it) || Payments.isWorthShowing(it.state, it.created_at, lastChange(it), now)
}

/** Most disputes start weeks after the payment, so this one stays until their bank has decided (D365). */
private fun isUndecided(row: PaymentRequest) = row.state == PaymentState.DISPUTED && row.dispute?.outcome == null

private fun lastChange(row: PaymentRequest): String? =
    listOf(row.paid_at, row.refunded_at, row.dispute?.closed_at).mapNotNull(::parseServerTime).maxOrNull()?.toString()

/** An answered dispute leaves nothing to do, so the conversation doesn't lead with it. */
internal fun leadState(row: PaymentRequest): String =
    if (row.dispute != null && row.dispute.answer_by == null && row.state == PaymentState.DISPUTED) "answered" else row.state.wire

/** Until when to answer, or how it ended. */
@Composable
internal fun disputeNote(dispute: PaymentDispute): String {
    val by = answerDay(dispute)
    return when {
        dispute.outcome != null -> t(if (dispute.outcome == "won") "payments.disputeWon" else "payments.disputeLost")
        by == null -> t("payments.disputeDeciding")
        else -> t("payments.disputeAnswerBy", "date" to by)
    }
}

/** "Jan 11". It is never more than a few weeks away, so the year goes without saying. */
@Composable
internal fun answerDay(dispute: PaymentDispute): String? = parseServerTime(dispute.answer_by)?.let {
    TimestampFormat.shortDate(it.atZone(ZoneId.systemDefault()).toLocalDate(), LocalAppLocale.current).replace(' ', '\u00A0')
}

fun toneFor(state: PaymentState): LineTone = when (state) {
    PaymentState.DISPUTED, PaymentState.REFUNDED -> LineTone.ALERT
    PaymentState.PAID -> LineTone.GOOD
    PaymentState.REQUESTED, PaymentState.CANCELLED, PaymentState.EXPIRED -> LineTone.PLAIN
}

/** The server's `PAYMENT_REMINDER_GAP_MS`. */
private val LATE_AFTER: Duration = Duration.ofHours(20)

/**
 * Owed for about a day, so they can be reminded, or already were. Money somebody
 * only wrote down can be asked for at once, and isn't late for that.
 */
internal fun isLate(row: PaymentRequest, now: Instant = Instant.now()): Boolean {
    val since = parseServerTime(row.created_at) ?: return false
    if (Duration.between(since, now) < LATE_AFTER) return false
    return row.can("mark_paid") && (row.can("remind") || row.reminded_at != null)
}

/** "$450 owed", with for how long once it is late. */
@Composable
internal fun owedTitle(row: PaymentRequest, now: Instant): String {
    val said = "amount" to formatMoney(row.amount_cents, row.money, locale = LocalAppLocale.current)
    if (!isLate(row, now)) return t("payments.owes", said)
    val since = parseServerTime(row.created_at)?.let { Duration.between(it, now).toDays() } ?: 0
    val days = since.coerceAtLeast(1)
    return if (days == 1L) t("thread.leadOwedDay", said) else t("thread.leadOwedDays", said, "days" to "$days")
}

@Composable
internal fun paymentLine(
    row: PaymentRequest,
    /** Null for a reader who may not act on this thread (#315). They still see the money. */
    changer: PaymentChanger?,
    /** Puts words in the message box, for them to read before they go. Null where the customer can't be texted. */
    onWrite: ((String) -> Unit)? = null,
    /** Saves their texts and calls, which is what a bank wants to see. */
    onExport: (() -> Unit)? = null,
): MoneyLine {
    val state = row.state
    val locale = LocalAppLocale.current
    val context = LocalContext.current
    // In the money of the business's own account, which its plan may not be billed in.
    val amount = formatMoney(row.amount_cents, row.money, locale = locale)
    val owed = row.can("mark_paid")
    val failed = row.failed_text
    val more = mutableListOf<LineAction>()
    var main: NextStep? = null
    if (changer != null) {
        val ways = if (owed) paidWays { changer.markPaid(row, it) } else emptyList()
        val sendsAgain = changer.canSendAgain(row)
        // Paid anyway, while the text that asked for it goes out again.
        if (sendsAgain) more += ways
        if (row.can("remind") && failed == null) more += LineAction(t("quotes.remind")) { changer.remind(row) }
        val receipt = row.receipt_text
        if (receipt != null && onWrite != null) more += LineAction(t("payments.textReceipt")) { onWrite(receipt) }
        if (row.can("export_history") && onExport != null) more += LineAction(t("recordMenu.exportHistory"), onSelect = onExport)
        if (row.can("mark_unpaid")) {
            more += LineAction(t(if (state == PaymentState.CANCELLED) "payments.owedAgain" else "payments.notPaid")) { changer.markUnpaid(row.id) }
        }
        if (row.allowed_actions?.contains("cancel") ?: Payments.cancellable(state)) {
            more += LineAction(t("payments.cancelRequest")) { changer.cancel(row) }
        }
        val busy = changer.busyId == row.id
        val sendAgain = t("thread.sendAgain")
        val openStripe = t("payments.payoutActionOpenStripe")
        main = when {
            sendsAgain -> NextStep(sendAgain, listOf(LineAction(sendAgain) { changer.sendAgain(row) }), busy)
            row.can("answer_dispute") ->
                NextStep(openStripe, listOf(LineAction(openStripe) { changer.openStripe(row) { openExternal(context, it) } }), busy)
            owed -> NextStep(t("payments.markPaid"), ways, busy)
            else -> null
        }
    }
    val refunded = row.amount_refunded_cents
    // What the title leaves out: how it was paid, that they were reminded.
    val reminded = owed && failed == null && row.reminded_at != null && !row.can("remind")
    val note = when {
        row.dispute != null -> disputeNote(row.dispute)
        state == PaymentState.PAID -> paidByKey(row.paid_by)?.let { t(it) }
        reminded -> t("quotes.reminded")
        else -> null
    }
    return MoneyLine(
        id = row.id,
        rank = when {
            isUndecided(row) || failed != null -> 0
            owed || state == PaymentState.REQUESTED -> 3
            else -> 7
        },
        icon = when {
            failed != null -> Icons.Outlined.ErrorOutline
            reminded -> Icons.AutoMirrored.Outlined.Send
            // The triangle is for what somebody has to do something about.
            leadState(row) == "answered" -> if (isUndecided(row)) Icons.Outlined.HourglassEmpty else Icons.Outlined.Cancel
            else -> when (state) {
                // The next step is theirs. The banknote is for work nobody has asked the money for yet.
                PaymentState.REQUESTED, PaymentState.EXPIRED -> Icons.Outlined.HourglassEmpty
                PaymentState.PAID -> Icons.Outlined.Verified
                PaymentState.CANCELLED -> Icons.Outlined.Block
                PaymentState.REFUNDED, PaymentState.DISPUTED -> Icons.Outlined.WarningAmber
            }
        },
        tone = when {
            failed != null -> LineTone.FAILED
            isLate(row) -> LineTone.LATE
            leadState(row) == "answered" -> LineTone.PLAIN
            else -> toneFor(state)
        },
        title = when {
            failed != null -> t(failed.requestTitle, "amount" to amount)
            owed || state == PaymentState.REQUESTED -> owedTitle(row, Instant.now())
            state == PaymentState.PAID -> t("thread.leadPaid", "amount" to amount)
            state == PaymentState.DISPUTED && !isUndecided(row) -> t("payments.disputeLostAmount", "amount" to amount)
            state == PaymentState.REFUNDED && refunded != null && refunded < row.amount_cents ->
                t("payments.refundedPart", "refunded" to formatMoney(refunded, row.money, locale = locale), "amount" to amount)
            else -> t("payments.lineIs", "state" to t(Payments.label(state)), "amount" to amount)
        },
        state = note,
        detail = row.description,
        main = main,
        more = more,
    )
}
