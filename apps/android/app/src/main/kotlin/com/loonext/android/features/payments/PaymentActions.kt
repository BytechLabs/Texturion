package com.loonext.android.features.payments

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.RowScope
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.MenuArrow
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.Saves
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import java.util.UUID
import kotlinx.coroutines.CancellationException

/** The ways somebody hands over money without the link. Mirrors `PAID_BY_HAND` in packages/shared. */
val PAID_BY_HAND = listOf("cash", "cheque", "transfer", "other")

/** What a way of paying is called, or null for one this build has not heard of. */
fun paidByKey(way: String?): String? = when (way) {
    "card" -> "payments.byCard"
    "cash" -> "payments.byCash"
    "cheque" -> "payments.byCheque"
    "transfer" -> "payments.byTransfer"
    "other" -> "payments.byOther"
    else -> null
}

/** "Paid in cash" and the other ways, as things to press. */
@Composable
fun paidWays(onPick: (String) -> Unit): List<LineAction> = PAID_BY_HAND.map { way ->
    LineAction(
        label = t(
            when (way) {
                "cash" -> "payments.paidCash"
                "cheque" -> "payments.paidCheque"
                "transfer" -> "payments.paidTransfer"
                else -> "payments.paidOther"
            },
        ),
        short = t(paidByKey(way) ?: "payments.byOther"),
    ) { onPick(way) }
}

/** What can be done about work to bill beside asking: they paid already, or nothing more has to be asked for. */
@Composable
fun PaymentChanger.waysToBill(work: WorkToBill): List<LineAction> =
    paidWays { paidFor(work, it) } + LineAction(t("quotes.settle")) { settle(work) }

/** What can be done about money a customer owes, the same in a thread and on For you (D259). */
class PaymentChanger(
    private val repo: PaymentsRepository,
    private val quotes: QuotesRepository,
    private val companyId: String,
    private val saves: Saves,
    private val locale: String,
    private val onNotice: (String) -> Unit,
    private val onUndoable: (String, () -> Unit) -> Unit,
    /** Runs after every try: a refusal means somebody got there first. */
    private val onChanged: suspend () -> Unit,
    /** Sends the text that asked for it again. Null for somebody who can't text. */
    private val textAgain: (suspend (messageId: String) -> Unit)?,
) {
    /** The payment being changed, or the quote whose work is, so its buttons wait. */
    var busyId by mutableStateOf<String?>(null)
        private set

    /** The row whose text is on its way out. */
    var textingId by mutableStateOf<String?>(null)
        private set

    fun markPaid(row: PaymentRequest, paidBy: String) =
        change(row.id, done = { sayPaid(row.id, row.amount_cents, row.money) }) { repo.markPaid(companyId, row.id, paidBy) }

    /** Finished work they paid for before anybody asked (D338). */
    fun paidFor(work: WorkToBill, paidBy: String) {
        val id = UUID.randomUUID().toString()
        change(work.quote_id, done = { sayPaid(id, work.amount_cents, work.money) }) {
            val what = work.description.take(Payments.DESCRIPTION_MAX)
            repo.record(companyId, work.conversation_id, id, work.amount_cents, what, paidBy, work.quote_id)
        }
    }

    /** Nothing more has to be asked for about it: it was billed another way, or let go. */
    fun settle(work: WorkToBill) = change(
        work.quote_id,
        done = {
            saves.sayUndoable(
                AppStrings.translate(locale, "quotes.settle"),
                { unsettle(work.quote_id) },
                onUndoable,
            )
        },
    ) { quotes.settle(companyId, work.quote_id, settled = true) }

    /** There is something left to bill after all. */
    fun unsettle(quoteId: String) = change(quoteId) { quotes.settle(companyId, quoteId, settled = false) }

    private fun sayPaid(id: String, cents: Int, money: BillingCurrency) = say("payments.markedPaid", id, cents, money)

    private fun say(key: String, id: String, cents: Int, money: BillingCurrency) = saves.sayUndoable(
        AppStrings.translate(locale, key, mapOf("amount" to formatMoney(cents, money, locale = locale))),
        { markUnpaid(id) },
        onUndoable,
    )

    /** Where a dispute is answered. */
    fun openStripe(row: PaymentRequest, open: (url: String) -> Unit) = change(row.id) { open(repo.dashboardLink(companyId).url) }

    fun markUnpaid(id: String) = change(id) { repo.markUnpaid(companyId, id) }

    fun canSendAgain(row: PaymentRequest): Boolean = textAgain != null && row.failed_text?.send_again == true

    fun remind(row: PaymentRequest) {
        textingId = row.id
        change(row.id) { repo.remind(companyId, row.id) }
    }

    fun sendAgain(row: PaymentRequest) {
        val messageId = row.failed_text?.message_id ?: return
        val send = textAgain ?: return
        textingId = row.id
        change(row.id) { send(messageId) }
    }

    fun cancel(row: PaymentRequest) = change(
        row.id,
        done = { say("payments.dropped", row.id, row.amount_cents, row.money) },
    ) { repo.cancelRequest(companyId, row.id) }

    private fun change(id: String, done: () -> Unit = {}, send: suspend () -> Unit) {
        busyId = id
        saves.launch {
            try {
                try {
                    send()
                } catch (_: ApiDecodeException) {
                    // It landed. Only our reading of the answer didn't.
                }
                done()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale), onNotice)
            }
            // The row waits for it, or it would say "Not delivered" once more and ask to be pressed twice.
            onChanged()
            busyId = null
            textingId = null
        }
    }
}

/** The ways somebody hands over money, behind one button. */
@Composable
fun MarkPaidButton(
    label: String,
    onPick: (String) -> Unit,
    enabled: Boolean,
    /** The one main button of its form. */
    main: Boolean,
) {
    var open by remember { mutableStateOf(false) }
    val content: @Composable RowScope.() -> Unit = {
        Text(label)
        MenuArrow()
    }
    Box {
        if (main) {
            Button(onClick = { open = true }, enabled = enabled, content = content)
        } else {
            SecondaryButton(onClick = { open = true }, enabled = enabled, content = content)
        }
        ActionMenu(open, { open = false }, paidWays(onPick)) { it.short }
    }
}
