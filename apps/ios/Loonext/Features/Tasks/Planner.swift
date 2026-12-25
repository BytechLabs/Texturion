import SwiftUI

/// Who is on what, a day at a time. Changes save at once and can be undone.
struct Planner: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    /// Opens with this task ready to book.
    let initialTask: String?
    let onTask: @MainActor (String) -> Void

    @State private var date: String
    @State private var week: PlannerWeek?
    @State private var failure: String?
    @State private var refreshKey = 0
    /// The weeks with a save on its way, so a refresh can't undo what's shown.
    @State private var saving: [String] = []
    @State private var form: BookingStart?
    @State private var moving: MovingDay?
    @State private var filling = false
    @State private var offFor: PlannerPerson?
    @State private var hoursFor: PlannerPerson?
    /// Opened once the time off sheet is closed, which would cover it.
    @State private var waitingHours: PlannerPerson?
    @State private var offeredInitialTask = false
    @State private var correction: BookingCorrectionNotice?
    /// Shown once the sheet about the customer's text is closed, which would cover it.
    @State private var waitingNotice: ThreadNotice?
    @State private var notice: ThreadNotice?
    @State private var noticeSeq: Int64 = 0
    @State private var noticeDismissTask: Task<Void, Never>?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        graph: AppGraph, companyId: String, me: Me, day: String? = nil, initialTask: String? = nil,
        onTask: @escaping @MainActor (String) -> Void
    ) {
        self.graph = graph
        self.companyId = companyId
        self.me = me
        self.initialTask = initialTask
        self.onTask = onTask
        _date = State(initialValue: day ?? Self.today(me))
    }

    private static func today(_ me: Me) -> String {
        let calendar = workspaceCalendar(timeZoneId: me.company?.timezone, base: Calendar(identifier: .gregorian))
        return taskDateKey(Date(), calendar: calendar)
    }

    private var today: String { week?.today ?? Self.today(me) }
    private var monday: String { PlannerClock.monday(of: date) }
    /// Two weeks are loaded at a time, so the next one shows while it refreshes.
    private var shown: PlannerWeek? { week.flatMap { $0.days.contains(date) ? $0 : nil } }
    private var role: String? { me.memberships.first { $0.company_id == companyId }?.role }
    private var canBook: Bool { MemberRole.has(role, Capability.conversationsNote) }
    private var canSetHours: Bool { MemberRole.has(role, Capability.settingsManage) }

    // In two parts, with a function for each sheet: in one, the compiler gives up on it.
    var body: some View {
        page
            .sheet(item: $form) { bookingSheet($0) }
            .sheet(item: $moving) { moveDaySheet($0) }
            .sheet(isPresented: $filling) { fillWeekSheet }
            .sheet(item: $correction, onDismiss: showWaitingNotice) { notice in
                BookingCorrectionSheet(
                    repository: MessagingRepository(api: graph.api), companyId: companyId, notice: notice
                )
            }
            .sheet(item: $offFor, onDismiss: showWaitingHours) { timeOffSheet($0) }
            .sheet(item: $hoursFor) { person in
                WorkingHoursSheet(person: person) { hours in await saveHours(hours, for: person) }
            }
    }

    private var page: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack {
                    ScreenTitle(text: text("contactsTasks.planner"))
                    Spacer()
                    Button(text("common.close")) { dismiss() }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .frame(minHeight: 44)
                }
                VStack(spacing: 8) {
                    weekBar
                    dayStrip
                }
                if let shown {
                    dayHeading(shown)
                    nobodySection(shown)
                    ForEach(shown.people) { person in personSection(person, in: shown) }
                    toBookSection(shown)
                } else if let failure {
                    LoadError(message: failure, variant: .card) { refreshKey += 1 }
                } else {
                    ListSkeleton(avatar: true, inset: 0)
                }
            }
            .padding(18)
            .padding(.bottom, MainAction.size + MainAction.bottom)
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .tint(BrandColor.olive)
        .mainAction(
            systemImage: "plus",
            label: text("contactsTasks.planBookTask"),
            isVisible: canBook && shown != nil
        ) {
            form = BookingStart(from: max(date, today))
        }
        .overlay(alignment: .bottom) { noticeToast }
        .task(id: "\(monday):\(refreshKey)") { await load() }
        .task(id: companyId) {
            for await event in await graph.realtime.events()
                where event.event == "task.changed" || event.event == "message.status" {
                refreshKey += 1
            }
        }
        .task(id: companyId) {
            for await _ in await graph.realtime.reconnected() {
                refreshKey += 1
            }
        }
        .resyncOnForeground { refreshKey += 1 }
    }

    @ViewBuilder
    private func bookingSheet(_ start: BookingStart) -> some View {
        if let week {
            BookingSheet(
                week: week,
                start: start,
                loadWeek: loadWeek,
                onBook: { choice, days in await book(choice, in: days, editing: start.booking) },
                onRemove: remove,
                onOpenTask: openTask
            )
        }
    }

    @ViewBuilder
    private func moveDaySheet(_ day: MovingDay) -> some View {
        if let week {
            MoveDaySheet(week: week, date: day.id, loadWeek: loadWeek, loadMove: loadMove) { change, message in
                moving = nil
                save(change, in: week.days[0], message: message)
            }
        }
    }

    @ViewBuilder
    private var fillWeekSheet: some View {
        if let week {
            FillWeekSheet(week: week, from: max(monday, today), load: loadFilledWeek) { change, message in
                filling = false
                save(change, in: week.days[0], message: message)
            }
        }
    }

    @ViewBuilder
    private func timeOffSheet(_ person: PlannerPerson) -> some View {
        if let week {
            TimeOffSheet(
                opened: week,
                person: person,
                loadWeek: loadWeek,
                onSave: { from, to in await saveTimeOff(from, to, for: person) },
                onRemove: { off in await removeTimeOff(off, for: person) },
                onHours: openingHours(of: person)
            )
        }
    }

    /// Nil for somebody who can't change people's hours.
    private func openingHours(of person: PlannerPerson) -> (@MainActor () -> Void)? {
        guard canSetHours else { return nil }
        return {
            waitingHours = person
            offFor = nil
        }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// "Thursday, December 24"
    private func dayName(_ day: String) -> String {
        TimestampFormat.weekdayAndDay(PlannerClock.day(day), locale: appLocale, timeZone: .gmt)
    }

    /// "Thu Dec 24"
    private func shortDay(_ day: String) -> String {
        TimestampFormat.weekdayDate(PlannerClock.day(day), includeYear: false, locale: appLocale, timeZone: .gmt)
    }

    // MARK: - Week and day

    private var weekBar: some View {
        HStack(spacing: 0) {
            weekButton("chevron.left", "contactsTasks.planPrevWeek", days: -plannerWeekDays)
            Text(TimestampFormat.dayRange(
                PlannerClock.day(monday),
                PlannerClock.day(PlannerClock.shift(monday, by: plannerWeekDays - 1)),
                locale: appLocale,
                timeZone: .gmt
            ))
            .font(.golos(15, weight: .semibold))
            .foregroundStyle(BrandColor.ink)
            weekButton("chevron.right", "contactsTasks.planNextWeek", days: plannerWeekDays)
            Spacer()
            if date != today {
                Button(text("contactsTasks.today")) { date = today }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .frame(minHeight: 44)
            }
        }
    }

    private func weekButton(_ icon: String, _ key: String, days: Int) -> some View {
        Button { date = PlannerClock.shift(date, by: days) } label: {
            Image(systemName: icon)
                .font(.scaled(IconSize.standard, weight: .semibold))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(text(key))
    }

    private var dayStrip: some View {
        HStack(spacing: 4) {
            ForEach(0 ..< plannerWeekDays, id: \.self) { offset in
                dayButton(PlannerClock.shift(monday, by: offset))
            }
        }
    }

    private func dayButton(_ day: String) -> some View {
        let chosen = day == date
        let booked = shown?.bookings.contains { $0.date == day } ?? false
        return Button { date = day } label: {
            VStack(spacing: 3) {
                Text(TimestampFormat.shortWeekday(PlannerClock.day(day), locale: appLocale, timeZone: .gmt))
                    .font(.golos(11))
                    .foregroundStyle(chosen ? BrandColor.paper : BrandColor.muted600)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(PlannerClock.dayNumber(day))
                    .font(.golos(16, weight: .semibold))
                    .foregroundStyle(chosen ? BrandColor.paper : BrandColor.ink)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Circle()
                    .fill(chosen ? BrandColor.paper : BrandColor.accentMark)
                    .frame(width: 5, height: 5)
                    .opacity(booked ? 1 : 0)
            }
            .frame(maxWidth: .infinity, minHeight: 60)
            .background(chosen ? BrandColor.ink : Color.clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(dayName(day))
        .accessibilityAddTraits(chosen ? [.isSelected] : [])
    }

    private func dayHeading(_ week: PlannerWeek) -> some View {
        HStack {
            Text(dayName(date).capitalizedFirst)
                .font(.golos(17, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            if canBook, !week.movable(on: date).isEmpty {
                Button(text("contactsTasks.planMoveDay")) { moving = MovingDay(id: date) }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
        }
        .frame(minHeight: 44)
    }

    // MARK: - People

    /// The visits of the day that nobody is going to yet.
    @ViewBuilder
    private func nobodySection(_ week: PlannerWeek) -> some View {
        let bookings = week.bookings(for: nil, on: date)
        if !bookings.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text(text("contactsTasks.planNobody"))
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .frame(minHeight: 44)
                    .accessibilityAddTraits(.isHeader)
                bookingCards(bookings, in: week)
            }
        }
    }

    private func personSection(_ person: PlannerPerson, in week: PlannerWeek) -> some View {
        let name = person.shownName(locale: appLocale)
        let bookings = week.bookings(for: person.id, on: date)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                InitialsAvatar(name: person.name, size: 32, memberId: person.id)
                    .accessibilityHidden(true)
                Text(name)
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                if canSetHours || person.id == me.user_id {
                    Button(text("contactsTasks.planTimeOff")) { offFor = person }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .frame(minHeight: 44)
                        .accessibilityLabel(text("contactsTasks.planTimeOffTitle", ["name": name]))
                }
                Spacer(minLength: 0)
                if canBook {
                    Button { form = BookingStart(assigneeId: person.id, date: date) } label: {
                        Image(systemName: "plus")
                            .font(.scaled(IconSize.standard, weight: .semibold))
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel(text("contactsTasks.planBookOn", ["name": name, "day": dayName(date)]))
                }
            }
            if bookings.isEmpty {
                note(person.days[date]?.off == true ? "contactsTasks.planOff" : "contactsTasks.planNothing")
            }
            bookingCards(bookings, in: week)
        }
    }

    private func bookingCards(_ bookings: [PlannerBooking], in week: PlannerWeek) -> some View {
        ForEach(bookings) { booking in
            if let task = week.task(booking.task_id) { bookingCard(booking, task) }
        }
    }

    private func bookingCard(_ booking: PlannerBooking, _ task: PlannerTask) -> some View {
        Button {
            if canBook {
                form = BookingStart(booking: booking)
            } else {
                openTask(task.id)
            }
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(TimestampFormat.clockRange(
                    wallClockDate(booking.start), wallClockDate(booking.end), locale: appLocale, timeZone: .gmt
                ))
                .font(.golos(13))
                .monospacedDigit()
                Text(task.title)
                    .font(.golos(15, weight: .medium))
                    .strikethrough(task.done)
                    .multilineTextAlignment(.leading)
                if let warning = booking.warning?.text(locale: appLocale) {
                    PlannerWarningRow(text: warning)
                }
            }
            .foregroundStyle(BrandColor.ink)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func note(_ key: String) -> some View {
        Text(text(key))
            .font(.golos(14))
            .foregroundStyle(BrandColor.muted600)
    }

    // MARK: - To book

    private func toBookSection(_ week: PlannerWeek) -> some View {
        let tasks = week.toBook
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                SectionLabel(text("contactsTasks.planToBook"))
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                if canBook, tasks.count > 1 {
                    Button(text("contactsTasks.planBookAll")) { filling = true }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .frame(minHeight: 44)
                }
            }
            if tasks.isEmpty {
                note("contactsTasks.planAllBooked")
            } else {
                PaperCard {
                    ForEach(tasks) { task in
                        if task.id != tasks.first?.id { RowDivider() }
                        toBookRow(task, overdue: task.due.map { $0 < week.today } ?? false)
                    }
                }
            }
            if week.more_tasks { note("contactsTasks.planMoreTasks") }
        }
    }

    private func toBookRow(_ task: PlannerTask, overdue: Bool) -> some View {
        Button {
            if canBook {
                form = BookingStart(taskId: task.id, from: max(date, today))
            } else {
                openTask(task.id)
            }
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(task.title)
                    .font(.golos(15, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                    .multilineTextAlignment(.leading)
                if let due = task.due {
                    Text(text("contactsTasks.planDue", ["day": shortDay(due)]))
                        .font(.golos(13))
                        .foregroundStyle(overdue ? BrandColor.overdueAmber : BrandColor.muted600)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(.horizontal, 15)
            .padding(.vertical, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: - Loading and saving

    private func loadWeek(_ day: String) async throws -> PlannerWeek {
        try await graph.api.get(
            "/v1/planner", query: PlannerWeek.query(day: day, task: initialTask), companyId: companyId
        )
    }

    private func loadMove(_ ask: DayMoveAsk) async throws -> DayMove {
        try await graph.api.get("/v1/planner/move", query: ask.query, companyId: companyId)
    }

    /// Without `people`, the server picks who the tasks nobody is on go to.
    private func loadFilledWeek(_ from: String, _ people: [String]?) async throws -> FilledWeek {
        try await graph.api.get(
            "/v1/planner/fill",
            query: ["from": from, "people": people?.joined(separator: ",")],
            companyId: companyId,
            useOfflineFallback: false
        )
    }

    private func load() async {
        let asked = monday
        failure = nil
        do {
            let fresh = try await loadWeek(asked)
            guard !Task.isCancelled, !saving.contains(asked) else { return }
            week = fresh
            offerInitialTask()
        } catch {
            guard !Task.isCancelled else { return }
            failure = error.userMessage
        }
    }

    private func offerInitialTask() {
        guard !offeredInitialTask else { return }
        offeredInitialTask = true
        if let initialTask, canBook { form = BookingStart(taskId: initialTask) }
    }

    /// `days` has every day looked at in the sheet.
    private func book(_ choice: BookingChoice, in days: PlannerWeek, editing: PlannerBooking?) async -> String? {
        var choice = choice
        if days.task(choice.taskId) == nil {
            do {
                choice.taskId = try await TaskMutations(api: graph.api).create(
                    companyId: companyId,
                    body: taskCreateBody(messageId: nil, title: choice.taskId, assignedUserId: nil, dueAt: nil)
                ).id
            } catch {
                return error.userMessage
            }
        }
        guard let week else { return nil }
        form = nil
        save(days.change(for: choice, editing: editing.map(days.visit) ?? []), in: week.days[0], message: bookedMessage(choice, in: week))
        return nil
    }

    private func bookedMessage(_ choice: BookingChoice, in week: PlannerWeek) -> String {
        let when = choice.dates.count == 1
            ? shortDay(choice.dates[0])
            : text("contactsTasks.planDayCount", ["count": String(choice.dates.count)])
        if choice.assigneeIds.isEmpty { return text("contactsTasks.planBookedNobody", ["when": when]) }
        let names = choice.assigneeIds.map { id in
            week.person(id)?.shownName(locale: appLocale) ?? text("contactsTasks.teammate")
        }
        return text("contactsTasks.planBooked", ["who": namesInWords(names, locale: appLocale), "when": when])
    }

    private func remove(_ bookings: [PlannerBooking], later: Bool) {
        guard let week else { return }
        form = nil
        save(
            BookingChange(remove: bookings.map(\.id), later: later ? true : nil),
            in: week.days[0],
            message: text("contactsTasks.planRemoved")
        )
    }

    /// `day` is the Monday the change was made in. No message for an undo.
    private func save(_ change: BookingChange, in day: String, message: String?) {
        let before = week
        week = before?.applying(change)
        saving.append(day)
        Task {
            do {
                let saved: SavedBookings = try await graph.api.put(
                    "/v1/planner/bookings",
                    body: BookingsRequest(day: day, task: initialTask, change: change),
                    companyId: companyId
                )
                finishSaving(day)
                show(saved.week)
                correction = saved.correction
                if let message {
                    let warning = saved.warning?.text(locale: appLocale).map { "\($0)." }
                    let everyTime = saved.repeated == true ? text("contactsTasks.planEveryTime") : nil
                    let news = [message, everyTime, warning, saved.text?.news(locale: appLocale)]
                    let undoable = Toast.undoable(
                        id: nextNotice(),
                        text: news.compactMap { $0 }.joined(separator: " "),
                        locale: appLocale
                    ) {
                        save(saved.undo, in: day, message: nil)
                    }
                    if correction == nil { present(undoable) } else { waitingNotice = undoable }
                }
            } catch {
                finishSaving(day)
                if let before, week?.days == before.days { week = before }
                refreshKey += 1
                present(ThreadNotice(id: nextNotice(), text: error.userMessage))
            }
        }
    }

    private func finishSaving(_ day: String) {
        if let index = saving.firstIndex(of: day) { saving.remove(at: index) }
    }

    private func sendTimeOff(
        _ from: String, _ to: String, for person: PlannerPerson, in day: String, undo: Bool
    ) async throws -> SavedTimeOff {
        let saved: SavedTimeOff = try await graph.api.post(
            "/v1/planner/time-off",
            body: TimeOffRequest(
                day: day, task: initialTask, assignee_id: person.id, from: from, to: to, undo: undo
            ),
            companyId: companyId
        )
        show(saved.week)
        return saved
    }

    private func deleteTimeOff(_ id: String, in day: String, undo: Bool) async throws {
        var query = PlannerWeek.query(day: day, task: initialTask)
        query["undo"] = undo ? "true" : "false"
        let removed: RemovedTimeOff = try await graph.api.deleteReturning(
            "/v1/planner/time-off/\(id)", query: query, companyId: companyId
        )
        show(removed.week)
    }

    private func presentUndoable(_ message: String, undo: @escaping @MainActor () async throws -> Void) {
        present(Toast.undoable(id: nextNotice(), text: message, locale: appLocale) {
            Task {
                do {
                    try await undo()
                } catch {
                    present(ThreadNotice(id: nextNotice(), text: error.userMessage))
                }
            }
        })
    }

    private func saveTimeOff(_ from: String, _ to: String, for person: PlannerPerson) async -> String? {
        guard let day = week?.days.first else { return nil }
        do {
            let saved = try await sendTimeOff(from, to, for: person, in: day, undo: false)
            offFor = nil
            var message = text("contactsTasks.planTimeOffSaved")
            if saved.visits == 1 { message += " " + text("contactsTasks.planStillBookedOne") }
            if saved.visits > 1 {
                message += " " + text("contactsTasks.planStillBookedMany", ["count": String(saved.visits)])
            }
            presentUndoable(message) { try await deleteTimeOff(saved.id, in: day, undo: true) }
            // The visits left behind say so, beside the button that moves them.
            if let first = saved.first_visit { date = first }
            return nil
        } catch {
            return error.userMessage
        }
    }

    private func removeTimeOff(_ off: TimeOff, for person: PlannerPerson) async -> String? {
        guard let day = week?.days.first else { return nil }
        do {
            try await deleteTimeOff(off.id, in: day, undo: false)
            offFor = nil
            presentUndoable(text("contactsTasks.planTimeOffRemoved")) {
                _ = try await sendTimeOff(off.from, off.to, for: person, in: day, undo: true)
            }
            return nil
        } catch {
            return error.userMessage
        }
    }

    private func showWaitingHours() {
        hoursFor = waitingHours
        waitingHours = nil
    }

    private func saveHours(_ hours: [DayForm]?, for person: PlannerPerson) async -> String? {
        guard let day = week?.days.first else { return nil }
        do {
            let saved: PlannerWeek = try await graph.api.put(
                "/v1/planner/hours",
                body: PlannerWeek.hoursBody(day: day, task: initialTask, assigneeId: person.id, hours: hours),
                companyId: companyId
            )
            show(saved)
            hoursFor = nil
            return nil
        } catch {
            return error.userMessage
        }
    }

    /// The answer to a save. Another week may be on screen by now, and that one is loaded again.
    private func show(_ saved: PlannerWeek) {
        if week?.days == saved.days {
            week = saved
        } else {
            refreshKey += 1
        }
    }

    private func openTask(_ taskId: String) {
        form = nil
        dismiss()
        onTask(taskId)
    }

    // MARK: - Notice

    private func nextNotice() -> Int64 {
        noticeSeq += 1
        return noticeSeq
    }

    private func showWaitingNotice() {
        guard let waitingNotice else { return }
        self.waitingNotice = nil
        present(waitingNotice)
    }

    private func present(_ shown: ThreadNotice) {
        notice = shown
        noticeDismissTask?.cancel()
        noticeDismissTask = Task {
            try? await Task.sleep(for: .seconds(shown.seconds))
            if !Task.isCancelled, notice?.id == shown.id { notice = nil }
        }
    }

    @ViewBuilder
    private var noticeToast: some View {
        if let notice {
            ToastView(notice: notice) { self.notice = nil }
                .padding(.bottom, MainAction.size + MainAction.bottom * 2)
        }
    }
}
