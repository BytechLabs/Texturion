import Foundation

extension TaskDetail {
    /// On a number this person can't see. The server leaves out what was said there.
    var isHidden: Bool { viewer_level == "none" }

    /// Made from a text or a call, which decides whose task it is.
    var isFromSource: Bool { message_id != nil || source != nil || source_call != nil }

    func due(_ clock: TaskClock) -> TaskDue? { TaskDue(dueOn: due_on, dueAt: due_at, clock: clock) }

    func booking(_ clock: TaskClock) -> TaskWhen? { visitWhen(scheduled_at, clock: clock) }

    /// The one to do next, once this one is finished.
    func nextOne(_ clock: TaskClock) -> OtherTask? {
        guard done, let next = next_task else { return nil }
        let due = TaskDue(dueOn: next.due_on, dueAt: next.due_at, clock: clock)
        return (visitWhen(next.scheduled_at, clock: clock) ?? due?.when).map { OtherTask(id: next.id, when: $0) }
    }

    /// The last time it was done, on the one that came after.
    func lastOne(_ clock: TaskClock) -> OtherTask? {
        guard !done, let last = last_task, let at = parseWireTimestamp(last.done_at) else { return nil }
        return OtherTask(id: last.id, when: TaskWhen(day: clock.day(of: at), at: nil, booked: false))
    }

    /// The visits still to come, soonest first. A task that is done has none, and one that is over stays as it was.
    func visitsAhead(_ clock: TaskClock, nameOf: (String) -> String?) -> [VisitAhead] {
        guard !done, !isHidden, let next = booking(clock), next.day >= clock.today else { return [] }
        let known = (visits ?? []).compactMap { visit -> VisitAhead? in
            guard let when = visitWhen(visit.starts_at, clock: clock) else { return nil }
            let crew = taskAssigneeFaces(ids: visit.assignee_ids, profiles: assignees, roster: nameOf)
            return VisitAhead(id: visit.id, when: when, crew: crew)
        }
        return known.isEmpty ? [VisitAhead(id: nil, when: next, crew: assigneeFaces(roster: nameOf))] : known
    }
}

extension TaskFeedItem {
    /// Somebody's words. The rest of the feed is history, which the activity list has already.
    var isWritten: Bool { kind == "comment" || kind == "note" }
}

extension TaskFieldValues {
    @MainActor
    init(_ task: TaskDetail, clock: TaskClock, locale: String?, meUserId: String, nameOf: (String) -> String?) {
        let booked = task.isHidden ? nil : task.booking(clock)
        let due = task.due(clock)
        let isOverdue = !task.done && due?.isPast(clock) == true
        let visits = task.visitsAhead(clock, nameOf: nameOf)
        // What was read on another day says nothing about this one.
        let today = visits.contains { $0.when.day == clock.today } ? task.on_my_way?.whileAsking(AskToText.shared.isAbout(task.id)) : nil
        let told = today.flatMap { ToldCustomer($0, clock: clock, locale: locale, meUserId: meUserId, nameOf: nameOf) }
        // They have just heard that somebody is coming.
        let hasNews = told.map { $0.state != .failed } == true
        self.init(
            booked: booked,
            visits: visits,
            isVisitOver: !task.done && booked.map { $0.day < clock.today } == true,
            due: task.done ? nil : due,
            isOverdue: isOverdue,
            isHeld: task.calendar_hold == true,
            isConfirmed: task.confirmed_at != nil,
            people: task.assigneeFaces(roster: nameOf),
            customer: taskCustomer(task, locale: locale),
            onMyWay: today?.choices ?? [],
            canRunLate: today?.late == true,
            canTell: today?.tell == true,
            told: told,
            reminder: due == nil || isOverdue || hasNews ? nil : taskReminder(task, locale: locale),
            address: addressLine(task.addressFields),
            addressSource: task.addressFields.street.isBlank
                ? nil : addressProvenanceLabel(task.addr_provenance, locale: locale),
            notes: task.description,
            priority: task.priorityValue,
            repeatRule: taskNeedsScope(task.repeatRule) ? task.repeatRule : nil,
            isRepeatSaved: true,
            labels: task.labelList,
            isDone: task.done,
            finished: task.done ? doneWhen(task.done_at, clock: clock) : nil,
            finishedBy: task.done_by_user_id.map { AssigneeFace(id: $0, name: nameOf($0)) },
            money: task.done ? taskMoney(task, locale: locale) : nil,
            nextOne: task.nextOne(clock),
            lastOne: task.lastOne(clock)
        )
    }
}

/// Where the price they agreed to for finished work stands, with the sign and words of the conversation.
struct TaskMoney {
    let symbol: String
    let title: String
    var tone = MoneyLine.Tone.plain
}

@MainActor
private func taskMoney(_ task: TaskDetail, locale: String?) -> TaskMoney? {
    if let work = task.to_bill?.work {
        let title = AppStrings.translate(locale, "quotes.toBill", ["amount": work.amountLabel(locale: locale)])
        return TaskMoney(symbol: "banknote", title: title)
    }
    if let payment = task.payment {
        let line = paymentLine(payment, changer: nil, locale: locale)
        return TaskMoney(symbol: line.symbol, title: line.title, tone: line.tone)
    }
    return task.settled.map { settled in
        let amount = MoneyTotal(currency: settled.currency, amount_cents: settled.amount_cents).label(locale: locale)
        return TaskMoney(symbol: "minus.circle", title: AppStrings.translate(locale, "quotes.settledAt", ["amount": amount]))
    }
}

extension TaskToBill {
    /// The same as a row of what customers owe.
    var work: WorkToBill {
        WorkToBill(
            quote_id: quote_id, conversation_id: conversation_id, amount_cents: amount_cents, currency: currency,
            description: description, can_ask: true
        )
    }
}

private func taskCustomer(_ task: TaskDetail, locale: String?) -> TaskCustomer? {
    taskCustomerName(task.contact, call: task.source_call, locale: locale)
        .map { TaskCustomer(contactId: task.contact?.id, name: $0) }
}

/// Only where a text can go out: there is a conversation, and the business sends reminders.
private func taskReminder(_ task: TaskDetail, locale: String?) -> TaskReminder? {
    let state = task.reminders?.state
    guard !task.isHidden, !task.done, task.calendar_hold != true, task.conversation_id != nil,
          state != "no_customer_thread", state != "none_configured"
    else { return nil }
    guard task.reminders_off != true else { return TaskReminder(isOn: false, news: nil) }

    var news: String?
    switch state {
    case "sent": news = AppStrings.translate(locale, "contactsTasks.remindSent")
    case "held": news = AppStrings.translate(locale, "contactsTasks.remindHeld")
    case "none_queued": news = AppStrings.translate(locale, "contactsTasks.remindNoneQueued")
    case "queued":
        if let next = task.reminders?.next_send_at {
            let when = TimestampFormat.label(next, style: .long, locale: locale)
            news = AppStrings.translate(locale, "contactsTasks.remindQueued", ["when": when])
        }
    default: break
    }
    return TaskReminder(isOn: true, news: news)
}
