package com.loonext.android.features.payments

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.RowScope
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.size
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.IconSize
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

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

/** What can be done about money a customer owes, the same in a thread and on For you (D259). */
class PaymentChanger(
    private val repo: PaymentsRepository,
    private val companyId: String,
    private val scope: CoroutineScope,
    private val locale: String,
    private val onNotice: (String) -> Unit,
    private val onUndoable: (String, () -> Unit) -> Unit,
    /** Runs after every try: a refusal means somebody got there first. */
    private val onChanged: suspend () -> Unit,
    /** Sends the text that asked for it again. Null for somebody who can't text. */
    private val textAgain: (suspend (messageId: String) -> Unit)?,
) {
    /** The row being changed, so its buttons wait. */
    var busyId by mutableStateOf<String?>(null)
        private set

    /** The row whose text is on its way out. */
    var textingId by mutableStateOf<String?>(null)
        private set

    fun markPaid(row: PaymentRequest, paidBy: String) = change(
        row,
        done = {
            val amount = formatMoney(row.amount_cents, row.money, locale = locale)
            onUndoable(AppStrings.translate(locale, "payments.markedPaid", mapOf("amount" to amount))) { markUnpaid(row) }
        },
    ) { repo.markPaid(companyId, row.id, paidBy) }

    fun markUnpaid(row: PaymentRequest) = change(row) { repo.markUnpaid(companyId, row.id) }

    fun canSendAgain(row: PaymentRequest): Boolean = textAgain != null && row.failed_text?.send_again == true

    fun remind(row: PaymentRequest) {
        textingId = row.id
        change(row) { repo.remind(companyId, row.id) }
    }

    fun sendAgain(row: PaymentRequest) {
        val messageId = row.failed_text?.message_id ?: return
        val send = textAgain ?: return
        textingId = row.id
        change(row) { send(messageId) }
    }

    fun cancel(row: PaymentRequest) = change(
        row,
        done = { onNotice(AppStrings.translate(locale, "thread.paymentCalledOff")) },
    ) { repo.cancelRequest(companyId, row.id) }

    private fun change(row: PaymentRequest, done: () -> Unit = {}, send: suspend () -> Unit) {
        busyId = row.id
        scope.launch {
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
                onNotice(cause.userMessage(locale))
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
        Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = null, modifier = Modifier.size(IconSize.Small))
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
