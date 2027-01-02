import SwiftUI

/// Who is on what, a day at a time. Changes save at once and can be undone.
struct Planner: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    let onTask: @MainActor (String) -> Void

    @State private var date: String
    /// The first answer says which day to open on, unless a notice did.
    @State private var hasOpened: Bool
    @State private var week: PlannerWeek?
    @State private var failure: String?
    /// It is the week the phone kept, or a newer one couldn't be read.
    @State private var isOld = false
    /// The tasks that open with no signal.
    @State private var keptTasks: Set<String> = []
    @State private var refreshKey = 0
    /// The weeks with a save on its way, so a refresh can't undo what's shown.
    @State private var saving: [String] = []
    @State private var form: BookingStart?
    @State private var newTaskKey = NewTaskKey()
    @State private var moving: MovingDay?
    @State private var late: LatePeople?
    @State private var filling = false
    @State private var offFor: PlannerPerson?
    @State private var hoursFor: PlannerPerson?
    /// Opened once the time off sheet is closed, which would cover it.
    @State private var waitingHours: PlannerPerson?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(graph: AppGraph, companyId: String, me: Me, startOn: String? = nil, onTask: @escaping @MainActor (String) -> Void) {
        self.graph = graph
        self.companyId = companyId
        self.me = me
        self.onTask = onTask
        _date = State(initialValue: startOn ?? Self.today(me))
        _hasOpened = State(initialValue: startOn != nil)
    }

    private static func today(_ me: Me) -> String {
        let calendar = workspaceCalendar(timeZoneId: me.company?.timezone, base: Calendar(identifier: .gregorian))
        return taskDateKey(Date(), calendar: calendar)
    }

    /// A week kept from an earlier day still says that day was today.
    private var today: String { max(week?.today ?? "", Self.today(me)) }
    private var monday: String { PlannerClock.monday(of: date) }
    /// Two weeks are loaded at a time, so the next one shows while it refreshes.
    private var shown: PlannerWeek? { week.flatMap { $0.days.contains(date) ? $0 : nil } }
    private var role: String? { me.memberships.first { $0.company_id == companyId }?.role }
    /// D352: nothing can be changed otherwise. A visit opens its task, with the address and the notes.
    private var isLive: Bool { !ConnectionWatch.shared.offline && !isOld }
    private var canBook: Bool { isLive && MemberRole.has(role, Capability.conversationsNote) }
    private var canSetHours: Bool { isLive && MemberRole.has(role, Capability.settingsManage) }

    // In two parts, with a function for each sheet: in one, the compiler gives up on it.
    var body: some View {
        page
            .sheet(item: $form) { bookingSheet($0) }
            .sheet(item: $moving) { moveDaySheet($0) }
            .sheet(item: $late) { runningLateSheet($0) }
            .sheet(isPresented: $filling) { fillWeekSheet }
            .sheet(item: $offFor, onDismiss: showWaitingHours) { timeOffSheet($0) }
            .sheet(item: $hoursFor) { person in
                WorkingHoursSheet(person: person) { hours in await saveHours(hours, for: person) }
            }
    }

    private var page: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        ScreenTitle(text: text("contactsTasks.planner"))
                        Spacer()
                        Button(text("common.close")) { dismiss() }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                            .frame(minHeight: 44)
                    }
                    ZoneLine(zone: workspaceCalendar(timeZoneId: me.company?.timezone).timeZone)
                }
                VStack(spacing: 8) {
                    if let shown, canBook {
                        ToBookLine(week: shown, onBookAll: bookAll, onPick: pick)
                    }
                    weekBar
                    dayStrip
                }
                if let shown {
                    dayHeading(shown)
                    dayCard(shown)
                } else if failure != nil, ConnectionWatch.shared.offline {
                    Text(text("contactsTasks.planNotKept"))
                        .font(.golos(15))
                        .foregroundStyle(BrandColor.muted700)
                        .padding(.top, 8)
                } else if let failure {
                    LoadError(message: failure, variant: .card) { refreshKey += 1 }
                } else {
                    ListSkeleton(avatar: true, inset: 0)
                }
            }
            .padding(18)
            .padding(.bottom, MainAction.size + MainAction.bottom)
        }
        // It covers the app, which says this otherwise.
        .safeAreaInset(edge: .top, spacing: 0) {
            if !isLive {
                ConnectionNotice(message: text(ConnectionWatch.shared.offline ? "shell.offline" : "shell.serverUnreachable"))
            }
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
        // It stays open after a change, and covers the shell, which would say it otherwise.
        .appNotices(bottom: MainAction.size + MainAction.bottom * 2)
        .task(id: "\(monday):\(refreshKey)") { await load() }
        .task(id: ["\(isLive)"] + (week?.bookings.map(\.task_id) ?? [])) { await findKeptTasks() }
        .onChange(of: ConnectionWatch.shared.offline) { _, offline in
            if !offline, failure != nil || isOld { refreshKey += 1 }
        }
        // A phone with a network that leads nowhere isn't told when it does again.
        .task(id: isOld && !ConnectionWatch.shared.offline) {
            while isOld, !ConnectionWatch.shared.offline {
                try? await Task.sleep(for: .seconds(20))
                if Task.isCancelled { return }
                refreshKey += 1
            }
        }
        .task(id: companyId) {
            for await event in await graph.realtime.events()
                where taskListEvents.contains(event.event) {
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
                onOpenTask: openTask,
                offers: VisitOffersApi(api: graph.api, companyId: companyId),
                onOffered: { AppRouter.shared.say($0) }
            )
        }
    }

    @ViewBuilder
    private func moveDaySheet(_ day: MovingDay) -> some View {
        if let week {
            MoveDaySheet(
                week: week, date: day.id, people: day.people, loadWeek: loadWeek, loadMove: loadMove
            ) { change, message in
                moving = nil
                save(change, in: week.days[0], message: message)
            }
        }
    }

    private func runningLateSheet(_ who: LatePeople) -> some View {
        RunningLateSheet(
            people: who.ids, meUserId: me.user_id, nameOf: { week?.person($0)?.name }, load: loadLate
        ) { change, message in
            late = nil
            if let day = week?.days.first { save(change, in: day, message: message) }
        }
    }

    @ViewBuilder
    private var fillWeekSheet: some View {
        if let week {
            FillWeekSheet(
                week: week, from: max(monday, today), load: loadFilledWeek, loadWeek: loadWeek
            ) { change, message in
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
                people: week.people.filter(canSetOff),
                startWith: person.id,
                loadWeek: loadWeek,
                onSave: { person, from, to in await saveTimeOff(from, to, for: person) },
                onRemove: { person, off in await removeTimeOff(off, for: person) },
                onHours: canSetHours ? openHours : nil
            )
        }
    }

    private func openHours(of person: PlannerPerson) {
        waitingHours = person
        offFor = nil
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// "Thursday, December 24"
    private func dayName(_ day: String) -> String {
        TimestampFormat.weekdayAndDay(PlannerClock.day(day), locale: appLocale, timeZone: .gmt)
    }

    // MARK: - Week and day

    private var weekBar: some View {
        BesideOrUnder {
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
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                weekButton("chevron.right", "contactsTasks.planNextWeek", days: plannerWeekDays)
            }
            // Always there, so the arrow beside it never moves from under a thumb.
            Button(text("contactsTasks.today")) { date = today }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .frame(minHeight: 44)
                .disabled(date == today)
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
        let needsLook = shown?.needsLook(on: day) ?? false
        let isOff = !chosen && isEverybodyOff(on: day)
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
                dayMark(day, chosen: chosen, needsLook: needsLook)
            }
            .frame(maxWidth: .infinity, minHeight: 60)
            .background {
                if isOff { AwayStripes() } else if chosen { BrandColor.ink }
            }
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay { if day == today, !chosen { TodayRing() } }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(needsLook ? "\(dayName(day)), \(text("contactsTasks.planNeedsLook"))" : dayName(day))
        .accessibilityAddTraits(chosen ? [.isSelected] : [])
    }

    /// A dot for a day with something booked, a sign when one of its visits needs a look.
    private func dayMark(_ day: String, chosen: Bool, needsLook: Bool) -> some View {
        let booked = shown?.bookings.contains { $0.date == day } ?? false
        return ZStack {
            if needsLook {
                Image(systemName: "exclamationmark.triangle")
                    .font(.scaled(IconSize.small, weight: .bold))
                    .foregroundStyle(chosen ? BrandColor.paper : BrandColor.overdueAmber)
            } else if booked {
                BookedDot(onDark: chosen)
            }
        }
        .frame(height: 12)
    }

    private func isEverybodyOff(on day: String) -> Bool {
        shown?.people.areAllOff(on: day) ?? false
    }

    private func dayHeading(_ week: PlannerWeek) -> some View {
        BesideOrUnder {
            Text(dayName(date).capitalizedFirst)
                .font(.golos(17, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .accessibilityAddTraits(.isHeader)
                .frame(maxWidth: .infinity, alignment: .leading)
            if canBook, !week.movable(on: date).isEmpty {
                Button(text("contactsTasks.planMoveDay")) { moving = MovingDay(id: date) }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
        }
        .frame(minHeight: 44)
    }

    // MARK: - People

    private func dayCard(_ week: PlannerWeek) -> some View {
        PlannerDayCard(
            week: week,
            date: date,
            onBook: canBook ? bookRow : nil,
            onMove: canBook ? moveVisits : nil,
            onLate: canBook ? runLate : nil,
            canSetOff: canSetOff,
            onTimeOff: openTimeOff,
            canOpen: { isLive || keptTasks.contains($0.task_id) },
            onOpen: open
        )
    }

    private func bookRow(_ people: [PlannerPerson]) {
        form = BookingStart(assigneeIds: people.map(\.id), date: date)
    }

    private func moveVisits(of people: [PlannerPerson]) {
        moving = MovingDay(id: date, people: people.map(\.id))
    }

    private func runLate(_ people: [PlannerPerson]) { late = LatePeople(ids: people.map(\.id)) }

    private func open(_ booking: PlannerBooking) {
        if canBook { form = BookingStart(booking: booking) } else { openTask(booking.task_id) }
    }

    private func pick(_ task: PlannerTask) {
        if task.offer != nil { return openTask(task.id) }
        form = BookingStart(taskId: task.id, from: max(date, today))
    }

    private func bookAll() { filling = true }

    private func canSetOff(_ person: PlannerPerson) -> Bool { isLive && (canSetHours || person.id == me.user_id) }

    private func openTimeOff(_ person: PlannerPerson) { offFor = person }

    // MARK: - Loading and saving

    private func loadWeek(_ day: String) async throws -> PlannerWeek {
        try await graph.api.get(
            "/v1/planner", query: PlannerWeek.query(day: day), companyId: companyId, useOfflineFallback: false
        )
    }

    private func loadMove(_ ask: DayMoveAsk) async throws -> DayMove {
        try await graph.api.get("/v1/planner/move", query: ask.query, companyId: companyId)
    }

    private func loadLate(_ person: String, _ minutes: Int) async throws -> DayMove {
        try await graph.api.get(
            "/v1/planner/late", query: RunningLateSheet.query(person: person, minutes: minutes), companyId: companyId,
            useOfflineFallback: false
        )
    }

    /// Without `people`, the server picks who the tasks nobody is on go to.
    private func loadFilledWeek(_ from: String, _ people: [String]?) async throws -> FilledWeek {
        try await graph.api.get(
            "/v1/planner/fill",
            query: ["from": from, "people": people?.joined(separator: ","), "carry": "true"],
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
            isOld = false
            openOnFirstDay(fresh)
        } catch {
            guard !Task.isCancelled else { return }
            if shown == nil, (error as? ApiError)?.code == ApiErrorCode.network {
                let kept: PlannerWeek? = await graph.api.cachedGet(
                    "/v1/planner", query: PlannerWeek.query(day: asked), companyId: companyId
                )
                if let kept, !Task.isCancelled { week = kept }
            }
            if shown == nil { failure = error.userMessage } else { isOld = true }
        }
    }

    private func findKeptTasks() async {
        var kept: Set<String> = []
        for id in Set(week?.bookings.map(\.task_id) ?? []) where await graph.api.isKept("/v1/tasks/\(id)", companyId: companyId) {
            kept.insert(id)
        }
        keptTasks = kept
    }

    private func openOnFirstDay(_ fresh: PlannerWeek) {
        guard !hasOpened else { return }
        hasOpened = true
        date = fresh.openingDay(from: date)
    }

    /// `days` has every day looked at in the sheet.
    private func book(_ choice: BookingChoice, in days: PlannerWeek, editing: PlannerBooking?) async -> String? {
        var choice = choice
        if days.task(choice.taskId) == nil {
            do {
                choice.taskId = try await TaskMutations(api: graph.api).create(
                    companyId: companyId,
                    body: taskCreateBody(messageId: nil, title: choice.taskId, assignedUserId: nil, dueAt: nil),
                    key: newTaskKey
                ).id
            } catch {
                return error.userMessage
            }
        }
        guard let week else { return nil }
        form = nil
        if let first = choice.dates.min() { date = first }
        save(
            days.change(for: choice, editing: editing.map(days.visit) ?? []), in: week.days[0],
            message: week.bookedMessage(choice, was: editing, locale: appLocale)
        )
        return nil
    }

    private func remove(_ bookings: [PlannerBooking], later: Bool) -> String? {
        guard let week else { return nil }
        form = nil
        save(
            .removing(bookings, later: later),
            in: week.days[0],
            message: text("contactsTasks.planRemoved")
        )
        return nil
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
                    body: BookingsRequest(day: day, change: change),
                    companyId: companyId
                )
                finishSaving(day)
                show(saved.week)
                let undoable = message.map { message in
                    Toast.undoable(
                        id: AppRouter.newNoticeId(), text: saved.news(message, locale: appLocale), locale: appLocale
                    ) {
                        save(saved.undo, in: day, message: nil)
                    }
                }
                AskToText.shared.changed(
                    tasks: saved.tasks(of: change), offers: saved.offers, done: undoable, api: graph.api,
                    companyId: companyId
                )
            } catch {
                finishSaving(day)
                if let before, week?.days == before.days { week = before }
                refreshKey += 1
                AppRouter.shared.say(error.userMessage)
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
                day: day, assignee_id: person.id, from: from, to: to, undo: undo
            ),
            companyId: companyId
        )
        show(saved.week)
        return saved
    }

    private func deleteTimeOff(_ id: String, in day: String, undo: Bool) async throws {
        var query = PlannerWeek.query(day: day)
        query["undo"] = undo ? "true" : "false"
        let removed: RemovedTimeOff = try await graph.api.deleteReturning(
            "/v1/planner/time-off/\(id)", query: query, companyId: companyId
        )
        show(removed.week)
    }

    private func presentUndoable(_ message: String, undo: @escaping @MainActor () async throws -> Void) {
        AppRouter.shared.notice = Toast.undoable(id: AppRouter.newNoticeId(), text: message, locale: appLocale) {
            Task {
                do {
                    try await undo()
                } catch {
                    AppRouter.shared.say(error.userMessage)
                }
            }
        }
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
                body: PlannerWeek.hoursBody(day: day, assigneeId: person.id, hours: hours),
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
}
