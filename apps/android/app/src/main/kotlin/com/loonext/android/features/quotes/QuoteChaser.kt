package com.loonext.android.features.quotes

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** What For you does about a quote nobody has answered: texts the customer, or notes a yes heard on the phone (D223, D270). */
class QuoteChaser(
    private val repo: QuotesRepository,
    private val companyId: String,
    private val scope: CoroutineScope,
    private val locale: String,
    private val onNotice: (String) -> Unit,
    private val onUndoable: (String, () -> Unit) -> Unit,
    /** Reads the quotes again after every try: a refusal means the customer or somebody else got there first. */
    private val onChanged: suspend () -> Unit,
    /** Sends a text that never arrived again. Null for somebody who can't text. */
    private val textAgain: (suspend (messageId: String) -> Unit)?,
) {
    /** The quote being changed, so its row waits. */
    var busyId by mutableStateOf<String?>(null)
        private set

    /** The one whose text is on its way out. */
    var textingId by mutableStateOf<String?>(null)
        private set

    fun canSendAgain(quote: Quote): Boolean = textAgain != null && quote.failed_text?.send_again == true

    fun remind(quote: Quote) {
        textingId = quote.id
        change(quote) { repo.remind(companyId, quote.id) }
    }

    fun sendAgain(quote: Quote) {
        val messageId = quote.failed_text?.message_id ?: return
        val send = textAgain ?: return
        textingId = quote.id
        change(quote) { send(messageId) }
    }

    /** Asks nothing first, so a slip is only undone. */
    fun saidYes(quote: Quote, name: String?) = change(
        quote,
        done = { onUndoable(saidYes(name)) { takeBack(quote) } },
    ) { decide(quote, "accept") }

    private fun saidYes(name: String?): String =
        if (name == null) AppStrings.translate(locale, "quotes.markAccepted")
        else AppStrings.translate(locale, "quotes.nameSaidYes", mapOf("name" to name))

    private fun takeBack(quote: Quote) = change(quote) { decide(quote, "undo-acceptance") }

    private suspend fun decide(quote: Quote, action: String) = repo.decide(companyId, quote.id, action, reason = null)

    private fun change(quote: Quote, done: () -> Unit = {}, send: suspend () -> Unit) {
        busyId = quote.id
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
