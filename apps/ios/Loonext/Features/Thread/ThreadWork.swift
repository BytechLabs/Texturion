import Foundation
import Observation

/// Two lines of a phone, so the arrow after a long note's words is never cut off.
private let noteWords = 76

/// What the line under a customer's name says, with the one button for it (D245).
struct LeadLine: Identifiable {
    let id: String
    /// It can wait, so it is said without a colour or a button.
    var isQuiet = false
    /// Somebody is expected at the customer's, rather than having something to finish.
    var isVisit = false
    /// The detail is a reason to look before pressing.
    var warns = false
    /// The title is what the customer was told about today.
    var told: ToldCustomer.State?
    let tone: LeadTone
    let title: String
    let detail: String
    var step: NextStep?
    /// The step is finishing the task, which the circle beside it in the list does too.
    var isFinishing = false
}

/// A task of this conversation, and when it is.
struct WorkTask: Identifiable {
    let task: TaskItem
    let when: TaskWhen?
    let isLate: Bool
    /// "Booked Thu 9 AM, Sam"
    let line: String
    /// The same without who has it, for under a line that names them.
    let day: String
    /// Somebody who would go isn't free at the time their customer picked.
    var clash = false

    var id: String { task.id }
}

/// "Sam", "Sam and you", "Sam, Alex, and Dana". Somebody who works alone knows that it's theirs.
func crewNames(_ task: TaskItem, names: [String: String], me: String, locale: String?) -> String? {
    if names.count <= 1, task.assigneeIds.allSatisfy({ $0 == me }) { return nil }
    func t(_ key: String) -> String { AppStrings.translate(locale, key) }
    let crew = task.assigneeIds.map { $0 == me ? t("thread.you") : names[$0] ?? t("thread.teammate") }
    return crew.isEmpty ? nil : listed(crew, locale: locale)
}

extension WorkTask {
    /// "Booked Thu 9 AM, Sam", "Was due yesterday", or only who has it. While its customer has
    /// times to pick from, where that stands.
    init(
        _ task: TaskItem, when: TaskWhen?, isLate: Bool, offer: VisitOffer?, crew: String?,
        clock: TaskClock, locale: String?
    ) {
        if let offer {
            let line = offer.line(clock: clock, locale: locale)
            self.init(task: task, when: when, isLate: isLate, line: line, day: line, clash: offer.clash)
            return
        }
        let booked = isLate ? "thread.leadWasBooked" : "contactsTasks.bookedWhen"
        let due = isLate ? "thread.leadWasDue" : "contactsTasks.dueWhen"
        let day = when.map {
            AppStrings.translate(
                locale, $0.booked ? booked : due,
                ["when": formatWhen($0, clock: clock, underHeading: false, locale: locale)]
            )
        }
        let line = [day, crew].compactMap { $0 }.joined(separator: ", ")
        self.init(
            task: task, when: when, isLate: isLate, line: line.capitalizedFirst, day: (day ?? "").capitalizedFirst
        )
    }
}

/// What the line under the name needs while the conversation is open.
@MainActor
@Observable
final class ThreadWorkState {
    /// It changes by itself: a visit gets under way while the screen is open.
    private(set) var now = Date()
    /// The note they went to, which is not news any more.
    var seenNote: String?
    /// "On my way" went out, so it isn't offered again.
    var saidOnMyWay = false
    /// The visit knows what the customer still expects, and whether this person can say that they run late (D313).
    private(set) var trip: (taskId: String, told: TaskOnMyWay)?

    func keepTime() async {
        while !Task.isCancelled {
            now = Date()
            try? await Task.sleep(for: .seconds(60))
        }
    }

    /// Until it is read, and when it can't be, the line says what the texts do.
    func readTrip(_ about: TripToRead, companyId: String, api: ApiClient) async {
        guard let taskId = about.taskId else { return }
        // What was kept for when there is no signal can be about another day.
        let task: TaskDetail? = try? await api.get("/v1/tasks/\(taskId)", companyId: companyId, useOfflineFallback: false)
        guard let task else { return }
        trip = task.on_my_way.map { (taskId, $0) }
        // What was said no longer holds, so it can be said again.
        if task.on_my_way?.expected != nil { saidOnMyWay = false }
    }

    /// Somebody was asked about a text. One that goes now is as good as told, before the task is read again.
    func textAnswered() {
        guard let taskId = trip?.taskId, AskToText.shared.told.contains(taskId) else { return }
        trip?.told.sending = true
    }
}

/// Read again with every change of the task and every text of ours.
struct TripToRead: Equatable {
    /// The visit of today that the line is about.
    let taskId: String?
    let changes: Int
    let text: String?
    let didFail: Bool
    let answers: Int

    @MainActor
    init(_ work: ThreadWork, _ controller: ThreadController) {
        let ours = controller.messages.first { $0.direction == MessageDirection.outbound }
        taskId = work.visitToday
        changes = controller.taskChangedTick
        text = ours?.id
        didFail = ours?.status == MessageStatus.failed
        answers = AskToText.shared.answers
    }
}

/// Everything about a customer that is not a text: the money, the tasks and the notes,
/// and which one of them needs somebody now. The line under the name and the list
/// behind it both read this, so they can't disagree.
///
/// Mirrors `apps/web/src/components/thread/use-work.ts`.
struct ThreadWork {
    /// Nil when no money and no task is open, and nobody left a note to see.
    let lead: LeadLine?
    /// Open ones first, soonest first, then the done ones.
    let tasks: [WorkTask]
    /// Said yes to with no day yet. The money already lists it, with the way to book it.
    let sold: Set<String>
    let tasksFailed: Bool
    /// Pinned ones first, finished ones last.
    let notes: [Message]
    /// To where it was written. From then on it is no news.
    let openNote: @MainActor (_ noteId: String) -> Void
    /// The task of the visit that the line is about, when it is today's.
    let visitToday: String?
}

/// Who is looking, and what they may do from here.
struct WorkViewer {
    let userId: String
    let memberNames: [String: String]
    let canWrite: Bool
    /// The customer can be texted from here, so "On my way" can go out.
    let canText: Bool
}

extension ThreadWork {
    @MainActor
    init(
        _ state: ThreadWorkState,
        controller: ThreadController,
        money: ThreadMoney,
        viewer: WorkViewer,
        locale: String?,
        zone: TimeZone,
        /// Opens the planner with this task's booking up.
        onBookTask: @escaping @MainActor (_ taskId: String) -> Void,
        onLate: (@MainActor () -> Void)? = nil,
        onShowNote: @escaping @MainActor (_ noteId: String) -> Void
    ) {
        let clock = TaskClock(now: state.now, in: zone)
        let offers = controller.offers.byTask
        let words = LeadWords(
            state: state, controller: controller, money: money, viewer: viewer, offers: offers, locale: locale,
            clock: clock, onBookTask: onBookTask, onLate: onLate
        )
        var all: [TaskItem] = []
        if case .ready(let rows)? = controller.conversationTasks { all = rows }
        let groups = groupTasks(all.filter { !$0.done }, clock: clock)
        let open = groups.flatMap { group in
            group.rows.map { words.task($0.task, when: $0.when, isLate: group.group == .overdue) }
        }
        let today = groups.first { $0.group == .today }?.rows ?? []

        // A note that became a task is that task here, so it isn't said twice.
        let taskNotes = Set(all.compactMap(\.message_id))
        let kept = controller.notes.filter { !taskNotes.contains($0.id) }
        var news = kept.first { $0.sent_by_user_id != viewer.userId }
        if news?.id == state.seenNote { news = nil }

        let facts = LeadFacts(
            now: isoTimestamp(clock.now),
            seen_until: controller.seenUntil,
            payments: money.payments.map(Self.fact),
            quotes: money.quotes.map { Self.fact($0, isOffered: $0.task.map { offers[$0.id] != nil } == true) },
            tasks: open.map { row in
                let due = today.first { $0.id == row.id }
                return LeadTask(
                    id: row.id,
                    today: due != nil,
                    today_at: due?.when?.at.map(isoTimestamp),
                    overdue: row.isLate
                )
            },
            note: news.map { note in
                LeadNote(
                    id: note.id,
                    created_at: note.created_at,
                    lines_since: linesSince(note.created_at, controller.messages)
                )
            },
            offers: open.compactMap { row in
                offers[row.id].map { LeadOffer(task_id: row.id, picked: $0.picked != nil) }
            }
        )
        let found = conversationLead(facts)
        let isToday = found?.kind == .today && open.first { $0.id == found?.id }?.when?.booked == true
        visitToday = isToday ? found?.id : nil
        if let found {
            if let news, found.id == news.id {
                lead = words.note(news)
            } else {
                lead = words.line(found, tasks: open)
            }
        } else {
            lead = nil
        }
        let finished = all.filter(\.done)
            .sorted { ($0.done_at ?? "") > ($1.done_at ?? "") }
            .map { task in
                let done = DatedTask(task, clock: clock).whenWords(clock: clock, locale: locale) ?? ""
                return WorkTask(task: task, when: nil, isLate: false, line: done, day: done)
            }
        tasks = open + finished
        let toBook = Set(money.lines.compactMap(\.toBook))
        sold = toBook.intersection(open.filter { $0.when == nil }.map(\.id))
        if case .failed? = controller.conversationTasks { tasksFailed = true } else { tasksFailed = false }
        notes = kept.enumerated()
            .sorted { (noteRank($0.element), $0.offset) < (noteRank($1.element), $1.offset) }
            .map(\.element)
        openNote = { noteId in
            state.seenNote = noteId
            onShowNote(noteId)
        }
    }

    private static func fact(_ row: PaymentRequest) -> LeadPayment {
        LeadPayment(
            id: row.id,
            state: row.resolvedState.rawValue,
            paid_at: row.paid_at,
            late: isLate(row),
            undelivered: row.failed_text != nil
        )
    }

    private static func fact(_ quote: Quote, isOffered: Bool) -> LeadQuote {
        LeadQuote(
            id: quote.id,
            status: quote.shownStatus(),
            to_book: quote.task?.booked == false && !isOffered,
            to_bill: quote.to_bill_cents != nil,
            can_send: quote.allowed_actions?.contains("send") == true,
            can_remind: quote.allowed_actions?.contains("remind") == true && quote.nextReminder() == nil,
            undelivered: quote.failed_text != nil
        )
    }
}

/// About how many lines of a phone's screen were written after something.
private func linesSince(_ at: String, _ messages: [Message]) -> Int {
    messages.filter { $0.created_at > at }
        .reduce(0) { $0 + linesOf($1.body, hasMedia: !$1.attachments.isEmpty) }
}

func isoTimestamp(_ date: Date) -> String { ISO8601DateFormatter().string(from: date) }

private func noteRank(_ note: Message) -> Int {
    if note.done_at != nil { return 2 }
    return note.pinned_at != nil ? 0 : 1
}

/// The start of a note in one line, or what is on it.
func noteSnippet(_ note: Message, locale: String?) -> String {
    let words = oneLine(note.body)
    guard words.isEmpty else { return words }
    let key: String
    switch MediaKind.of(note.attachments.first?.content_type) {
    case .image: key = "thread.photo"
    case .video: key = "thread.videoAttachment"
    default: key = "thread.fileAttachment"
    }
    return AppStrings.translate(locale, key)
}

/// What each kind of thing says on the line.
@MainActor
private struct LeadWords {
    let state: ThreadWorkState
    let controller: ThreadController
    let money: ThreadMoney
    let viewer: WorkViewer
    let offers: [String: VisitOffer]
    let locale: String?
    let clock: TaskClock
    let onBookTask: @MainActor (_ taskId: String) -> Void
    let onLate: (@MainActor () -> Void)?

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }

    private func name(_ userId: String?) -> String {
        userId.flatMap { viewer.memberNames[$0] } ?? t("thread.teammate")
    }

    private func crew(_ task: TaskItem) -> String? {
        crewNames(task, names: viewer.memberNames, me: viewer.userId, locale: locale)
    }

    /// An amount stays in one piece where the line has to wrap.
    private func whole(_ amount: String) -> String {
        amount.replacingOccurrences(of: " ", with: "\u{00A0}")
    }

    private func line(of id: String) -> MoneyLine? { money.lines.first { $0.id == id } }
    private func step(of id: String) -> NextStep? { line(of: id)?.main }

    /// The text itself says that it failed and offers to send it again, so while it can be seen nothing else does.
    private func canSee(_ messageId: String) -> Bool {
        guard let text = controller.messages.first(where: { $0.id == messageId }) else { return false }
        return linesSince(text.created_at, controller.messages) < linesInSight
    }

    private func undelivered(_ id: String, title: String, detail: String, _ failed: FailedText) -> LeadLine {
        var line = LeadLine(id: id, tone: .failed, title: title, detail: detail)
        if failed.send_again, !canSee(failed.message_id) { line.step = step(of: id) }
        return line
    }

    func task(_ task: TaskItem, when: TaskWhen?, isLate: Bool) -> WorkTask {
        WorkTask(
            task, when: when, isLate: isLate, offer: offers[task.id], crew: crew(task), clock: clock, locale: locale
        )
    }

    func note(_ note: Message) -> LeadLine {
        let words = "\(name(note.sent_by_user_id)): \(noteSnippet(note, locale: locale))"
        let start = words.prefix(noteWords - 1).trimmingCharacters(in: .whitespaces)
        return LeadLine(
            id: note.id, tone: .note, title: words.count > noteWords ? start + "…" : words, detail: ""
        )
    }

    func line(_ lead: Lead, tasks: [WorkTask]) -> LeadLine? {
        if let row = money.payments.first(where: { $0.id == lead.id }) { return payment(lead.kind, row) }
        if let row = money.quotes.first(where: { $0.id == lead.id }) { return quote(lead.kind, row) }
        return tasks.first { $0.id == lead.id }.flatMap { task(lead, $0) }
    }

    private func payment(_ kind: LeadKind, _ row: PaymentRequest) -> LeadLine {
        let said = ["amount": whole(row.amountLabel(locale: locale))]
        if kind == .undelivered, let failed = row.failed_text {
            return undelivered(row.id, title: t(failed.requestTitle, said), detail: row.description, failed)
        }
        if kind == .paid {
            return LeadLine(id: row.id, tone: .good, title: t("thread.leadPaid", said), detail: row.description)
        }
        if kind == .disputed {
            return LeadLine(id: row.id, tone: .late, title: t("thread.leadDisputed", said), detail: row.description)
        }
        // Everything they owe, so nobody takes the first amount for all of it.
        let owed = money.payments.filter { $0.resolvedState == .requested || $0.can("mark_paid") }
        if owed.count > 1 || kind.isQuiet {
            let currency = row.billingCurrency
            let sum = formatMoneyIn(
                owed.reduce(0) { $0 + $1.amount_cents }, currency, audience: currency, locale: locale
            )
            return LeadLine(
                // None of the amounts stands for all of them.
                id: owed.count > 1 ? "owed" : row.id,
                isQuiet: kind.isQuiet,
                tone: kind.isQuiet ? .plain : .late,
                title: t("payments.owes", ["amount": whole(sum)]),
                detail: owed.count > 1
                    ? t("thread.leadAndMore", ["what": row.description, "count": String(owed.count - 1)])
                    : row.description
            )
        }
        return LeadLine(
            id: row.id,
            tone: .late,
            title: owedTitle(row, now: clock.now, locale: locale),
            detail: row.description,
            step: step(of: row.id)
        )
    }

    private func quote(_ kind: LeadKind, _ row: Quote) -> LeadLine {
        let said = ["amount": whole(row.amountLabel(locale: locale))]
        if kind == .undelivered, let failed = row.failed_text {
            return undelivered(row.id, title: t(failed.quoteTitle, said), detail: row.description, failed)
        }
        if kind.isQuiet {
            // Where it stands says whether to chase them. The work is one press away.
            return LeadLine(
                id: row.id, isQuiet: true, tone: .plain,
                title: t("quotes.lineFor", said), detail: line(of: row.id)?.state ?? row.description
            )
        }
        if kind == .toBill, let cents = row.to_bill_cents {
            return LeadLine(
                id: row.id, tone: .good, title: toBillTitle(row, cents, locale: locale),
                detail: row.description, step: step(of: row.id)
            )
        }
        let title: String
        switch kind {
        case .toBook: title = "thread.leadSaidYes"
        case .draft: title = "thread.leadNotSent"
        default: title = "thread.leadNoAnswer"
        }
        return LeadLine(
            id: row.id,
            tone: kind == .toBook ? .good : .plain,
            title: t(title, said),
            detail: row.description,
            step: step(of: row.id)
        )
    }

    private func task(_ lead: Lead, _ row: WorkTask) -> LeadLine? {
        if lead.kind == .picked { return picked(row) }
        let isVisit = row.when?.booked == true
        if lead.kind.isQuiet {
            return LeadLine(
                id: row.id, isQuiet: true, isVisit: isVisit, tone: .plain,
                title: row.task.title, detail: row.line
            )
        }
        guard let when = row.when else { return nil }
        let said = formatWhen(when, clock: clock, underHeading: false, locale: locale)
        if lead.kind == .overdue {
            return LeadLine(
                id: row.id,
                isVisit: isVisit,
                tone: .late,
                title: t(isVisit ? "thread.leadWasBooked" : "thread.leadWasDue", ["when": said]),
                detail: row.task.title,
                step: done(row.task),
                isFinishing: true
            )
        }
        let day = isVisit
            ? said.prefix(1).uppercased() + said.dropFirst()
            : t("contactsTasks.dueWhen", ["when": said])
        let isMine = row.task.assigneeIds.isEmpty || row.task.assigneeIds.contains(viewer.userId)
        let read = state.trip.flatMap { $0.taskId == row.id ? $0.told : nil }
        let trip = read?.whileAsking(AskToText.shared.isAbout(row.id))
        let late = trip?.late == true ? onLate : nil
        if let trip, let said = told(trip), said.state == .outdated {
            return LeadLine(
                id: row.id, isVisit: true, told: .outdated, tone: .late, title: said.words,
                // The time it has now, which is what they don't know. Whoever goes there is in the line above.
                detail: row.day,
                step: tellThem(trip, row.id) ?? (trip.choices.isEmpty ? nil : onMyWay(late: late)) ?? runningLate(late)
            )
        }
        // Whoever told them so in a text, which everybody here can see.
        let isVoid = read?.expected != nil
        let coming = isVoid ? nil : OnMyWay.onTheWay(controller.messages, now: clock.now)
        if let words = onTheWay(coming) {
            // Nobody is there yet, so there is nothing to mark done.
            return LeadLine(
                id: row.id, isVisit: isVisit, told: .holds, tone: .today, title: words,
                detail: row.task.title, step: runningLate(late)
            )
        }
        let goes = isMine && coming == nil && lead.under_way != true ? onMyWay(late: late) : nil
        let isAhead = isVisit && lead.under_way != true && coming == nil
        return LeadLine(
            id: row.id,
            isVisit: isVisit,
            tone: .today,
            title: [day, crew(row.task)].compactMap { $0 }.joined(separator: ", "),
            detail: row.task.title,
            step: goes ?? (isAhead ? nil : done(row.task)),
            isFinishing: goes == nil
        )
    }

    /// They answered with a time that somebody has to book.
    private func picked(_ row: WorkTask) -> LeadLine? {
        guard let offer = offers[row.id] else { return nil }
        // Not free then: another time or other people first, and the form has both.
        let label = t(row.clash ? "contactsTasks.bookTime" : "contactsTasks.offerBook")
        let (controller, onBookTask, isClash) = (controller, onBookTask, row.clash)
        let book = LineAction(id: "book", label: label) {
            if isClash { onBookTask(row.id) } else { controller.bookPicked(offer) }
        }
        return LeadLine(
            id: row.id,
            warns: row.clash,
            tone: row.clash ? .plain : .good,
            title: row.line,
            detail: row.clash ? t("contactsTasks.offerBusy") : row.task.title,
            step: viewer.canWrite && viewer.canText
                ? NextStep(label: label, actions: [book], isBusy: controller.isBookingPicked) : nil
        )
    }

    /// Who is on the way there, and about when they said they'd arrive. Nil when nobody is.
    private func onTheWay(_ coming: OnTheWay?) -> String? {
        guard let coming, coming.isDriving else { return nil }
        let time = taskTime(coming.thereAt, clock: clock, locale: locale)
        if coming.by == viewer.userId { return t("thread.leadYouOnTheWay", ["time": time]) }
        return t("thread.leadOnTheWay", ["name": name(coming.by), "time": time])
    }

    private func told(_ trip: TaskOnMyWay) -> ToldCustomer? {
        ToldCustomer(trip, clock: clock, locale: locale, meUserId: viewer.userId) { viewer.memberNames[$0] }
    }

    /// Nil where no text can tell them.
    private func tellThem(_ trip: TaskOnMyWay, _ taskId: String) -> NextStep? {
        guard trip.tell == true else { return nil }
        let controller = controller
        return tellThemStep(locale: locale) {
            Task { await AskToText.shared.tellThem(taskId, api: controller.repo.api, companyId: controller.companyId) }
        }
    }

    private func lateAction(_ onLate: (@MainActor () -> Void)?) -> LineAction? {
        onLate.map { LineAction(id: "late", label: t("contactsTasks.planLate"), onSelect: $0) }
    }

    /// All that is left to say on the road.
    private func runningLate(_ onLate: (@MainActor () -> Void)?) -> NextStep? {
        lateAction(onLate).map { NextStep(label: $0.label, actions: [$0]) }
    }

    private func done(_ task: TaskItem) -> NextStep? {
        guard viewer.canWrite, task.doneToggleAllowed else { return nil }
        let label = t("contactsTasks.markDone")
        let controller = controller
        return NextStep(label: label, actions: [LineAction(id: "done", label: label) {
            controller.toggleTaskDone(task)
        }])
    }

    /// #520: "On my way, about 20 minutes", sent while walking to the van. On the day of
    /// the work it is the button on the line: one press, then how far off they are, and
    /// that press sends it. Nil once it went, or when they can't be texted.
    private func onMyWay(late: (@MainActor () -> Void)?) -> NextStep? {
        guard viewer.canText, !state.saidOnMyWay else { return nil }
        let (state, controller) = (state, controller)
        // The customer reads this one, so it is in their language.
        let body = OnMyWay.bodyFor(
            contact: controller.conversation?.contact.locale, company: controller.company?.locale
        )
        return NextStep(
            label: t(OnMyWay.Copy.action),
            actions: OnMyWay.presets.map { minutes in
                LineAction(id: String(minutes), label: OnMyWay.presetLabel(minutes)) {
                    state.saidOnMyWay = controller.sendText(
                        body: OnMyWay.text(minutes, template: body), photos: []
                    )
                }
            },
            // It says that pressing one sends a text, so that is no surprise.
            heading: t(OnMyWay.Copy.prompt),
            instead: lateAction(late)
        )
    }
}
