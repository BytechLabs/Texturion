package com.loonext.android.features.thread

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.loonext.android.AppGraph
import com.loonext.android.BuildConfig
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.net.ApiDecodeException
import com.loonext.android.features.contacts.ContactMutations
import com.loonext.android.features.contacts.ExportHistoryDialog
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentRequest
import com.loonext.android.features.payments.PaymentsRepository
import com.loonext.android.features.payments.PayoutAccount
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.ResyncOnResume
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException

/**
 * #224 — both halves of text-to-pay as the thread sees them, and the one place
 * that talks to the API about either.
 *
 * The lines and the ask share a fetch and a refresh, so reads, mutations and
 * refresh live here and what it returns is layout for [MoneyLines] (D243).
 *
 * ## Two reads, two lifetimes
 *
 * The ACCOUNT belongs to the workspace, is the same answer on every thread, and
 * costs a live Stripe call on the server — so it is cached per company and
 * shared with the settings card. The REQUESTS belong to one conversation and
 * change when a customer pays, which is a webhook nobody here initiated.
 *
 * ## What refreshes this
 *
 * Opening the thread, our own mutations, coming back to the app after a real
 * absence — and, since #607, the card clearing.
 *
 * That last one used to be missing and the omission was the feature's worst
 * moment: `stripe-connect.ts` inserted a `conversation_event` and no trigger
 * watched that table, so a crew standing in a driveway waiting to know whether
 * they could start work had to leave the app and come back to find out. The
 * migration named at the top of `PaymentRealtime.kt` gives that insert a
 * broadcast, and the collector below turns it into the read this composable
 * already knows how to do.
 */
@Composable
fun threadPayments(
    graph: AppGraph,
    companyId: String,
    conversationId: String,
    /** The workspace's name, for the SMS preview. Null while it is still loading. */
    businessName: String?,
    /** The customer's effective language, resolved from contact then workspace. */
    messageLocale: String,
    /** Where the workspace is, for its currency when it takes no cards. */
    country: String?,
    /**
     * May this reader act on the thread? #315's view-only observer reads the
     * strip and is offered nothing — the same split web draws on the spam
     * banner with `canAct`, and the same one this client's composer already
     * draws by rendering nothing but the banner for that role.
     */
    canAct: Boolean,
    isOwner: Boolean,
    /** Snackbar. Carries the API's own words on a refusal, never a paraphrase. */
    onNotice: (String) -> Unit,
    /** A change that can be taken back: what happened, and the way back. */
    onUndoable: (String, () -> Unit) -> Unit,
    /**
     * A request went out as an ordinary text, so the transcript has a message
     * the timeline does not know about yet.
     */
    onSent: () -> Unit,
    /** Puts words in the message box. Null where the customer can't be texted. */
    onWrite: ((String) -> Unit)? = null,
    /** Sends a text that never arrived again. */
    onSendAgain: suspend (messageId: String) -> Unit = {},
    /** Goes up when a text of this conversation failed, or went out after all. */
    deliveryTick: Int = 0,
    /** The form, opened from the menu beside the message box or from a quote. */
    formOpen: Boolean,
    onCloseForm: () -> Unit,
    /** The work it asks for. See [AskForPayment]. */
    agreed: PaymentPrefill? = null,
    /** An amount of that quote was asked for or written down. */
    onAsked: (quoteId: String, cents: Int) -> Unit = { _, _ -> },
    /** The workspace's Stripe account, or null before that is known. */
    onAccount: (PayoutAccount?) -> Unit = {},
): MoneyPart<PaymentRequest> {
    val repo = remember(graph) { PaymentsRepository(graph.api) }
    val saves = rememberSaves(graph)
    // #228: read in composition and held. Every use below is inside a coroutine
    // lambda, where a `@Composable` lookup cannot go.
    val locale = LocalAppLocale.current
    var accountRefresh by remember(companyId) { mutableIntStateOf(0) }
    var requestsRefresh by remember(conversationId) { mutableIntStateOf(0) }

    ResyncOnResume(conversationId) {
        accountRefresh++
        requestsRefresh++
    }

    // #607: the deposit lands, and this strip says so without anybody touching
    // the phone.
    //
    // INVALIDATE, don't patch. The frame is ID-only — no amount, no currency,
    // no state — so there is nothing in it to paint; and patching would mean a
    // second place that decides what "Paid" looks like, when the row this
    // already renders carries the four timestamps `Payments.state` derives the
    // six-state answer from. Bumping the key re-reads through
    // [rememberCacheFirst], which writes the fresh rows into the process cache
    // on the way past — so the settled row is also what the NEXT cold start
    // paints in its first frame, before any fetch.
    //
    // Only the requests are re-read. The Stripe account is a fact about the
    // workspace that a customer paying cannot change, and it costs a live call
    // to Stripe on the server (see the two lifetimes above).
    LaunchedEffect(conversationId) {
        graph.realtime.events.collect { event ->
            if (paymentMovedOnThread(event, conversationId)) requestsRefresh++
        }
    }

    val accountState = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.payoutAccount(companyId),
        refreshKey = accountRefresh,
        // #315: the observer holds neither `conversations.send` nor
        // `billing.manage`, and `GET /v1/payments/account` requires one of them
        // — so for that role this is a guaranteed 403 on every thread open. Not
        // asked rather than asked-and-refused: a wasted round trip per thread
        // for the role that reads the most of them, and a diagnostics log full
        // of a refusal nobody can act on.
        //
        // The strip below still renders for them from cache when a request
        // exists; what they never get is the ask or the cancel.
        enabled = canAct,
    ) { repo.account(companyId) }
    val account = (accountState as? LoadState.Ready)?.value
    val canCharge = canAct && account?.canCharge == true
    LaunchedEffect(account) { onAccount(account) }

    val requestsState = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.paymentRequests(companyId, conversationId),
        refreshKey = requestsRefresh + deliveryTick,
    ) { repo.requests(companyId, conversationId) }

    val rows = (requestsState as? LoadState.Ready)?.value?.payment_requests ?: emptyList()

    val changer = remember(repo, companyId, conversationId, locale) {
        PaymentChanger(
            repo = repo,
            quotes = QuotesRepository(graph.api),
            companyId = companyId,
            saves = saves,
            locale = locale,
            onNotice = onNotice,
            onUndoable = onUndoable,
            textAgain = onSendAgain,
            onChanged = {
                requestsRefresh++
                onSent()
            },
        )
    }

    fun asked(ask: PaymentAsk) {
        ask.quoteId?.let { onAsked(it, ask.amountCents) }
        requestsRefresh++
        onSent()
    }
    val open = formOpen && canAct && account != null
    var exportingFor by remember(conversationId) { mutableStateOf<String?>(null) }
    exportingFor?.let { contactId ->
        ExportHistoryDialog(
            remember(graph) { ContactMutations(graph.api, BuildConfig.API_URL) }, companyId, contactId, isOwner,
            onDismiss = { exportingFor = null },
        )
    }
    var sending by remember(conversationId) { mutableStateOf(false) }
    return MoneyPart(
        rows = rows,
        lines = paymentRowsToShow(rows).map { row ->
            paymentLine(row, changer.takeIf { canAct }, onWrite, onExport = { exportingFor = row.contact_id })
        },
        // Nobody can tell whether one that is on its way went out.
        onClose = if (open) ({ if (!sending) onCloseForm() }) else null,
        failed = requestsState is LoadState.Failed,
        retry = { requestsRefresh++ },
    ) {
        if (open) key(agreed) {
            AskForPayment(
                account = account,
                saves = saves,
                sending = sending,
                onSending = { sending = it },
                onClose = onCloseForm,
                businessName = businessName,
                messageLocale = messageLocale,
                country = country,
                onRecord = { ask, paidBy ->
                    try {
                        try {
                            repo.record(companyId, conversationId, ask.idempotencyKey, ask.amountCents, ask.description, paidBy, ask.quoteId, ask.taskId)
                        } catch (_: ApiDecodeException) {
                            // It was written down. Only our reading of the answer failed.
                        }
                        saves.say(
                            AppStrings.translate(
                                locale,
                                "payments.recorded",
                                mapOf("amount" to formatMoney(ask.amountCents, ask.currency, locale = locale)),
                            ),
                            onNotice,
                        )
                        asked(ask)
                        true
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale), onNotice)
                        false
                    }
                },
                agreed = agreed,
                onAsk = { ask ->
                    try {
                        repo.createRequest(
                            companyId = companyId,
                            conversationId = conversationId,
                            amountCents = ask.amountCents,
                            description = ask.description,
                            idempotencyKey = ask.idempotencyKey,
                            quoteId = ask.quoteId,
                            taskId = ask.taskId,
                        )
                        saves.say(
                            AppStrings.translate(
                                locale,
                                "thread.askedFor",
                                mapOf(
                                    "amount" to formatMoney(
                                        ask.amountCents,
                                        ask.currency,
                                        locale = locale,
                                    ),
                                ),
                            ),
                            onNotice,
                        )
                        asked(ask)
                        true
                    } catch (cause: ApiDecodeException) {
                        // The request EXISTS and the customer already has the
                        // text. Treating a decode mismatch as a failure would
                        // leave the form open with the amount still in it,
                        // which is how somebody bills a customer twice for one
                        // deposit.
                        asked(ask)
                        true
                    } catch (cause: Exception) {
                        saves.say(cause.userMessage(locale), onNotice)
                        false
                    }
                },
            )
        }
    }
}
