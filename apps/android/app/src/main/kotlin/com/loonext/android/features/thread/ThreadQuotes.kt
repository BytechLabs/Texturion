package com.loonext.android.features.thread

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Send
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loonext.android.core.model.allows
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.payments.Payments
import com.loonext.android.features.quotes.QUOTE_STATUS_KEYS
import com.loonext.android.features.quotes.Quote
import com.loonext.android.features.quotes.QuoteStatus
import com.loonext.android.features.quotes.Quotes
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch

/**
 * #287 — what this thread has been quoted, and the way to quote it.
 *
 * ## Why a strip beside the composer rather than a bubble
 *
 * The same reasoning #224's payment strip settled, and it applies harder here.
 * The message carrying the quote link is already in the transcript exactly as
 * the customer received it. What is NOT in the transcript is the STATE — sent,
 * opened, accepted, lapsed — and three of those four change with nobody in the
 * workspace doing anything. A bubble would have to mutate after the fact, which
 * is the one thing a transcript must never do.
 *
 * ## The status it renders
 *
 * [Quote.shownStatus], never the stored column and never the wire's
 * `effective_status`. Nothing writes `expired`, and a derived string is only as
 * fresh as the read that brought it — see QuotesData.kt.
 *
 * ## The form
 *
 * *Smart Defaults*: the expiry is pre-filled at 14 days. It is the one field
 * whose answer a crew member does not care about and cannot leave blank, so
 * asking them to type it is pure friction; the amount and the work are theirs
 * and are deliberately empty, because a default price is a wrong price.
 *
 * *Ethical Friction, calibrated*: creating is not sending. A draft costs
 * nothing and is invisible to the customer, so it needs no ceremony. SEND is
 * the customer-visible act that binds a price, so the button carries the amount
 * rather than saying "Send" — you cannot press it without the figure in your
 * eye.
 *
 * Mirrors apps/web/src/components/thread/quote-strip.tsx.
 */

/** Rows worth keeping above the composer: live, or decided in the last week. */
private const val RECENT_DECISION_MS = 7L * 24 * 60 * 60 * 1000

/** The expiry a crew member does not have to think about. */
private const val DEFAULT_EXPIRY_DAYS = 14L

internal enum class QuoteDecision(val path: String, val label: String, val detail: String) {
    Withdraw("withdraw", "quotes.withdraw", "quotes.withdrawDetail"),
    Decline("decline", "quotes.markDeclined", "quotes.declineCrewDetail"),
    Undo("undo-acceptance", "quotes.undoAcceptance", "quotes.undoAcceptanceDetail"),
}

/** The sent quote the form is writing another version of, and whether the customer can still accept it. */
private data class Revising(val id: String, val open: Boolean)

private data class PendingQuoteDecision(val id: String, val action: QuoteDecision)

private fun canUndoAcceptance(quote: Quote, now: Long): Boolean =
    quote.allowed_actions?.contains("undo_acceptance") == true &&
        (parseServerTime(quote.expires_at)?.toEpochMilli() ?: 0L) > now

internal fun isWorthShowing(quote: Quote, now: Long): Boolean {
    if (canUndoAcceptance(quote, now)) return true
    // A yes stays until the work it promised has a day.
    if (quote.task?.booked == false) return true
    val status = quote.shownStatus(now)
    if (status != QuoteStatus.WITHDRAWN && !Quotes.isDecided(status)) return true
    val decided = parseServerTime(quote.decided_at) ?: return false
    return now - decided.toEpochMilli() < RECENT_DECISION_MS
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ThreadQuotes(
    graph: AppGraph,
    companyId: String,
    conversationId: String,
    quoteChangedTick: Int,
    /**
     * May this reader act? A view-only observer (#315) still SEES what the
     * thread was quoted — that is a fact about the conversation they are here
     * to read — and is offered no way to add or send one.
     */
    canAct: Boolean,
    draftOpen: Boolean,
    onCloseDraft: () -> Unit,
    onNotice: (String) -> Unit,
    /** A sent quote goes out as an ordinary text the timeline does not know of. */
    onSent: () -> Unit,
    /** What a new quote is written in. */
    currency: BillingCurrency,
    /** Opens the planner with this task's booking up. */
    onBook: (taskId: String) -> Unit,
    /** Null while the workspace can't take money. */
    onAskForPayment: ((Quote) -> Unit)?,
    /** Whether a card can pay it, or it can only be written down. */
    canCharge: Boolean = true,
    modifier: Modifier = Modifier,
) {
    val repo = remember(graph) { QuotesRepository(graph.api) }
    var refreshKey by remember { mutableIntStateOf(0) }
    val state = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.quotes(companyId, conversationId),
        refreshKey = refreshKey + quoteChangedTick,
    ) { repo.forConversation(companyId, conversationId).data }

    val rows = (state as? LoadState.Ready)?.value ?: emptyList()

    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    var amount by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var sendingId by remember { mutableStateOf<String?>(null) }
    var decision by remember { mutableStateOf<PendingQuoteDecision?>(null) }
    var deciding by remember { mutableStateOf(false) }
    var decisionError by remember { mutableStateOf<String?>(null) }
    var reason by remember { mutableStateOf("") }
    var editId by remember { mutableStateOf<String?>(null) }
    var revising by remember { mutableStateOf<Revising?>(null) }
    var deleteId by remember { mutableStateOf<String?>(null) }
    var deleteError by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    val now = System.currentTimeMillis()
    val shown = rows.filter { isWorthShowing(it, now) }
    val showForm = canAct && (draftOpen || editId != null || revising != null)

    if (shown.isEmpty() && !showForm) return

    fun closeForm() {
        editId = null
        revising = null
        amount = ""
        description = ""
        onCloseDraft()
    }

    /** Both put a text in the thread, so both end the same way. */
    fun textCustomer(id: String, text: suspend () -> Unit) {
        sendingId = id
        coroutines.launch {
            try {
                text()
                haptics.confirm()
                onSent()
            } catch (cause: Exception) {
                onNotice(cause.userMessage(locale))
            } finally {
                sendingId = null
                refreshKey++
            }
        }
    }
    fun send(id: String) = textCustomer(id) { repo.send(companyId, id) }

    // The draft is saved first either way, so a text that fails loses nothing typed.
    fun save(sendNow: Boolean) {
        val cents = Payments.parseAmountToCents(amount, locale)
        if (cents == null || cents <= 0) {
            onNotice(AppStrings.translate(locale, "quotes.needAmount"))
            return
        }
        if (description.isBlank()) {
            onNotice(AppStrings.translate(locale, "quotes.needDescription"))
            return
        }
        val quoteId = editId
        val work = description.trim()
        val expiry = java.time.Instant
            .ofEpochMilli(now + DEFAULT_EXPIRY_DAYS * 24 * 60 * 60 * 1000)
            .toString()
        busy = true
        coroutines.launch {
            try {
                val saved = if (quoteId == null) {
                    repo.create(companyId, conversationId, cents, work, expiry, revising?.id)
                } else {
                    repo.edit(companyId, quoteId, cents, work, expiry)
                }
                closeForm()
                refreshKey++
                if (sendNow) send(saved.id)
            } catch (cause: Exception) {
                onNotice(cause.userMessage(locale))
            } finally {
                busy = false
            }
        }
    }

    fun decide(pending: PendingQuoteDecision) {
        val declineReason = reason.trim().takeIf { pending.action == QuoteDecision.Decline }
        deciding = true
        decisionError = null
        coroutines.launch {
            try {
                repo.decide(companyId, pending.id, pending.action.path, declineReason)
                haptics.confirm()
                decision = null
                refreshKey++
            } catch (cause: Exception) {
                decisionError = cause.userMessage(locale)
            } finally {
                deciding = false
            }
        }
    }

    decision?.let { pending ->
        val action = pending.action
        ConfirmDialog(
            title = t(if (action == QuoteDecision.Withdraw) "quotes.withdrawTitle" else action.label),
            body = t(action.detail),
            confirmLabel = t(action.label),
            onConfirm = { decide(pending) },
            onDismiss = { if (!deciding) decision = null },
            destructive = true,
            pending = deciding,
            error = decisionError,
            confirmEnabled = action != QuoteDecision.Decline || reason.isNotBlank(),
            extraContent = if (action == QuoteDecision.Decline) {
                {
                    OutlinedTextField(
                        value = reason,
                        onValueChange = { reason = it.take(500) },
                        label = { Text(t("quotes.declineReason")) },
                        enabled = !deciding,
                    )
                }
            } else null,
        )
    }

    deleteId?.let { id ->
        ConfirmDialog(
            title = t("quotes.deleteDraft"),
            body = t("quotes.deleteDraftDetail"),
            confirmLabel = t("quotes.deleteDraft"),
            onConfirm = {
                busy = true
                deleteError = null
                coroutines.launch {
                    try {
                        repo.deleteDraft(companyId, id)
                        if (editId == id) closeForm()
                        deleteId = null
                        refreshKey++
                    } catch (cause: Exception) {
                        deleteError = cause.userMessage(locale)
                    } finally {
                        busy = false
                    }
                }
            },
            onDismiss = { if (!busy) deleteId = null },
            destructive = true,
            pending = busy,
            error = deleteError,
        )
    }

    Column(modifier.fillMaxWidth().padding(horizontal = 4.dp)) {
        // The form a row opened takes the rows' place, so it stays above the keyboard.
        if (editId == null && revising == null) shown.forEach { quote ->
            QuoteRow(
                quote = quote,
                now = now,
                canAct = canAct,
                sending = sendingId == quote.id,
                onSend = { send(quote.id) },
                onRemind = { textCustomer(quote.id) { repo.remind(companyId, quote.id) } },
                onRevise = {
                    revising = Revising(quote.id, Quotes.isOutstanding(quote.status, quote.expires_at, now))
                    amount = typedAmount(quote.amount_cents)
                    description = quote.description
                },
                onBook = onBook,
                onAskForPayment = onAskForPayment?.let { ask -> { ask(quote) } },
                canCharge = canCharge,
                onDecision = { action ->
                    reason = ""
                    decisionError = null
                    decision = PendingQuoteDecision(quote.id, action)
                },
                onEdit = {
                    editId = quote.id
                    amount = typedAmount(quote.amount_cents)
                    description = quote.description
                },
                onDelete = {
                    deleteError = null
                    deleteId = quote.id
                },
            )
        }

        if (showForm) {
            Row(
                Modifier.fillMaxWidth().padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                OutlinedTextField(
                    value = amount,
                    onValueChange = { amount = it },
                    label = { Text(t("quotes.amountLabel")) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(0.4f),
                )
                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it },
                    label = { Text(t("quotes.descriptionLabel")) },
                    singleLine = true,
                    modifier = Modifier.weight(0.6f),
                )
            }
            // The default, said out loud rather than hidden in a field nobody
            // filled in. A price with no expiry binds the business forever.
            Text(
                listOfNotNull(
                    t("quotes.expiresInDays", "days" to DEFAULT_EXPIRY_DAYS.toString()),
                    if (revising?.open == true) t("quotes.replaces") else null,
                ).joinToString(" "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
            val typed = Payments.parseAmountToCents(amount, locale)?.takeIf { it > 0 }
            val money = rows.firstOrNull { it.id == (editId ?: revising?.id) }?.money ?: currency
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Button(onClick = { save(sendNow = true) }, enabled = !busy) {
                    Text(
                        if (typed == null) t("quotes.sendQuote")
                        else t("quotes.sendFor", "amount" to formatMoney(typed, money, locale = locale)),
                    )
                }
                SecondaryButton(onClick = { save(sendNow = false) }, enabled = !busy) {
                    Text(if (busy) t("quotes.saving") else t("quotes.saveDraft"))
                }
                SecondaryButton(
                    // A new quote keeps what was typed, in case the press was a slip.
                    onClick = { if (editId != null || revising != null) closeForm() else onCloseDraft() },
                    enabled = !busy,
                ) { Text(t("common.cancel")) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun QuoteRow(
    quote: Quote,
    now: Long,
    canAct: Boolean,
    sending: Boolean,
    onSend: () -> Unit,
    onRemind: () -> Unit,
    onRevise: () -> Unit,
    onBook: (taskId: String) -> Unit,
    onAskForPayment: (() -> Unit)?,
    canCharge: Boolean = true,
    onDecision: (QuoteDecision) -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    val status = quote.shownStatus(now)
    val open = status == QuoteStatus.SENT || status == QuoteStatus.VIEWED
    fun allowed(action: String) = canAct && quote.allowed_actions?.contains(action) == true
    val decisions = listOfNotNull(
        QuoteDecision.Withdraw.takeIf { allowed("withdraw") },
        QuoteDecision.Decline.takeIf { allowed("decline") },
        QuoteDecision.Undo.takeIf { canUndoAcceptance(quote, now) },
    )
    var menuOpen by remember { mutableStateOf(false) }
    // The row carries its own currency, the way a payment request does: a quote
    // is denominated when it is written, and a workspace that later changes
    // billing currency must not restate old prices.
    val money = formatMoney(quote.amount_cents, quote.money, locale = LocalAppLocale.current)

    Column(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(
                Icons.Outlined.Description,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(money, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            Text(
                quote.description,
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                t(QUOTE_STATUS_KEYS[status] ?: "quotes.statusDraft"),
                fontSize = 13.sp,
                color = when (status) {
                    QuoteStatus.ACCEPTED -> MaterialTheme.colorScheme.primary
                    QuoteStatus.EXPIRED, QuoteStatus.DECLINED, QuoteStatus.WITHDRAWN ->
                        MaterialTheme.colorScheme.onSurfaceVariant
                    else -> MaterialTheme.colorScheme.onSurface
                },
            )
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            quote.task?.takeIf { canAct && !it.booked }?.let { task ->
                RowAction(t("quotes.bookWork")) { onBook(task.id) }
            }
            if (status == QuoteStatus.ACCEPTED && canAct && onAskForPayment != null) {
                RowAction(t(if (canCharge) "quotes.askForPayment" else "payments.recordAction"), onClick = onAskForPayment)
            }
            if (status == QuoteStatus.DRAFT && canAct && quote.allowed_actions.allows("send")) {
                // The amount rides on the button: this is the act the customer
                // sees, and it binds a price.
                SecondaryButton(onClick = onSend, enabled = !sending, compact = true) {
                    Icon(
                        Icons.Outlined.Send,
                        contentDescription = null,
                        modifier = Modifier.padding(end = 4.dp),
                    )
                    Text(
                        if (sending) t("quotes.sending") else t("quotes.sendFor", "amount" to money),
                        fontSize = 13.sp,
                    )
                }
            }
            if (allowed("remind")) {
                RowAction(t(if (sending) "quotes.sending" else "quotes.remind"), !sending, onRemind)
            } else if (open && quote.reminded_at != null) {
                Text(
                    t("quotes.reminded"),
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (allowed("revise")) {
                RowAction(t(if (open) "quotes.change" else "quotes.quoteAgain"), !sending, onRevise)
            }
            if (allowed("edit")) {
                IconButton(onClick = onEdit) {
                    Icon(Icons.Outlined.Edit, contentDescription = t("quotes.editDraft"))
                }
            }
            if (allowed("delete")) {
                IconButton(onClick = onDelete) {
                    Icon(Icons.Outlined.DeleteOutline, contentDescription = t("quotes.deleteDraft"))
                }
            }
            if (decisions.isNotEmpty()) {
                Box {
                    IconButton(onClick = { menuOpen = true }, enabled = !sending) {
                        Icon(Icons.Outlined.MoreHoriz, contentDescription = t("quotes.moreActions"))
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        decisions.forEach { action ->
                            DropdownMenuItem(
                                text = { Text(t(action.label)) },
                                onClick = {
                                    menuOpen = false
                                    onDecision(action)
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RowAction(label: String, enabled: Boolean = true, onClick: () -> Unit) {
    SecondaryButton(onClick = onClick, enabled = enabled, compact = true) { Text(label, fontSize = 13.sp) }
}
