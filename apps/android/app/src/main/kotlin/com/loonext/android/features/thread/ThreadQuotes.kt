package com.loonext.android.features.thread

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.RemoveCircleOutline
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.TimerOff
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.time.TimestampFormat
import com.loonext.android.core.time.parseServerTime
import com.loonext.android.features.payments.PaymentChanger
import com.loonext.android.features.payments.PaymentsRepository
import com.loonext.android.features.payments.paidWays
import com.loonext.android.features.quotes.ONE_PRICE
import com.loonext.android.features.quotes.QUOTE_STATUS_KEYS
import com.loonext.android.features.quotes.Quote
import com.loonext.android.features.quotes.QuotePrices
import com.loonext.android.features.quotes.QuoteStatus
import com.loonext.android.features.quotes.Quotes
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.features.quotes.RemindChoice
import com.loonext.android.features.quotes.WhichPriceDialog
import com.loonext.android.features.quotes.price
import com.loonext.android.features.quotes.pricesOnOffer
import com.loonext.android.features.quotes.readPrices
import com.loonext.android.features.quotes.rememberLastReminded
import com.loonext.android.features.quotes.typedPrices
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.userMessage
import java.time.ZoneId

/**
 * #287 — what this thread has been quoted, and the way to quote it.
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
 * Mirrors apps/web/src/components/thread/quote-lines.tsx.
 */

/** Rows worth keeping above the composer: live, or decided in the last week. */
private const val RECENT_DECISION_MS = 7L * 24 * 60 * 60 * 1000

internal enum class QuoteDecision(val path: String, val label: String, val detail: String) {
    Withdraw("withdraw", "quotes.withdraw", "quotes.withdrawDetail"),
    Decline("decline", "quotes.markDeclined", "quotes.declineCrewDetail"),
    Undo("undo-acceptance", "quotes.undoAcceptance", "quotes.undoAcceptanceDetail"),
}

/** The sent quote the form is writing another version of, and whether the customer can still accept it. */
private data class Revising(val id: String, val open: Boolean)

private data class PendingQuoteDecision(val id: String, val action: QuoteDecision)

private fun canUndoAcceptance(quote: Quote): Boolean = quote.allowed_actions?.contains("undo_acceptance") == true

internal fun isWorthShowing(quote: Quote, now: Long): Boolean {
    // Finished, and its money was asked for: the request is the line of this work now.
    if (quote.task?.done == true && quote.to_bill_cents == null && !quote.settled) return false
    if (canUndoAcceptance(quote) && (parseServerTime(quote.expires_at)?.toEpochMilli() ?: 0L) > now) return true
    // A yes stays until the work it promised has a day.
    if (quote.task?.booked == false) return true
    // Then until its money was asked for.
    if (quote.to_bill_cents != null) return true
    val status = quote.shownStatus(now)
    if (status != QuoteStatus.WITHDRAWN && !Quotes.isDecided(status)) return true
    val decided = parseServerTime(quote.decided_at) ?: return false
    return now - decided.toEpochMilli() < RECENT_DECISION_MS
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun threadQuotes(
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
    /** A change that can be taken back: what happened, and the way back. */
    onUndoable: (String, () -> Unit) -> Unit,
    /** A sent quote goes out as an ordinary text the timeline does not know of. */
    onSent: () -> Unit,
    /** Sends a text that never arrived again. */
    onSendAgain: suspend (messageId: String) -> Unit = {},
    /** What a new quote is written in. */
    currency: BillingCurrency,
    /** Opens the planner with this task's booking up. */
    onBook: (taskId: String) -> Unit,
    /** Tasks their customer can pick a time for. Those say so themselves, so their quote doesn't ask for a day too. */
    offered: Set<String> = emptySet(),
    /** Null while the workspace can't take money. */
    onAskForPayment: ((Quote) -> Unit)?,
    /** Whether a card can pay it, or it can only be written down. */
    canCharge: Boolean = true,
    /** Money was written down for finished work, or that was taken back. */
    onPaid: () -> Unit = {},
): MoneyPart<Quote> {
    val repo = remember(graph) { QuotesRepository(graph.api) }
    var refreshKey by remember { mutableIntStateOf(0) }
    val state = rememberCacheFirst(
        cache = graph.storeCache,
        key = CacheKeys.quotes(companyId, conversationId),
        refreshKey = refreshKey + quoteChangedTick,
    ) { repo.forConversation(companyId, conversationId).data }

    val rows = (state as? LoadState.Ready)?.value ?: emptyList()

    val saves = rememberSaves(graph)
    val haptics = rememberHaptics()
    val locale = LocalAppLocale.current
    var prices by remember { mutableStateOf(ONE_PRICE) }
    var description by remember { mutableStateOf(TextFieldValue()) }
    /** Null until somebody presses it. */
    var remindChoice by remember { mutableStateOf<Boolean?>(null) }
    var sendingId by remember { mutableStateOf<String?>(null) }
    var decision by remember { mutableStateOf<PendingQuoteDecision?>(null) }
    /** Said yes, and has several prices to pick from. */
    var choosing by remember { mutableStateOf<Quote?>(null) }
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

    val lastReminded = rememberLastReminded(repo, companyId, open = showForm)
    val autoRemind = remindChoice
        ?: rows.firstOrNull { it.id == (editId ?: revising?.id) }?.auto_remind
        ?: lastReminded

    fun closeForm() {
        editId = null
        revising = null
        prices = ONE_PRICE
        description = TextFieldValue()
        remindChoice = null
        onCloseDraft()
    }

    fun leaveForm() {
        if (busy) return
        // A new quote keeps what was typed, in case the press was a slip.
        if (editId != null || revising != null) closeForm() else onCloseDraft()
    }

    /** Both put a text in the thread, so both end the same way. */
    fun textCustomer(id: String, text: suspend () -> Unit) {
        sendingId = id
        saves.launch {
            try {
                text()
                haptics.confirm()
                onSent()
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale), onNotice)
            } finally {
                sendingId = null
                refreshKey++
            }
        }
    }
    fun send(id: String) = textCustomer(id) { repo.send(companyId, id) }

    fun openForm(quote: Quote) {
        prices = typedPrices(quote)
        // It has the focus, and more is written after it.
        description = TextFieldValue(quote.description, TextRange(quote.description.length))
        remindChoice = null
    }

    val read = readPrices(prices, locale)

    // The draft is saved first either way, so a text that fails loses nothing typed.
    fun save(sendNow: Boolean) {
        val cents = read.amountCents
        if (cents == null || read.missing != null) {
            onNotice(AppStrings.translate(locale, read.missing ?: "quotes.needAmount"))
            return
        }
        if (description.text.isBlank()) {
            onNotice(AppStrings.translate(locale, "quotes.needDescription"))
            return
        }
        val quoteId = editId
        val work = description.text.trim()
        val expiry = Quotes.defaultExpiry(now)
        busy = true
        saves.launch {
            try {
                val saved = if (quoteId == null) {
                    repo.create(companyId, conversationId, cents, read.options, work, expiry, autoRemind, revising?.id)
                } else {
                    repo.edit(companyId, quoteId, cents, read.options, work, expiry, autoRemind)
                }
                closeForm()
                refreshKey++
                if (sendNow) send(saved.id)
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale), onNotice)
            } finally {
                busy = false
            }
        }
    }

    /** Answers that need no question first. */
    fun answer(id: String, path: String, then: () -> Unit = {}) {
        saves.launch {
            try {
                repo.decide(companyId, id, path)
                haptics.confirm()
                then()
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale), onNotice)
            } finally {
                refreshKey++
            }
        }
    }

    /** Heard on the phone. The line then offers to book the work, so a slip is only undone. */
    fun saidYes(id: String) =
        saves.sayUndoable(AppStrings.translate(locale, "quotes.markAccepted"), { answer(id, QuoteDecision.Undo.path) }, onUndoable)

    val moneyMoved by rememberUpdatedState(onPaid)
    /** What ends finished work to bill, the same as on For you (D338). */
    val changer = remember(repo, companyId, conversationId, locale) {
        PaymentChanger(
            repo = PaymentsRepository(graph.api),
            quotes = repo,
            companyId = companyId,
            saves = saves,
            locale = locale,
            onNotice = onNotice,
            onUndoable = onUndoable,
            textAgain = null,
            onChanged = {
                refreshKey++
                moneyMoved()
            },
        )
    }

    fun setReminders(id: String, on: Boolean) {
        saves.launch {
            try {
                repo.setReminders(companyId, id, on)
                if (!on) saves.sayUndoable(AppStrings.translate(locale, "quotes.remindersStopped"), { setReminders(id, on = true) }, onUndoable)
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale), onNotice)
            } finally {
                refreshKey++
            }
        }
    }

    /** Answers with a question first, which stays up until they are saved. */
    fun decide(then: () -> Unit, save: suspend () -> Unit) {
        deciding = true
        decisionError = null
        saves.launch {
            try {
                save()
                haptics.confirm()
                then()
                refreshKey++
            } catch (cause: Exception) {
                saves.say(cause.userMessage(locale)) { decisionError = it }
            } finally {
                deciding = false
            }
        }
    }

    // The form stands in for the quote it changes, so there is one amount and one way to send it.
    val changing = editId ?: revising?.id
    val lines = shown.filter { it.id != changing }.map { quote ->
        quoteLine(
            quote = quote,
            now = now,
            canAct = canAct,
            offered = quote.task?.id in offered,
            sending = sendingId == quote.id,
            busy = changer.busyId == quote.id,
            onSend = { send(quote.id) },
            onSendAgain = { messageId -> textCustomer(quote.id) { onSendAgain(messageId) } },
            onRemind = { textCustomer(quote.id) { repo.remind(companyId, quote.id) } },
            onStopReminders = { setReminders(quote.id, on = false) },
            onRevise = {
                revising = Revising(quote.id, Quotes.isOutstanding(quote.status, quote.expires_at, now))
                openForm(quote)
            },
            onBook = onBook,
            onAskForPayment = onAskForPayment?.let { ask -> { ask(quote) } },
            canCharge = canCharge,
            onPaid = { way -> quote.workToBill?.let { changer.paidFor(it, way) } },
            onSettle = { quote.workToBill?.let(changer::settle) },
            onUnsettle = { changer.unsettle(quote.id) },
            onSaidYes = {
                if (quote.options == null) {
                    answer(quote.id, "accept") { saidYes(quote.id) }
                } else {
                    decisionError = null
                    choosing = quote
                }
            },
            onDecision = { action ->
                reason = ""
                decisionError = null
                decision = PendingQuoteDecision(quote.id, action)
            },
            onEdit = {
                editId = quote.id
                openForm(quote)
            },
            onDelete = {
                deleteError = null
                deleteId = quote.id
            },
        )
    }

    return MoneyPart(
        rows = rows,
        lines = lines,
        onClose = if (showForm) ::leaveForm else null,
        failed = state is LoadState.Failed,
        retry = { refreshKey++ },
    ) {
        decision?.let { pending ->
            val action = pending.action
            ConfirmDialog(
                title = t(if (action == QuoteDecision.Withdraw) "quotes.withdrawTitle" else action.label),
                body = t(action.detail),
                confirmLabel = t(action.label),
                onConfirm = {
                    val why = reason.trim().takeIf { action == QuoteDecision.Decline }
                    decide(then = { decision = null }) { repo.decide(companyId, pending.id, action.path, why) }
                },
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

        choosing?.let { quote ->
            WhichPriceDialog(
                quote,
                onPick = { option ->
                    val done = {
                        choosing = null
                        saidYes(quote.id)
                    }
                    decide(then = done) { repo.decide(companyId, quote.id, "accept", option = option) }
                },
                onDismiss = { choosing = null },
                pending = deciding,
                error = decisionError,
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
                    saves.launch {
                        try {
                            repo.deleteDraft(companyId, id)
                            if (editId == id) closeForm()
                            deleteId = null
                            refreshKey++
                        } catch (cause: Exception) {
                            saves.say(cause.userMessage(locale)) { deleteError = it }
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

        if (showForm) Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 8.dp)) {
            val workField = remember { FocusRequester() }
            LaunchedEffect(changing) { workField.requestFocus() }
            OutlinedTextField(
                value = description,
                onValueChange = { description = it },
                label = { Text(t("quotes.descriptionLabel")) },
                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp).focusRequester(workField),
            )
            QuotePrices(prices, onChange = { prices = it })
            // The default, said out loud rather than hidden in a field nobody
            // filled in. A price with no expiry binds the business forever.
            Text(
                listOfNotNull(
                    t(if (read.options == null) "quotes.expiresInDays" else "quotes.pricesExpireInDays", "days" to Quotes.EXPIRY_DAYS.toString()),
                    if (revising?.open == true) t("quotes.replaces") else null,
                ).joinToString(" "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
            RemindChoice(autoRemind, { remindChoice = it }, enabled = !busy)
            val typed = read.price(rows.firstOrNull { it.id == (editId ?: revising?.id) }?.money ?: currency, locale)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Button(onClick = { save(sendNow = true) }, enabled = !busy) {
                    Text(if (typed == null) t("quotes.sendQuote") else t("quotes.sendFor", "amount" to typed))
                }
                SecondaryButton(onClick = { save(sendNow = false) }, enabled = !busy) {
                    Text(if (busy) t("quotes.saving") else t("quotes.saveDraft"))
                }
            }
        }
    }
}

/** "Done, $450 to bill": work they agreed a price for, which nobody asked for yet (D338). */
@Composable
internal fun toBillTitle(quote: Quote, cents: Int): String =
    // An amount stays in one piece where the line has to wrap.
    t("thread.leadToBill", "amount" to formatMoney(cents, quote.money, locale = LocalAppLocale.current).replace(' ', '\u00A0'))

/** One quote and what to do next with it, from the day it goes out to the day it is paid (D223). */
@Composable
internal fun quoteLine(
    quote: Quote,
    now: Long,
    canAct: Boolean,
    /** The customer was texted times for it. */
    offered: Boolean = false,
    sending: Boolean,
    /** What was paid for it is being written down. */
    busy: Boolean = false,
    onSend: () -> Unit,
    onSendAgain: (messageId: String) -> Unit = {},
    onRemind: () -> Unit,
    onStopReminders: () -> Unit = {},
    onRevise: () -> Unit,
    onBook: (taskId: String) -> Unit,
    onAskForPayment: (() -> Unit)?,
    canCharge: Boolean = true,
    /** They paid for finished work before anybody asked: "cash" or another way. */
    onPaid: (String) -> Unit = {},
    onSettle: () -> Unit = {},
    onUnsettle: () -> Unit = {},
    onSaidYes: () -> Unit,
    onDecision: (QuoteDecision) -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
): MoneyLine {
    val status = quote.shownStatus(now)
    val open = status == QuoteStatus.SENT || status == QuoteStatus.VIEWED
    fun allowed(action: String) = canAct && quote.allowed_actions?.contains(action) == true
    val toBook = quote.task?.takeIf { canAct && !it.booked && !offered }
    val toBill = quote.to_bill_cents
    val settled = status == QuoteStatus.ACCEPTED && quote.settled && toBill == null
    val booked = status == QuoteStatus.ACCEPTED && quote.task?.booked == true && !quote.task.done
    val failed = quote.failed_text
    // A quote keeps the currency it was written in.
    val locale = LocalAppLocale.current
    val money = quote.price(locale)
    val nextReminder = quote.nextReminder(now)
    val remind = LineAction(t("quotes.remind"), onSelect = onRemind).takeIf { allowed("remind") && failed == null }

    // Nothing is left to do about it, so the way back stands alone: "Undo their yes" beside it is another thing.
    val wayBack = listOf(LineAction(t("quotes.unsettle"), onSelect = onUnsettle)).takeIf { settled && canAct }
    val next = buildList {
        if (settled) return@buildList
        toBook?.let { task -> add(LineAction(t("quotes.bookWork")) { onBook(task.id) }) }
        if (canAct && failed?.send_again == true) add(LineAction(t("thread.sendAgain")) { onSendAgain(failed.message_id) })
        // A text that never arrived is sent again, or can't be. Nothing else about it can go out.
        if (allowed("send") && failed == null) {
            // Several prices are too long to say again beside the title.
            add(LineAction(if (quote.options == null) t("quotes.sendFor", "amount" to money) else t("quotes.sendQuote"), onSelect = onSend))
        }
        if (remind != null && nextReminder == null) add(remind)
        if (status == QuoteStatus.ACCEPTED && canAct && onAskForPayment != null) {
            add(LineAction(t(if (canCharge) "quotes.askForPayment" else "payments.recordAction"), onSelect = onAskForPayment))
        }
        // Nobody presses "Change" next: only quoting again is a step of its own.
        if (allowed("revise") && !open) add(LineAction(t("quotes.quoteAgain"), onSelect = onRevise))
    }
    val rest = wayBack ?: buildList {
        if (settled) return@buildList
        if (toBill != null && canAct) {
            addAll(paidWays(onPaid))
            add(LineAction(t("quotes.settle"), onSelect = onSettle))
        }
        // It reminds them by itself, so doing it now is no longer the next step.
        if (remind != null && nextReminder != null) add(remind)
        if (allowed("revise") && open) add(LineAction(t("quotes.change"), onSelect = onRevise))
        if (allowed("edit")) add(LineAction(t("quotes.change"), onSelect = onEdit))
        if (allowed("accept")) add(LineAction(t("quotes.markAccepted"), onSelect = onSaidYes))
        fun decide(action: QuoteDecision, label: String) = add(LineAction(label) { onDecision(action) })
        if (allowed("decline")) decide(QuoteDecision.Decline, t(QuoteDecision.Decline.label))
        // Away from "Send a reminder", which a slip would text the customer with.
        if (canAct && nextReminder != null) add(LineAction(t("quotes.stopReminders"), onSelect = onStopReminders))
        if (allowed("withdraw")) decide(QuoteDecision.Withdraw, t(QuoteDecision.Withdraw.label))
        if (canUndoAcceptance(quote)) decide(QuoteDecision.Undo, t(QuoteDecision.Undo.label))
        if (allowed("delete")) add(LineAction(t("quotes.deleteDraft"), destructive = true, onSelect = onDelete))
    }
    val reminded = open && failed == null && quote.reminded_at != null && !allowed("remind") && nextReminder == null
    val state = when {
        booked -> "quotes.booked"
        reminded -> "quotes.reminded"
        open && failed == null -> QUOTE_STATUS_KEYS[status]
        else -> null
    }
    val reminderDay = nextReminder?.let {
        TimestampFormat.shortWeekday(it.atZone(ZoneId.systemDefault()).toLocalDate(), locale)
    }
    return MoneyLine(
        id = quote.id,
        rank = when {
            failed != null -> 0
            toBook != null -> 1
            toBill != null -> 2
            status == QuoteStatus.DRAFT -> 4
            open -> 5
            else -> 6
        },
        icon = when {
            failed != null -> Icons.Outlined.ErrorOutline
            toBill != null -> Icons.Outlined.Payments
            settled -> Icons.Outlined.RemoveCircleOutline
            reminded -> Icons.AutoMirrored.Outlined.Send
            booked -> Icons.Outlined.EventAvailable
            status == QuoteStatus.SENT -> Icons.Outlined.Schedule
            status == QuoteStatus.VIEWED -> Icons.Outlined.Visibility
            status == QuoteStatus.ACCEPTED -> Icons.Outlined.CheckCircle
            status == QuoteStatus.DRAFT -> Icons.Outlined.Description
            status == QuoteStatus.WITHDRAWN -> Icons.Outlined.Block
            status == QuoteStatus.DECLINED -> Icons.Outlined.Cancel
            else -> Icons.Outlined.TimerOff
        },
        tone = when {
            failed != null -> LineTone.FAILED
            status == QuoteStatus.ACCEPTED && !settled -> LineTone.GOOD
            else -> LineTone.PLAIN
        },
        title = if (toBill != null && failed == null) toBillTitle(quote, toBill) else t(
            // How it ended is said here. While they still have to answer, the line under it says where it stands.
            when {
                failed != null -> failed.quoteTitle
                open -> "quotes.lineFor"
                settled -> "quotes.settledAt"
                status == QuoteStatus.ACCEPTED -> "thread.leadSaidYes"
                status == QuoteStatus.DECLINED && quote.options != null -> "quotes.leadSaidNoToPrices"
                status == QuoteStatus.DECLINED -> "thread.leadSaidNo"
                status == QuoteStatus.WITHDRAWN -> "thread.leadWithdrawn"
                status == QuoteStatus.EXPIRED -> "thread.leadExpired"
                else -> "thread.leadNotSent"
            },
            "amount" to money,
        ),
        toBook = toBook?.id,
        state = listOfNotNull(state?.let { t(it) }, reminderDay?.let { t("quotes.reminderOn", "day" to it) })
            .joinToString(", ")
            .ifEmpty { null },
        detail = quote.description,
        prices = quote.pricesOnOffer(locale),
        main = next.firstOrNull()?.let {
            NextStep(if (sending) t("quotes.sending") else it.label, listOf(it), busy = sending || busy)
        },
        more = next.drop(1) + rest,
    )
}
