package com.loonext.android.features.payments

import androidx.compose.foundation.layout.Box
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.size
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.t
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.ui.common.IconSize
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

/** What can be done about money a customer owes, the same in a thread and on For you (D228). */
class PaymentChanger(
    private val repo: PaymentsRepository,
    private val companyId: String,
    private val scope: CoroutineScope,
    private val locale: String,
    private val onNotice: (String) -> Unit,
    private val onUndoable: (String, () -> Unit) -> Unit,
    /** Runs after every try: a refusal means somebody got there first. */
    private val onChanged: () -> Unit,
) {
    /** The row being changed, so its buttons wait. */
    var busyId by mutableStateOf<String?>(null)
        private set

    /** The row whose reminder is on its way out. */
    var remindingId by mutableStateOf<String?>(null)
        private set

    fun markPaid(row: PaymentRequest, paidBy: String) = change(
        row,
        done = { onUndoable(AppStrings.translate(locale, "payments.markedPaid")) { markUnpaid(row) } },
    ) { repo.markPaid(companyId, row.id, paidBy) }

    fun markUnpaid(row: PaymentRequest) = change(row) { repo.markUnpaid(companyId, row.id) }

    fun remind(row: PaymentRequest) {
        remindingId = row.id
        change(row) { repo.remind(companyId, row.id) }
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
            } finally {
                busyId = null
                remindingId = null
                onChanged()
            }
        }
    }
}

/** "Paid", and the ways somebody hands over money. */
@Composable
fun MarkPaidButton(
    onPick: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    label: String = t("payments.markPaid"),
    /** Said by TalkBack instead of [label], where several rows have the button. */
    spoken: String? = null,
    /** The one main button of its form. */
    main: Boolean = false,
    compact: Boolean = false,
) {
    var open by remember { mutableStateOf(false) }
    val content: @Composable () -> Unit = {
        Text(
            label,
            modifier = if (spoken != null) Modifier.semantics { contentDescription = spoken } else Modifier,
        )
        Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = null, modifier = Modifier.size(IconSize.Small))
    }
    Box(modifier) {
        if (main) {
            Button(onClick = { open = true }, enabled = enabled) { content() }
        } else {
            SecondaryButton(onClick = { open = true }, enabled = enabled, compact = compact) { content() }
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            PAID_BY_HAND.forEach { way ->
                DropdownMenuItem(
                    text = { Text(t(paidByKey(way) ?: return@DropdownMenuItem)) },
                    onClick = {
                        open = false
                        onPick(way)
                    },
                )
            }
        }
    }
}
