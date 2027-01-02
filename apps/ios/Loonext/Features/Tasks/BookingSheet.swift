import SwiftUI

/// Puts a task on people's days, or changes a booking that's already there.
struct BookingSheet: View {
    /// The two weeks it was opened from.
    private let opened: PlannerWeek
    let start: BookingStart
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    /// Gets every day that was looked at too. Returns what went wrong, if anything.
    let onBook: @MainActor (BookingChoice, PlannerWeek) async -> String?
    /// With true, the visits after it go too. Returns what went wrong, if anything.
    let onRemove: @MainActor ([PlannerBooking], Bool) async -> String?
    /// Nil on the task's own page, which is right behind this.
    let onOpenTask: (@MainActor (String) -> Void)?
    /// Nil where nothing is saved yet, so nobody is asked.
    private let offers: VisitOffersApi?
    /// The customer was asked to pick a time instead. Gets what to say about it.
    let onOffered: @MainActor (String) -> Void
    /// The visits that are about to be saved with this one. Only the list they are in saves them.
    private let besides: [FilledVisit]?
    /// Pressing another day takes one more, and doesn't move the visit.
    private let addsDays: Bool?

    /// A task's id, or the title typed for a new one.
    @State private var taskId: String?
    @State private var people: [String]
    @State private var dates: [String]
    /// A visit already booked is moved: another day or person takes the place of the one chosen.
    @State private var adding: Bool
    private let hadCrew: Bool
    @State private var opensWith: FilledIn
    @State private var more: [PlannerWeek] = []
    /// Nil until someone sets a time, so the usual times follow the day and the person.
    @State private var typedTimes: BookingTimes?
    @State private var changesLater = false
    @State private var repeats: TaskRepeatChoice?
    @State private var choosesRepeat = false
    /// Made when "Let them pick" is pressed. What was chosen here is still here after "Back".
    @State private var offer: OfferTimesModel?
    @State private var isOffering = false
    @State private var search = ""
    @State private var saving = false
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone
    @Environment(\.dismiss) private var dismiss

    init(
        week: PlannerWeek,
        start: BookingStart,
        loadWeek: @escaping @MainActor (String) async throws -> PlannerWeek,
        onBook: @escaping @MainActor (BookingChoice, PlannerWeek) async -> String?,
        onRemove: @escaping @MainActor ([PlannerBooking], Bool) async -> String?,
        onOpenTask: (@MainActor (String) -> Void)?,
        offers: VisitOffersApi?,
        onOffered: @escaping @MainActor (String) -> Void = { _ in },
        besides: [FilledVisit]? = nil
    ) {
        opened = week
        self.start = start
        self.loadWeek = loadWeek
        self.onBook = onBook
        self.onRemove = onRemove
        self.onOpenTask = onOpenTask
        self.offers = offers
        self.onOffered = onOffered
        self.besides = besides
        let planned = start.planned
        // One that is only planned moves to another day too, unless the job has several.
        let isLong = (planned?.dates.count ?? 0) > 1
        addsDays = besides == nil ? nil : isLong
        let likely = week.likelyPeople(start)
        let date = start.booking?.date ?? start.date
            ?? start.after.map { week.workingDay(likely.first, after: $0.date) }
            ?? week.nextWorkingDay(likely.first, from: start.from)
        _taskId = State(initialValue: start.booking?.task_id ?? start.taskId)
        _people = State(initialValue: likely)
        hadCrew = start.booking.map { week.visit(of: $0).count > 1 } ?? false
        _adding = State(initialValue: start.booking == nil || besides != nil)
        let dates = planned?.dates ?? [date]
        _dates = State(initialValue: dates)
        let booked = besides == nil ? start.booking ?? start.after : nil
        let typed = booked.map { BookingTimes(start: $0.start, end: $0.end) } ?? (isLong ? planned?.times : nil)
        _typedTimes = State(initialValue: typed)
        _opensWith = State(initialValue: FilledIn(people: likely, dates: dates, times: typed))
    }

    private struct FilledIn: Equatable {
        var people: [String]
        var dates: [String]
        var times: BookingTimes?
        var later = false
        var repeats: TaskRepeatChoice?
    }

    /// With something to save, nothing here leads away from it.
    private var changed: Bool {
        let now = FilledIn(people: people, dates: dates, times: typedTimes, later: changesLater, repeats: repeats)
        return now != opensWith
    }

    /// Every day loaded so far.
    private var looked: PlannerWeek { opened.withDays(of: more) }
    private var week: PlannerWeek { besides.map(looked.with) ?? looked }
    private var visit: [PlannerBooking] { start.booking.map(week.visit) ?? [] }
    private var choosesTask: Bool { start.taskId == nil && start.booking == nil }
    private var task: PlannerTask? { taskId.flatMap { week.task($0) } }
    private var times: BookingTimes {
        typedTimes ?? plannedTimes ?? week.usualTimes(task: task, assigneeId: people.first, dates: dates)
    }
    private var plannedTimes: BookingTimes? {
        let booking = start.booking ?? task?.agreed
        return start.planned.map { week.timesInPlan($0, who: start.assigneeIds, people: people, dates: dates, booking: booking) }
    }
    private var alreadyRepeats: Bool { task?.repeats == true }
    private var opensTask: Bool { onOpenTask != nil }
    private var ready: Bool {
        let loaded = week.days
        return taskId != nil && !dates.isEmpty && dates.allSatisfy(loaded.contains) && times.start != times.end
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if choosesTask { taskSection } else { titleRow }
                    if taskId != nil {
                        if week.people.count > 1 { whoSection }
                        daysSection
                        timesSection
                        if choosesRepeat, !alreadyRepeats { repeatSection }
                        if alreadyRepeats, opensTask, let task { repeatLink(task) }
                        if offersRepeat || canOffer { otherWays }
                        if start.booking != nil, besides == nil, alreadyRepeats { laterToggle }
                        InlineError(failure)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .disabled(saving)
            .navigationTitle(choosesTask ? text("contactsTasks.planBookTask") : "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }.disabled(saving)
                }
                SheetMainAction {
                    Button(text(saveKey), action: book).disabled(!ready || saving)
                }
            }
            .navigationDestination(isPresented: $isOffering) {
                if let offer {
                    OfferTimesView(model: offer) { news in
                        onOffered(news)
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(saving || offer?.isSending == true)
    }

    private var saveKey: String {
        if besides != nil { return "contactsTasks.planUseTime" }
        if saving { return "common.saving" }
        return start.booking == nil ? "contactsTasks.planBook" : "common.save"
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func section<Content: View>(_ key: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(text(key))
            content()
        }
    }

    // MARK: - The task's name, and what else can be done with the visit

    /// In full here, where the bar above has no room for it. Pressing it opens the task.
    private var titleRow: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if let task { titleButton(task) }
            Spacer(minLength: 0)
            if let booking = start.booking, besides == nil, let task { visitMenu(booking, task) }
        }
    }

    @ViewBuilder
    private func titleButton(_ task: PlannerTask) -> some View {
        if changed || !opensTask {
            titleLabel(task).accessibilityAddTraits(.isHeader)
        } else {
            Button { onOpenTask?(task.id) } label: { titleLabel(task) }
                .buttonStyle(.plain)
                .accessibilityAddTraits(.isHeader)
                .accessibilityHint(text("contactsTasks.planOpenTask"))
        }
    }

    private func titleLabel(_ task: PlannerTask) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(task.title)
                    .font(.golos(20, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .multilineTextAlignment(.leading)
                if !changed, opensTask {
                    Image(systemName: "chevron.right")
                        .font(.scaled(IconSize.small, weight: .semibold))
                        .foregroundStyle(BrandColor.muted600)
                        .accessibilityHidden(true)
                }
            }
            if let place = task.placeLine {
                Text(place)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.muted600)
                    .multilineTextAlignment(.leading)
            }
        }
        .frame(minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// What can be added to the visit. The task's own page adds a day itself.
    private var addKey: String? {
        if week.people.count > 1 {
            return opensTask ? "contactsTasks.planAddDayOrPerson" : "contactsTasks.planAddPerson"
        }
        return opensTask ? "contactsTasks.planAddDay" : nil
    }

    private func visitMenu(_ booking: PlannerBooking, _ task: PlannerTask) -> some View {
        let left = week.visitsLeft(with: visit)
        return Menu {
            if !adding, let addKey { Button(text(addKey)) { adding = true } }
            Button(text("contactsTasks.planRemove")) { remove(visit) }
            if alreadyRepeats {
                Button(text("contactsTasks.planRemoveLater")) { remove(visit, later: true) }
            } else if left.count > 1 {
                Button(text("contactsTasks.planRemoveAll", ["count": String(left.count)])) { remove(left.flatMap { $0 }) }
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.scaled(IconSize.standard, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(text("recordMenu.moreActions"))
    }

    // MARK: - Task

    private var taskSection: some View {
        section("contactsTasks.taskHeading") {
            if let taskId {
                PaperCard {
                    taskRow(task?.title ?? taskId, icon: "chevron.down") {
                        self.taskId = nil
                        search = ""
                    }
                }
            } else {
                SearchField(query: $search, placeholder: text("contactsTasks.planTaskSearch"), maxLength: taskTitleMax)
                taskChoices
            }
        }
    }

    private var taskChoices: some View {
        let typed = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let unfinished = week.tasks.filter { !$0.done }
        // What has a day already comes up when it is searched for.
        let waiting = week.toBook + week.offered
        let choices = typed.isEmpty
            ? (waiting.isEmpty ? unfinished : waiting)
            : (waiting + unfinished.filter { $0.booked && !$0.goesOn }).filter { $0.title.localizedStandardContains(typed) }
        let isNew = !typed.isEmpty && !unfinished.contains { $0.title.lowercased() == typed.lowercased() }
        return PaperCard {
            ForEach(choices) { choice in
                if choice.id != choices.first?.id { RowDivider() }
                let booked = bookedWhen(choice)
                taskRow(choice.title, detail: booked, waiting: booked == nil ? choice : nil) { choose(choice.id) }
            }
            if isNew {
                if !choices.isEmpty { RowDivider() }
                taskRow(text("common.pickerUseTyped", ["value": typed]), icon: "plus") { choose(typed) }
            }
        }
    }

    /// The day a task is already booked for.
    private func bookedWhen(_ task: PlannerTask) -> String? {
        guard task.booked,
              let next = week.bookings.first(where: { $0.task_id == task.id && $0.date >= week.today })
        else { return nil }
        let day = TimestampFormat.weekdayDate(
            PlannerClock.day(next.date), includeYear: false, locale: appLocale, timeZone: .gmt
        )
        return text("contactsTasks.bookedWhen", ["when": day])
    }

    private func taskRow(
        _ title: String, detail: String? = nil, waiting: PlannerTask? = nil, icon: String? = nil,
        action: @escaping @MainActor () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.golos(15))
                        .foregroundStyle(BrandColor.ink)
                    if let detail {
                        Text(detail)
                            .font(.golos(13))
                            .foregroundStyle(BrandColor.muted600)
                    }
                    if let waiting { TaskDueLine(task: waiting, today: week.today) }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if let icon {
                    Image(systemName: icon)
                        .font(.scaled(IconSize.standard, weight: .medium))
                        .foregroundStyle(BrandColor.muted600)
                        .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 15)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func choose(_ id: String) {
        taskId = id
        if start.assigneeIds.isEmpty { people = week.likelyPeople(BookingStart(taskId: id)) }
    }

    // MARK: - Who

    private var whoSection: some View {
        section("contactsTasks.planWho") {
            WrappingRows(spacing: 8) {
                ForEach(week.people) { person in
                    let isStuck = isStuck(person)
                    TaskChoiceChip(
                        title: person.shownName(locale: appLocale),
                        selected: people.contains(person.id),
                        note: isStuck ? text("contactsTasks.planNeedsLook") : isOff(person) ? text("contactsTasks.planOff") : nil,
                        noteSymbol: isStuck ? "exclamationmark.triangle" : "calendar.badge.minus"
                    ) { people = adding || hadCrew ? toggled(people, person.id) : [person.id] }
                }
                TaskChoiceChip(title: text("contactsTasks.planNobody"), selected: people.isEmpty) { people = [] }
            }
        }
    }

    /// On every day chosen.
    private func isOff(_ person: PlannerPerson) -> Bool {
        !dates.isEmpty && dates.allSatisfy { person.days[$0]?.off == true }
    }

    /// The warning says what is wrong, and with several going this says for whom.
    private func isStuck(_ person: PlannerPerson) -> Bool {
        people.count > 1 && people.contains(person.id) && !isOff(person) && week.ownClash(of: choice, person) != nil
    }

    private func toggled(_ list: [String], _ value: String) -> [String] {
        list.contains(value) ? list.filter { $0 != value } : list + [value]
    }

    // MARK: - Days

    private var daysSection: some View {
        BookingDays(
            opened: besides.map(opened.with) ?? opened,
            more: $more,
            loadWeek: loadWeek,
            people: people,
            dates: dates,
            taskId: taskId,
            isOpen: { $0 >= week.today || dates.contains($0) || $0 == start.date }
        ) { date in dates = addsDays ?? adding ? toggled(dates, date) : [date] }
    }

    // MARK: - Times

    private var timesSection: some View {
        let times = self.times
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 28) {
                timeField("contactsTasks.planFrom", times.start) { next in
                    // The length stays the same when the start moves.
                    let length = PlannerClock.minutes(from: times.start, to: times.end)
                    typedTimes = BookingTimes(start: next, end: PlannerClock.time(next, plus: length))
                }
                timeField("contactsTasks.planTo", times.end) { next in
                    typedTimes = BookingTimes(start: times.start, end: next)
                }
            }
            ZoneLine(zone: workspaceZone)
            if let clash = clash?.text(locale: appLocale, clock: TaskClock(in: workspaceZone)) {
                let warning = PlannerWarningRow(text: clash)
                    .foregroundStyle(BrandColor.ink)
                if let swap = week.standIn(for: choice) {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) {
                            warning
                            Spacer(minLength: 0)
                            swapButton(swap).fixedSize()
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            warning
                            swapButton(swap)
                        }
                    }
                } else {
                    warning
                }
            }
        }
    }

    private func swapButton(_ swap: StandIn) -> some View {
        let name = swap.goes.shownName(locale: appLocale)
        // With several going, it says who stays home.
        let title = people.count > 1
            ? text("contactsTasks.planReplaceOneWith", ["who": swap.instead.shownName(locale: appLocale), "name": name])
            : text("contactsTasks.planReplaceWith", ["name": name])
        return Button(title) {
            // They go at the same time.
            typedTimes = times
            people = people.map { $0 == swap.instead.id ? swap.goes.id : $0 }
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
        .frame(minHeight: 44)
    }

    private var choice: BookingChoice {
        BookingChoice(taskId: taskId ?? "", assigneeIds: people, dates: dates, times: times)
    }

    private var clash: PlannerWarning? {
        // The drive there is only known to the server, so what it said counts until something changes.
        if let planned = start.planned, let warning = planned.warning,
           planned.dates == dates, planned.times == times, people == start.assigneeIds { return warning }
        return week.clash(of: choice, editing: visit)
    }

    private func timeField(
        _ key: String, _ value: String, onChange: @escaping @MainActor (String) -> Void
    ) -> some View {
        WallClockField(label: text(key), value: value, onChange: onChange)
    }

    // MARK: - Letting the customer pick

    private var canOffer: Bool { offers != nil && task?.canBeOffered(editing: start.booking, repeats: repeats) == true }

    /// The task's own page has the repeat of one that is booked already.
    private var offersRepeat: Bool {
        besides == nil && !alreadyRepeats && !choosesRepeat && start.after == nil && (start.booking == nil || opensTask)
    }

    /// Besides booking it here for one visit.
    private var otherWays: some View {
        WrappingRows(spacing: 8) {
            if canOffer {
                Button(action: letThemPick) {
                    TaskAddLabel(title: text("contactsTasks.offerInstead"), icon: "bubble.left")
                }
            }
            if offersRepeat {
                Button { choosesRepeat = true } label: {
                    TaskAddLabel(title: text("contactsTasks.repeat"), icon: "repeat")
                }
            }
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
    }

    private func letThemPick() {
        guard let task, let offers else { return }
        offer = OfferTimesModel(week: week, task: task, people: people, dates: dates, times: times, api: offers)
        isOffering = true
    }

    // MARK: - Repeating

    /// How a task that already repeats does it is changed on its own page.
    private func repeatLink(_ task: PlannerTask) -> some View {
        Button { onOpenTask?(task.id) } label: {
            SelectTrigger(
                text: task.repeat.map { taskRepeatSummary($0, locale: appLocale) } ?? text("contactsTasks.repeatingTask"),
                fillsWidth: true, goesElsewhere: true
            )
        }
        .buttonStyle(.plain)
        .disabled(changed)
    }

    private var repeatSection: some View {
        section("contactsTasks.repeat") {
            SelectField(options: repeatOptions, selected: repeats, label: text("contactsTasks.repeat"), fillsWidth: true) {
                repeats = $0
            }
        }
    }

    private var repeatOptions: [SelectOption<TaskRepeatChoice?>] {
        [SelectOption(nil, title: text("contactsTasks.repeatEndsNever"))]
            + TaskRepeatChoice.allCases.map { SelectOption($0, title: text($0.labelKey)) }
    }

    // MARK: - The visits after this one

    private var laterToggle: some View {
        Toggle(text("contactsTasks.planLaterToo"), isOn: $changesLater)
            .tint(BrandColor.accentMark)
            .font(.golos(15))
            .foregroundStyle(BrandColor.ink)
            .frame(minHeight: 44)
    }

    // MARK: - Actions

    private func book() {
        guard let taskId else { return }
        let choice = BookingChoice(
            taskId: taskId, assigneeIds: people, dates: dates.sorted(), times: times,
            later: changesLater, repeats: alreadyRepeats ? nil : repeats
        )
        saving = true
        Task {
            failure = await onBook(choice, looked)
            saving = false
        }
    }

    private func remove(_ bookings: [PlannerBooking], later: Bool = false) {
        saving = true
        Task {
            failure = await onRemove(bookings, later)
            saving = false
        }
    }
}
