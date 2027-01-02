package com.loonext.android.features.thread

import android.icu.text.ListFormatter
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import com.loonext.android.AppGraph
import com.loonext.android.core.compose.OnMyWay
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.FailedText
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.MessageStatus
import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TaskOnMyWay
import com.loonext.android.core.model.doneToggleAllowed
import com.loonext.android.core.time.LocalWorkspaceZone
import com.loonext.android.features.compose.mmsKindOf
import com.loonext.android.features.payments.PaymentRequest
import com.loonext.android.features.payments.PaymentRequestPage
import com.loonext.android.features.payments.PaymentState
import com.loonext.android.features.payments.PayoutAccount
import com.loonext.android.features.payments.moneyCurrency
import com.loonext.android.features.quotes.Quote
import com.loonext.android.features.quotes.QuotesRepository
import com.loonext.android.features.quotes.price
import com.loonext.android.features.settings.BillingCurrency
import com.loonext.android.features.settings.formatMoney
import com.loonext.android.features.tasks.TaskGroup
import com.loonext.android.features.tasks.TaskMutations
import com.loonext.android.features.tasks.TaskWhen
import com.loonext.android.features.tasks.VisitOffer
import com.loonext.android.features.tasks.assigneeIdList
import com.loonext.android.features.tasks.doneTiming
import com.loonext.android.features.tasks.formatWhen
import com.loonext.android.features.tasks.groupTasks
import com.loonext.android.features.tasks.offerLine
import com.loonext.android.features.tasks.parseInstant
import com.loonext.android.features.tasks.taskClock
import com.loonext.android.features.tasks.tellThemStep
import com.loonext.android.features.tasks.whileAsking
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.LoadState
import java.time.Instant
import java.time.ZonedDateTime
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.update

/** Two lines of a phone, so the arrow after a long note's words is never cut off. */
private const val NOTE_WORDS = 76

/** What the line under a customer's name says, with the one button for it (D245). */
internal class LeadLine(
    val id: String,
    /** It can wait, so it is said without a colour or a button. */
    val quiet: Boolean = false,
    /** Somebody is expected at the customer's, rather than having something to finish. */
    val visit: Boolean = false,
    /** The detail is a reason to look before pressing. */
    val warns: Boolean = false,
    /** The title is what the customer was told about today. */
    val told: Told? = null,
    val tone: LeadTone,
    val title: String,
    val detail: String,
    val step: NextStep? = null,
    /** The step is finishing the task, which the circle beside it in the list does too. */
    val finishes: Boolean = false,
)

/** Whether somebody still arrives when the customer was told. */
internal enum class Told { HOLDS, OUTDATED }

/**
 * Everything about a customer that is not a text: the money, the tasks and the
 * notes, and which one of them needs somebody now. The line under the name and
 * the list behind it both read this, so they can't disagree.
 *
 * Mirrors apps/web/src/components/thread/use-work.ts.
 */
internal class ThreadWork(
    /** Null when no money and no task is open, and nobody left a note to see. */
    val lead: LeadLine?,
    /** Open ones first, soonest first, then the done ones. */
    val tasks: List<TaskRow>,
    /** Said yes to with no day yet. The money already lists it, with the way to book it. */
    val sold: Set<String>,
    val tasksFailed: Boolean,
    /** Pinned ones first, finished ones last. */
    val notes: List<Message>,
    /** To where it was written. From then on it is no news. */
    val onOpenNote: (noteId: String) -> Unit,
)

internal class TaskRow(
    val task: Task,
    val time: TaskWhen?,
    val late: Boolean,
    val line: String,
    /** The times they were texted for it, while it still waits for one. */
    val offer: VisitOffer? = null,
    /** The same without who has it, for under a line that names them. */
    val day: String = line,
) {
    /** Its line says when somebody is going. */
    val visit: Boolean get() = offer == null && time?.booked == true
}

/** The money both halves of the conversation read, most pressing first. */
internal class ThreadMoney(
    val payments: List<PaymentRequest> = emptyList(),
    val quotes: List<Quote> = emptyList(),
    val lines: List<MoneyLine> = emptyList(),
    val newQuote: (() -> Unit)? = null,
    val askForPayment: (() -> Unit)? = null,
    val failed: Boolean = false,
    val retry: () -> Unit = {},
    /** Leaves the form that is open. Null while none is. */
    val onClose: (() -> Unit)? = null,
    /** The form that is open, and the questions a line asks. */
    val panel: @Composable () -> Unit = {},
) {
    /** What somebody can start, from the list's own "+". */
    val actions: List<LineAction>
        @Composable get() = listOfNotNull(
            newQuote?.let { LineAction(t("quotes.newQuote"), onSelect = it) },
            askForPayment?.let { LineAction(t("payments.recordAction"), onSelect = it) },
        )
}

/**
 * The payments and the quotes of a conversation. Nothing for a notes-only member,
 * who can't ask a customer for money (#106); a view-only observer sees it and is
 * offered nothing (#315).
 */
@Composable
internal fun rememberThreadMoney(
    graph: AppGraph,
    controller: ThreadController,
    canAct: Boolean,
    isOwner: Boolean,
    /** Opens the planner with this task's booking up. */
    onBook: (taskId: String) -> Unit,
    onNotice: (String) -> Unit,
    /** A form is about to open, in the panel. */
    onOpenForm: () -> Unit,
    /** Puts words in the message box. Null where the customer can't be texted. */
    onWrite: ((String) -> Unit)?,
    /** The work whose money was asked for elsewhere, and what forgets that once it is answered (D338, D345). */
    askFor: PaymentPrefill? = null,
    onAsked: () -> Unit = {},
): ThreadMoney {
    val detail = controller.conversation
    if (detail == null || detail.viewer_level == "note") return ThreadMoney()
    val conversationId = controller.conversationId
    var quoting by remember(conversationId) { mutableStateOf(false) }
    var asking by remember(conversationId) { mutableStateOf(false) }
    /** What the payment form that is open asks for, when that is known. */
    var agreed by remember(conversationId) { mutableStateOf<PaymentPrefill?>(null) }
    fun ask(about: PaymentPrefill?) {
        quoting = false
        agreed = about
        asking = true
    }
    /** Goes up when a quote's money was written down, which both lists show. */
    var paidTick by remember(conversationId) { mutableIntStateOf(0) }
    // Null until the workspace's own answer is in, and the ways to ask wait for it.
    var account by remember(conversationId) { mutableStateOf<PayoutAccount?>(null) }
    val payments = threadPayments(
        graph = graph,
        companyId = controller.companyId,
        conversationId = conversationId,
        businessName = controller.company?.name,
        messageLocale = MessageLocale.resolve(detail.contact.locale, controller.company?.locale),
        country = controller.company?.country,
        canAct = canAct,
        isOwner = isOwner,
        onNotice = onNotice,
        onUndoable = controller::offerUndo,
        // The ask went out as an ordinary text, so the transcript has a
        // message the timeline does not know about yet.
        onSent = controller::refreshAfterReconnect,
        onWrite = onWrite,
        onSendAgain = controller::sendAgain,
        // Finished work is what a new payment is most likely for.
        deliveryTick = controller.deliveryTick + controller.taskChangedTick + paidTick,
        formOpen = asking,
        onCloseForm = {
            asking = false
            agreed = null
        },
        agreed = agreed,
        // At once, or its line would ask for the same money until it is read again.
        onAsked = { quoteId, cents ->
            graph.storeCache.flowOf<List<Quote>>(CacheKeys.quotes(controller.companyId, conversationId)).update { quotes ->
                quotes?.map { if (it.id == quoteId) it.copy(to_bill_cents = it.to_bill_cents?.minus(cents)?.takeIf { left -> left > 0 }) else it }
            }
        },
        onAccount = { account = it },
    )
    val quotes = threadQuotes(
        graph = graph,
        companyId = controller.companyId,
        conversationId = conversationId,
        // A booked task ends the offer to book it.
        quoteChangedTick = controller.quoteChangedTick + controller.taskChangedTick + controller.deliveryTick,
        canAct = canAct,
        draftOpen = quoting,
        onCloseDraft = { quoting = false },
        currency = moneyCurrency(account, controller.company?.country),
        onBook = onBook,
        offered = controller.visitOffers.map { it.task_id }.toSet(),
        onAskForPayment = if (account != null) ({ ask(PaymentPrefill(it.description, it.to_bill_cents ?: it.amount_cents, quoteId = it.id)) }) else null,
        canCharge = canAct && account?.canCharge == true,
        onPaid = {
            paidTick++
            controller.refreshAfterReconnect()
        },
        onNotice = onNotice,
        onUndoable = controller::offerUndo,
        onSent = controller::refreshAfterReconnect,
        onSendAgain = controller::sendAgain,
    )
    LaunchedEffect(askFor) {
        val about = askFor?.takeIf { canAct } ?: return@LaunchedEffect
        val id = about.quoteId
        if (id == null) {
            ask(about)
            onAsked()
            return@LaunchedEffect
        }
        // Read again: somebody may have asked already, and then the conversation says so.
        val newest = runCatching { QuotesRepository(graph.api).forConversation(controller.companyId, conversationId).data }
        val quote = newest.getOrDefault(quotes.rows).firstOrNull { it.id == id }
        quote?.to_bill_cents?.let { ask(PaymentPrefill(quote.description, it, quoteId = id)) }
        onAsked()
    }
    val onClose = quotes.onClose ?: payments.onClose
    val formOpen = onClose != null
    val openForm by rememberUpdatedState(onOpenForm)
    LaunchedEffect(formOpen) { if (formOpen) openForm() }
    val page by graph.storeCache.flowOf<PaymentRequestPage>(CacheKeys.paymentRequests(controller.companyId, conversationId))
        .collectAsState()
    return ThreadMoney(
        payments = payments.rows,
        quotes = quotes.rows,
        lines = (payments.lines + quotes.lines).sortedBy { it.rank },
        newQuote = if (canAct) ({
            asking = false
            agreed = null
            quoting = true
        }) else null,
        // Not before the work finished last is known, or the form would open without it.
        askForPayment = if (canAct && account != null && (page != null || payments.failed)) ({
            ask(page?.work_done?.let { PaymentPrefill(it.title, taskId = it.task_id, isGuess = true) })
        }) else null,
        failed = payments.failed || quotes.failed,
        retry = {
            if (payments.failed) payments.retry()
            if (quotes.failed) quotes.retry()
        },
        onClose = onClose,
        panel = {
            payments.panel()
            quotes.panel()
        },
    )
}

@Composable
internal fun rememberThreadWork(
    graph: AppGraph,
    controller: ThreadController,
    money: ThreadMoney,
    meUserId: String,
    names: Map<String, String>,
    canWrite: Boolean,
    /** They can be texted from here, so "On my way" can go out. */
    canText: Boolean,
    onText: suspend (String) -> Boolean,
    onBookTask: (taskId: String) -> Unit,
    onLate: () -> Unit,
    onShowNote: (noteId: String) -> Unit,
): ThreadWork {
    val locale = LocalAppLocale.current
    // It changes by itself: a visit gets under way while the screen is open.
    val zone = LocalWorkspaceZone.current
    var now by remember(zone) { mutableStateOf(ZonedDateTime.now(zone)) }
    LaunchedEffect(zone) {
        while (true) {
            delay(CLOCK_TICK_MS)
            now = ZonedDateTime.now(zone)
        }
    }
    var seenNote by remember(controller) { mutableStateOf<String?>(null) }
    val teammate = t("thread.teammate")
    val you = t("thread.you")
    // Somebody who works alone knows that it's theirs.
    fun crewOf(task: Task) = task.assigneeIdList
        .takeUnless { ids -> names.size <= 1 && ids.all { it == meUserId } }.orEmpty()
        .map { id -> if (id == meUserId) you else names[id] ?: teammate }

    val all = (controller.conversationTasks as? LoadState.Ready)?.value.orEmpty()
    // An answer is listed before newer times for the same task, so it is the one that stays.
    val offers = controller.visitOffers.distinctBy { it.task_id }.associateBy { it.task_id }
    @Composable
    fun row(task: Task, time: TaskWhen?, group: TaskGroup): TaskRow {
        val late = group == TaskGroup.Overdue
        val offer = offers[task.id]
        val day = offer?.let { offerLine(it, now, locale) } ?: taskLine(time, late, emptyList(), now, locale)
        return TaskRow(task, time, late, if (offer == null) taskLine(time, late, crewOf(task), now, locale) else day, offer, day)
    }
    val grouped = groupTasks(all.filterNot { it.done }, now)
    val open = grouped.flatMap { (group, rows) -> rows.map { row(it.task, it.time, group) } }
    val today = grouped.firstOrNull { it.group == TaskGroup.Today }?.rows.orEmpty().associate { it.task.id to it.time?.at }
    // A note that became a task is that task here, so it isn't said twice.
    val taskNotes = all.mapNotNull { it.message_id }.toSet()
    val notes = controller.notes.filterNot { it.id in taskNotes }
    val newestNote = notes.firstOrNull { it.sent_by_user_id != meUserId }?.takeIf { it.id != seenNote }

    /** About how many lines of a phone's screen were written after something. */
    fun linesSince(at: String) = controller.messages.filter { it.created_at > at }.sumOf { linesOf(it.body, it.attachments.isNotEmpty()) }

    val facts = LeadFacts(
        now = now.toInstant().toString(),
        seenUntil = controller.seenUntil,
        payments = money.payments.map { LeadPayment(it.id, leadState(it), it.paid_at, isLate(it), undelivered = it.failed_text != null) },
        quotes = money.quotes.map {
            val at = now.toInstant().toEpochMilli()
            LeadQuote(
                id = it.id,
                status = it.shownStatus(at),
                toBook = it.task?.booked == false && it.task.id !in offers,
                toBill = it.to_bill_cents != null,
                canSend = it.allowed_actions?.contains("send") == true,
                canRemind = it.allowed_actions?.contains("remind") == true && it.nextReminder(at) == null,
                undelivered = it.failed_text != null,
            )
        },
        tasks = open.map {
            LeadTask(it.task.id, it.task.id in today, today[it.task.id]?.toInstant()?.toString(), it.late)
        },
        offers = open.mapNotNull { row -> row.offer?.let { LeadOffer(row.task.id, picked = it.picked != null) } },
        note = newestNote?.let { LeadNote(it.id, it.created_at, linesSince(it.created_at)) },
    )
    val lead = conversationLead(facts)
    val visitToday = lead?.takeIf { it.kind == LeadKind.TODAY }?.let { today -> open.firstOrNull { it.task.id == today.id && it.time?.booked == true } }
    val read = rememberTrip(graph, controller, visitToday?.task?.id)
    val trip = read?.whileAsking(graph.textQuestion.isAbout(visitToday?.task?.id))
    val isVoid = read?.expected != null
    val tellThem = tellThemStep(graph, controller.companyId, visitToday?.task?.id)
    val late = if (trip?.late == true) LineAction(t("contactsTasks.planLate"), onSelect = onLate) else null
    val expected = trip?.expected?.let { told -> parseInstant(told.there_at)?.let { told.by to it } }
    // Whoever told them so in a text, which everybody here can see.
    val coming = if (isVoid) null else OnMyWay.onTheWay(controller.messages, now.toInstant())
    val say = LeadWords(
        money = money,
        tasks = open,
        now = now,
        coming = coming?.takeIf { it.driving }?.let { onTheWayWords(it.thereAt, now, names[it.by] ?: teammate, isMe = it.by == meUserId) },
        expects = expected?.let { (by, at) -> stillExpects(at, now, names[by] ?: t("thread.sysATeammate"), isMe = by == meUserId) },
        left = coming != null,
        canWrite = canWrite,
        onDone = controller::toggleTaskDone,
        onBookPicked = controller::bookPicked.takeIf { canWrite && canText },
        onBookTask = onBookTask,
        bookingPicked = controller.bookingPicked,
        onMyWay = onMyWayStep(controller, late, isVoid, onText)
            .takeIf { canText && (if (expected == null) coming == null else trip.choices.isNotEmpty()) },
        late = late?.let { NextStep(it.label, listOf(it)) },
        tellThem = tellThem.takeIf { trip?.tell == true },
        isMine = { task -> task.assigneeIdList.isEmpty() || meUserId in task.assigneeIdList },
        crewOf = ::crewOf,
        canSee = { id -> controller.messages.any { it.id == id && linesSince(it.created_at) < LINES_IN_SIGHT } },
    )
    val line = when {
        lead == null -> null
        newestNote != null && lead.id == newestNote.id -> LeadLine(
            id = newestNote.id,
            tone = LeadTone.NOTE,
            title = "${newestNote.sent_by_user_id?.let(names::get) ?: teammate}: ${snippetOf(newestNote)}"
                .let { if (it.length > NOTE_WORDS) it.take(NOTE_WORDS - 1).trimEnd() + "…" else it },
            detail = "",
        )
        else -> say.line(lead)
    }
    return ThreadWork(
        lead = line,
        tasks = open + all.filter { it.done }.sortedByDescending { it.done_at }.map {
            TaskRow(it, time = null, late = false, line = doneTiming(it.done_at, now, locale)?.visible.orEmpty())
        },
        sold = open.filter { row -> row.time == null && money.lines.any { it.toBook == row.task.id } }.map { it.task.id }.toSet(),
        tasksFailed = controller.conversationTasks is LoadState.Failed,
        notes = notes.sortedBy(::noteRank),
        onOpenNote = {
            seenNote = it
            onShowNote(it)
        },
    )
}

private const val CLOCK_TICK_MS = 60_000L

/** What each kind of thing says on the line. */
private class LeadWords(
    private val money: ThreadMoney,
    private val tasks: List<TaskRow>,
    private val now: ZonedDateTime,
    /** Who is on the way there, and about when they said they'd arrive. Null when nobody is. */
    private val coming: String?,
    /** When the customer still expects somebody, once the visit got a later time that nobody told them. */
    private val expects: String?,
    /** Somebody said they were going, whether or not they are still on the way. */
    private val left: Boolean,
    private val canWrite: Boolean,
    private val onDone: (Task) -> Unit,
    /** Books the time they answered with. Null for somebody who can't text them. */
    private val onBookPicked: ((offerId: String) -> Unit)?,
    private val onBookTask: (taskId: String) -> Unit,
    private val bookingPicked: Boolean,
    /** Null once it went out, or when they can't be texted. */
    private val onMyWay: NextStep?,
    /** Null for who doesn't drive there themselves. */
    private val late: NextStep?,
    /** Null where no text can tell them. */
    private val tellThem: NextStep?,
    private val isMine: (Task) -> Boolean,
    private val crewOf: (Task) -> List<String>,
    /** The text itself says that it failed and offers to send it again, so while it can be seen nothing else does. */
    private val canSee: (messageId: String) -> Boolean,
) {
    @Composable
    fun line(lead: Lead): LeadLine? {
        money.payments.firstOrNull { it.id == lead.id }?.let { return payment(lead.kind, it) }
        money.quotes.firstOrNull { it.id == lead.id }?.let { return quote(lead.kind, it) }
        return tasks.firstOrNull { it.task.id == lead.id }?.let { task(lead, it) }
    }

    private fun lineOf(lineId: String): MoneyLine? = money.lines.firstOrNull { it.id == lineId }

    private fun stepOf(lineId: String): NextStep? = lineOf(lineId)?.main

    private fun undelivered(id: String, title: String, detail: String, failed: FailedText) = LeadLine(
        id = id,
        tone = LeadTone.FAILED,
        title = title,
        detail = detail,
        step = if (failed.send_again && !canSee(failed.message_id)) stepOf(id) else null,
    )

    /** An amount stays in one piece where the line has to wrap. */
    @Composable
    private fun amount(cents: Int, currency: BillingCurrency): String =
        formatMoney(cents, currency, locale = LocalAppLocale.current).replace(' ', '\u00A0')

    @Composable
    private fun payment(kind: LeadKind, row: PaymentRequest): LeadLine {
        val said = "amount" to amount(row.amount_cents, row.money)
        if (kind == LeadKind.UNDELIVERED) row.failed_text?.let { return undelivered(row.id, t(it.requestTitle, said), row.description, it) }
        if (kind == LeadKind.PAID) {
            return LeadLine(row.id, tone = LeadTone.GOOD, title = t("thread.leadPaid", said), detail = row.description)
        }
        if (kind == LeadKind.DISPUTED) {
            val note = row.dispute?.let { disputeNote(it) }
            return LeadLine(row.id, tone = LeadTone.LATE, title = t("thread.leadDisputed", said), detail = note ?: row.description, step = stepOf(row.id))
        }
        // Everything they owe, so nobody takes the first amount for all of it.
        val owed = money.payments.filter { it.state == PaymentState.REQUESTED || it.can("mark_paid") }
        if (owed.size > 1 || kind.quiet) {
            return LeadLine(
                // None of the amounts stands for all of them.
                id = if (owed.size > 1) "owed" else row.id,
                quiet = kind.quiet,
                tone = if (kind.quiet) LeadTone.PLAIN else LeadTone.LATE,
                title = t("payments.owes", "amount" to amount(owed.sumOf { it.amount_cents }, row.money)),
                detail = if (owed.size > 1) {
                    t("thread.leadAndMore", "what" to row.description, "count" to "${owed.size - 1}")
                } else {
                    row.description
                },
            )
        }
        return LeadLine(
            id = row.id,
            tone = LeadTone.LATE,
            title = owedTitle(row, now.toInstant()),
            detail = row.description,
            step = stepOf(row.id),
        )
    }

    @Composable
    private fun quote(kind: LeadKind, row: Quote): LeadLine {
        val said = "amount" to row.price(LocalAppLocale.current)
        if (kind == LeadKind.UNDELIVERED) row.failed_text?.let { return undelivered(row.id, t(it.quoteTitle, said), row.description, it) }
        if (kind.quiet) {
            // Where it stands says whether to chase them. The work is one press away.
            val stands = lineOf(row.id)?.state ?: row.description
            return LeadLine(row.id, quiet = true, tone = LeadTone.PLAIN, title = t("quotes.lineFor", said), detail = stands)
        }
        if (kind == LeadKind.TO_BILL) {
            return LeadLine(
                row.id,
                tone = LeadTone.GOOD,
                title = toBillTitle(row, row.to_bill_cents ?: row.amount_cents),
                detail = row.description,
                step = stepOf(row.id),
            )
        }
        val toBook = kind == LeadKind.TO_BOOK
        return LeadLine(
            id = row.id,
            tone = if (toBook) LeadTone.GOOD else LeadTone.PLAIN,
            title = when (kind) {
                LeadKind.TO_BOOK -> t("thread.leadSaidYes", said)
                LeadKind.DRAFT -> t("thread.leadNotSent", said)
                else -> t("thread.leadNoAnswer", said)
            },
            detail = row.description,
            step = stepOf(row.id),
        )
    }

    @Composable
    private fun task(lead: Lead, row: TaskRow): LeadLine? {
        val task = row.task
        val visit = row.time?.booked == true
        if (lead.kind.quiet) {
            return LeadLine(task.id, quiet = true, visit = row.visit, tone = LeadTone.PLAIN, title = task.title, detail = row.line)
        }
        if (lead.kind == LeadKind.PICKED) {
            val clash = row.offer?.clash == true
            // Not free then: another time or other people first, and the form has both.
            val label = t(if (clash) "contactsTasks.bookTime" else "contactsTasks.offerBook")
            return LeadLine(
                id = task.id,
                tone = if (clash) LeadTone.PLAIN else LeadTone.GOOD,
                title = row.line,
                warns = clash,
                detail = if (clash) t("contactsTasks.offerBusy") else task.title,
                step = row.offer?.let { offer ->
                    onBookPicked?.let { book ->
                        NextStep(label, listOf(LineAction(label) { if (clash) onBookTask(task.id) else book(offer.id) }), busy = bookingPicked)
                    }
                },
            )
        }
        val said = formatWhen(row.time ?: return null, now, LocalAppLocale.current)
        val label = t("contactsTasks.markDone")
        val done = NextStep(label, listOf(LineAction(label) { onDone(task) })).takeIf { canWrite && task.doneToggleAllowed() }
        if (lead.kind == LeadKind.OVERDUE) {
            return LeadLine(
                id = task.id,
                visit = visit,
                tone = LeadTone.LATE,
                title = t(if (visit) "thread.leadWasBooked" else "thread.leadWasDue", "when" to said),
                detail = task.title,
                step = done,
                finishes = true,
            )
        }
        val day = if (visit) said.replaceFirstChar { it.titlecase() } else t("contactsTasks.dueWhen", "when" to said)
        if (expects != null) {
            return LeadLine(
                id = task.id,
                visit = true,
                told = Told.OUTDATED,
                tone = LeadTone.LATE,
                title = expects,
                // The time it has now, which is what they don't know. Whoever goes there is in the line above.
                detail = row.day,
                step = tellThem ?: onMyWay ?: late,
            )
        }
        if (coming != null) {
            // Nobody is there yet, so there is nothing to mark done.
            return LeadLine(task.id, visit = visit, told = Told.HOLDS, tone = LeadTone.TODAY, title = coming, detail = task.title, step = late)
        }
        val goes = onMyWay?.takeIf { isMine(task) && lead.underWay != true }
        val ahead = visit && lead.underWay != true && !left
        return LeadLine(
            id = task.id,
            visit = visit,
            tone = LeadTone.TODAY,
            title = (listOf(day) + listOfNotNull(joinNames(crewOf(task), LocalAppLocale.current))).joinToString(", "),
            detail = task.title,
            step = goes ?: done.takeUnless { ahead },
            finishes = goes == null,
        )
    }
}

/**
 * #520: "On my way, about 20 minutes", sent while walking to the van. On the day
 * of the work it is the button on the line: one press, then how far off they are,
 * and that press sends it. Null once it went.
 */
@Composable
private fun onMyWayStep(
    controller: ThreadController,
    late: LineAction?,
    /** What was said no longer holds, so it can be said again. */
    isVoid: Boolean,
    onText: suspend (String) -> Boolean,
): NextStep? {
    var sent by remember(controller) { mutableStateOf(false) }
    var sending by remember(controller) { mutableStateOf<Int?>(null) }
    LaunchedEffect(sending) {
        val minutes = sending ?: return@LaunchedEffect
        sent = onText(
            OnMyWay.text(minutes, OnMyWay.bodyFor(controller.conversation?.contact?.locale, controller.company?.locale)),
        )
        sending = null
    }
    LaunchedEffect(isVoid) { if (isVoid) sent = false }
    if (sent) return null
    return NextStep(
        label = t(OnMyWay.Copy.ACTION),
        busy = sending != null,
        // It says that pressing one sends a text, so that is no surprise.
        heading = t(OnMyWay.Copy.PROMPT),
        actions = OnMyWay.PRESETS.map { minutes -> LineAction(OnMyWay.presetLabel(minutes)) { sending = minutes } },
        instead = late,
    )
}

/**
 * The visit knows what the customer still expects, and whether this person can say that they run late (D313).
 * Read again with every change of the task and every text of ours. Until then the line says what the texts do.
 */
@Composable
private fun rememberTrip(graph: AppGraph, controller: ThreadController, taskId: String?): TaskOnMyWay? {
    var trip by remember(controller, taskId) { mutableStateOf<TaskOnMyWay?>(null) }
    var answers by remember { mutableIntStateOf(0) }
    LaunchedEffect(graph, taskId) {
        graph.textQuestion.answered.collect { told ->
            // One that goes now is as good as told, before the task is read again.
            if (taskId in told) trip = trip?.copy(sending = true)
            answers++
        }
    }
    val ours = controller.messages.firstOrNull { it.direction == MessageDirection.OUTBOUND }
    LaunchedEffect(controller, taskId, controller.taskChangedTick, answers, ours?.id, ours?.status == MessageStatus.FAILED) {
        if (taskId == null) return@LaunchedEffect
        try {
            trip = TaskMutations(graph.api).detail(controller.companyId, taskId).on_my_way
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // The line has what the texts say.
        }
    }
    return trip
}

/** "Sam arrives about 9:20 AM". */
@Composable
internal fun onTheWayWords(thereAt: Instant, now: ZonedDateTime, name: String, isMe: Boolean): String {
    val time = "time" to onTheWayTime(thereAt, now)
    return if (isMe) t("thread.leadYouOnTheWay", time) else t("thread.leadOnTheWay", "name" to name, time)
}

/** "Still expects Sam about 9:20 AM". */
@Composable
internal fun stillExpects(thereAt: Instant, now: ZonedDateTime, name: String, isMe: Boolean): String {
    val time = "time" to onTheWayTime(thereAt, now)
    return if (isMe) t("contactsTasks.stillExpectsYou", time) else t("contactsTasks.stillExpects", "name" to name, time)
}

/** "9:20 AM", on one line. */
@Composable
internal fun onTheWayTime(thereAt: Instant, now: ZonedDateTime): String =
    taskClock(thereAt.atZone(now.zone), LocalAppLocale.current).replace(' ', '\u00A0')

/** "Booked Thu 9 AM, Sam", "Was due yesterday", or only who has it. */
@Composable
private fun taskLine(time: TaskWhen?, late: Boolean, crew: List<String>, now: ZonedDateTime, locale: String): String {
    val booked = if (late) "thread.leadWasBooked" else "contactsTasks.bookedWhen"
    val due = if (late) "thread.leadWasDue" else "contactsTasks.dueWhen"
    val day = time?.let {
        t(if (it.booked) booked else due, "when" to formatWhen(it, now, locale))
    }
    return listOfNotNull(day, joinNames(crew, locale)).joinToString(", ").replaceFirstChar { it.titlecase() }
}

/** "Sam", "Sam and you", "Sam, Alex, and Dana". */
internal fun joinNames(names: List<String>, locale: String): String? =
    names.takeIf { it.isNotEmpty() }?.let { ListFormatter.getInstance(Locale.forLanguageTag(locale)).format(it) }

/** The start of a note in one line, or what is on it. */
@Composable
internal fun snippetOf(note: Message): String =
    note.body.trim().replace(Regex("""\s+"""), " ").ifEmpty { t(mmsKindOf(note.attachments.firstOrNull()?.content_type).labelKey) }

private fun noteRank(note: Message): Int = when {
    note.done_at != null -> 2
    note.pinned_at != null -> 0
    else -> 1
}
