package com.loonext.android.features.thread

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.runtime.Composable
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentRequest
import com.loonext.android.features.payments.PaymentState
import com.loonext.android.features.payments.Payments
import com.loonext.android.features.payments.paidByKey
import com.loonext.android.features.payments.paidWays
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.ui.common.LineAction
import java.time.Duration
import java.time.Instant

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
    it.can("mark_paid") || Payments.isWorthShowing(it.state, it.created_at, it.paid_at, now)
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
): MoneyLine {
    val state = row.state
    val locale = LocalAppLocale.current
    // In the money of the business's own account, which its plan may not be billed in.
    val amount = formatMoney(row.amount_cents, row.money, locale = locale)
    val owed = row.can("mark_paid")
    val failed = row.failed_text
    val more = mutableListOf<LineAction>()
    var main: NextStep? = null
    if (changer != null) {
        val ways = if (owed) paidWays { changer.markPaid(row, it) } else emptyList()
        val again = failed?.takeIf { it.send_again }
        // Paid anyway, while the text that asked for it goes out again.
        if (again != null) more += ways
        if (row.can("remind") && failed == null) more += LineAction(t("quotes.remind")) { changer.remind(row) }
        val receipt = row.receipt_text
        if (receipt != null && onWrite != null) more += LineAction(t("payments.textReceipt")) { onWrite(receipt) }
        if (row.can("mark_unpaid")) more += LineAction(t("payments.notPaid")) { changer.markUnpaid(row) }
        if (row.allowed_actions?.contains("cancel") ?: Payments.cancellable(state)) {
            more += LineAction(t("payments.cancelRequest"), destructive = true) { changer.cancel(row) }
        }
        val busy = changer.busyId == row.id
        val sendAgain = t("thread.sendAgain")
        main = when {
            again != null -> NextStep(sendAgain, listOf(LineAction(sendAgain) { changer.sendAgain(row, again.message_id) }), busy)
            owed -> NextStep(t("payments.markPaid"), ways, busy)
            else -> null
        }
    }
    val refunded = row.amount_refunded_cents
    // What the title leaves out: how it was paid, that they were reminded.
    val reminded = owed && failed == null && row.reminded_at != null && !row.can("remind")
    val note = when {
        state == PaymentState.PAID -> paidByKey(row.paid_by)?.let { t(it) }
        state == PaymentState.REFUNDED && refunded != null ->
            t("payments.refundedBack", "amount" to formatMoney(refunded, row.money, locale = locale))
        state == PaymentState.DISPUTED -> t("payments.disputedNote")
        reminded -> t("quotes.reminded")
        else -> null
    }
    return MoneyLine(
        id = row.id,
        rank = when {
            state == PaymentState.DISPUTED || failed != null -> 0
            owed || state == PaymentState.REQUESTED -> 2
            else -> 6
        },
        icon = when {
            failed != null -> Icons.Outlined.ErrorOutline
            reminded -> Icons.AutoMirrored.Outlined.Send
            else -> when (state) {
                PaymentState.REQUESTED, PaymentState.EXPIRED -> Icons.Outlined.Payments
                PaymentState.PAID -> Icons.Outlined.CheckCircle
                PaymentState.CANCELLED -> Icons.Outlined.Block
                PaymentState.REFUNDED, PaymentState.DISPUTED -> Icons.Outlined.WarningAmber
            }
        },
        tone = when {
            failed != null -> LineTone.FAILED
            isLate(row) -> LineTone.LATE
            else -> toneFor(state)
        },
        title = when {
            failed != null -> t("thread.leadRequestFailed", "amount" to amount)
            owed || state == PaymentState.REQUESTED -> owedTitle(row, Instant.now())
            state == PaymentState.PAID -> t("thread.leadPaid", "amount" to amount)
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
