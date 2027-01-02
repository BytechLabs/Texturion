package com.loonext.android.features.tasks

import androidx.compose.foundation.layout.Box
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.RemoveCircleOutline
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.clearAndSetSemantics
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.TaskDetail
import com.loonext.android.core.model.TaskToBill
import com.loonext.android.features.calls.missedInk
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentRequest
import com.loonext.android.features.payments.PaymentsRepository
import com.loonext.android.features.payments.WorkToBill
import com.loonext.android.features.payments.waysToBill
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.billingCurrencyOrNull
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.features.tasks.warningInk
import com.loonext.android.features.thread.LineTone
import com.loonext.android.features.thread.MessagingRepository
import com.loonext.android.features.thread.PaymentPrefill
import com.loonext.android.features.thread.paymentLine
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberSaves

/** Where the price they agreed to for finished work stands (D338), with the signs and words of the conversation. */
@Composable
internal fun TaskMoney(
    graph: AppGraph,
    companyId: String,
    task: TaskDetail,
    onChanged: suspend () -> Unit,
    onAskForPayment: ((conversationId: String, about: PaymentPrefill) -> Unit)?,
) {
    if (!task.done || (task.to_bill == null && task.payment == null && task.settled == null)) return
    val locale = LocalAppLocale.current
    val saves = rememberSaves(graph)
    val changer = remember(graph, companyId, locale) {
        PaymentChanger(
            PaymentsRepository(graph.api), QuotesRepository(graph.api), companyId, saves, locale,
            onNotice = { graph.taskNotices.tryEmit(TaskNotice(it)) },
            onUndoable = { said, undo -> graph.taskNotices.tryEmit(TaskNotice(said, undo = undo::invoke)) },
            onChanged = onChanged,
            textAgain = { MessagingRepository(graph.api).retry(companyId, it) },
        )
    }
    val bill = task.to_bill
    val payment = task.payment
    val settled = task.settled
    when {
        bill != null -> ToBillLine(graph, companyId, bill, changer) {
            onAskForPayment?.invoke(bill.conversation_id, PaymentPrefill(bill.description, bill.amount_cents, quoteId = bill.quote_id))
        }
        payment != null -> AskedLine(payment, changer)
        settled != null -> FieldRow(Icons.Outlined.RemoveCircleOutline) {
            val stillToBill = LineAction(t("quotes.unsettle")) { changer.unsettle(settled.quote_id) }
            MenuValue(
                t("quotes.settledAt", "amount" to money(settled.amount_cents, settled.currency)),
                listOf(stillToBill), isBusy = changer.busyId != null,
            )
        }
    }
}

/** Nobody quoted or asked for it (D345). The place is kept until it is known what they can do. */
@Composable
internal fun AskForWork(graph: AppGraph, companyId: String, onAsk: () -> Unit) {
    val account = rememberPayoutAccount(graph, companyId)
    val isKnown = account !is LoadState.Loading
    if (account is LoadState.Failed) return
    val canCharge = (account as? LoadState.Ready)?.value?.canCharge != false
    IconTextButton(
        Icons.Outlined.Payments,
        t(if (canCharge) "quotes.askForPayment" else "payments.recordAction"),
        onClick = { if (isKnown) onAsk() },
        modifier = if (isKnown) Modifier else Modifier.alpha(0f).clearAndSetSemantics {},
    )
}

@Composable
internal fun rememberPayoutAccount(graph: AppGraph, companyId: String) =
    rememberCacheFirst(graph.storeCache, CacheKeys.payoutAccount(companyId)) { PaymentsRepository(graph.api).account(companyId) }

/** Nobody has asked for all of it, so that is what is left to do about the task. */
@Composable
private fun ToBillLine(graph: AppGraph, companyId: String, work: TaskToBill, changer: PaymentChanger, onAsk: () -> Unit) {
    val account = rememberPayoutAccount(graph, companyId)
    val canCharge = (account as? LoadState.Ready)?.value?.canCharge == true
    FieldRow(
        Icons.Outlined.Payments,
        // Not before it is known which of the two it is.
        wideAction = if (account is LoadState.Loading) null else ({
            Button(onClick = onAsk) { Text(t(if (canCharge) "quotes.askForPayment" else "payments.recordAction")) }
        }),
    ) {
        MenuValue(
            t("quotes.toBill", "amount" to money(work.amount_cents, work.currency)),
            changer.waysToBill(WorkToBill(work.quote_id, work.conversation_id, work.amount_cents, work.currency, work.description)),
            isBusy = changer.busyId != null,
        )
    }
}

@Composable
private fun AskedLine(payment: PaymentRequest, changer: PaymentChanger) {
    val line = paymentLine(payment, changer)
    FieldRow(
        line.icon,
        late = line.tone == LineTone.LATE,
        iconInk = when (line.tone) {
            LineTone.FAILED -> missedInk()
            LineTone.ALERT -> warningInk()
            else -> MaterialTheme.colorScheme.onSurfaceVariant
        },
    ) {
        MenuValue(line.title, line.main?.actions.orEmpty() + line.more, isBusy = changer.busyId != null)
    }
}

/** Words that open what can be done about them, when there is anything. */
@Composable
private fun MenuValue(text: String, actions: List<LineAction>, isBusy: Boolean) {
    if (actions.isEmpty()) {
        FieldButton(text, onClick = null)
        return
    }
    var isOpen by remember { mutableStateOf(false) }
    Box {
        FieldMenuButton(text, enabled = !isBusy) { isOpen = true }
        ActionMenu(isOpen, onDismiss = { isOpen = false }, actions)
    }
}

@Composable
private fun money(cents: Int, currency: String): String =
    formatMoney(cents, billingCurrencyOrNull(currency) ?: BillingCurrency.USD, locale = LocalAppLocale.current)
