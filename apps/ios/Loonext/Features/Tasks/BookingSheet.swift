import SwiftUI

/// Puts a task on people's days, or changes a booking that's already there.
struct BookingSheet: View {
    /// The two weeks it was opened from.
    private let opened: PlannerWeek
    let start: BookingStart
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    /// Gets every day that was looked at too. Returns what went wrong, if anything.
    let onBook: @MainActor (BookingChoice, PlannerWeek) async -> String?
    let onRemove: @MainActor ([PlannerBooking]) -> Void
    let onOpenTask: @MainActor (String) -> Void

    /// A task's id, or the title typed for a new one.
    @State private var taskId: String?
    @State private var people: [String]
    @State private var dates: [String]
    /// A visit already booked is moved: another day or person takes the place of the one chosen.
    @State private var adding: Bool
    private let hadCrew: Bool
    @State private var more: [PlannerWeek] = []
    /// The first of the days shown.
    @State private var shownFrom: String
    @State private var daysFailure: String?
    @State private var attempt = 0
    /// Nil until someone sets a time, so the usual times follow the day and the person.
    @State private var typedTimes: BookingTimes?
    /// Nil until someone turns it on or off.
    @State private var textsCustomer: Bool?
    @State private var search = ""
    @State private var saving = false
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        week: PlannerWeek,
        start: BookingStart,
        loadWeek: @escaping @MainActor (String) async throws -> PlannerWeek,
        onBook: @escaping @MainActor (BookingChoice, PlannerWeek) async -> String?,
        onRemove: @escaping @MainActor ([PlannerBooking]) -> Void,
        onOpenTask: @escaping @MainActor (String) -> Void
    ) {
        opened = week
        self.start = start
        self.loadWeek = loadWeek
        self.onBook = onBook
        self.onRemove = onRemove
        self.onOpenTask = onOpenTask
        let likely = week.likelyPeople(start)
        let date = start.booking?.date ?? start.date
            ?? week.nextWorkingDay(likely.first, from: start.from ?? week.today)
        _taskId = State(initialValue: start.booking?.task_id ?? start.taskId)
        _people = State(initialValue: likely)
        hadCrew = start.booking.map { week.visit(of: $0).count > 1 } ?? false
        _adding = State(initialValue: start.booking == nil)
        _shownFrom = State(initialValue: week.days[0])
        _dates = State(initialValue: [date])
        _typedTimes = State(initialValue: start.booking.map { BookingTimes(start: $0.start, end: $0.end) })
    }

    /// Every day loaded so far.
    private var week: PlannerWeek { opened.withDays(of: more) }
    private var visit: [PlannerBooking] { start.booking.map(week.visit) ?? [] }
    private var choosesTask: Bool { start.taskId == nil && start.booking == nil }
    private var task: PlannerTask? { taskId.flatMap { week.task($0) } }
    private var times: BookingTimes {
        typedTimes ?? week.usualTimes(task: task, assigneeId: people.first, dates: dates)
    }
    private var customer: CustomerText? {
        task?.customerToText(on: dates, start: times.start, editing: start.booking)
    }
    private var ready: Bool {
        let loaded = week.days
        return taskId != nil && !dates.isEmpty && dates.allSatisfy(loaded.contains) && times.start != times.end
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if choosesTask { taskSection }
                    if taskId != nil {
                        if week.people.count > 1 { whoSection }
                        daysSection
                        timesSection
                        if let customer { customerToggle(customer) }
                        InlineError(failure)
                        links
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .disabled(saving)
            .navigationTitle(choosesTask ? text("contactsTasks.planBookTask") : task?.title ?? "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }.disabled(saving)
                }
                SheetMainAction {
                    Button(text(saveKey), action: book).disabled(!ready || saving)
                }
            }
        }
        .task(id: "\(shownFrom):\(attempt)") { await loadDays() }
        .presentationDetents([.large])
        .interactiveDismissDisabled(saving)
    }

    private var saveKey: String {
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
        let choices = (unfinished.filter { !$0.booked } + unfinished.filter { $0.booked })
            .filter { typed.isEmpty || $0.title.localizedStandardContains(typed) }
        let isNew = !typed.isEmpty && !unfinished.contains { $0.title.lowercased() == typed.lowercased() }
        return PaperCard {
            ForEach(choices) { choice in
                if choice.id != choices.first?.id { RowDivider() }
                taskRow(choice.title) { choose(choice.id) }
            }
            if isNew {
                if !choices.isEmpty { RowDivider() }
                taskRow(text("common.pickerUseTyped", ["value": typed]), icon: "plus") { choose(typed) }
            }
        }
    }

    private func taskRow(_ title: String, icon: String? = nil, action: @escaping @MainActor () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Text(title)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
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
        textsCustomer = nil
        if start.assigneeId == nil { people = week.likelyPeople(BookingStart(taskId: id)) }
    }

    // MARK: - Who

    private var whoSection: some View {
        section("contactsTasks.planWho") {
            WrappingRows(spacing: 8) {
                ForEach(week.people) { person in
                    TaskChoiceChip(
                        title: person.shownName(locale: appLocale),
                        selected: people.contains(person.id)
                    ) { people = adding || hadCrew ? toggled(people, person.id) : [person.id] }
                }
                TaskChoiceChip(title: text("contactsTasks.planNobody"), selected: people.isEmpty) { people = [] }
            }
        }
    }

    private func toggled(_ list: [String], _ value: String) -> [String] {
        list.contains(value) ? list.filter { $0 != value } : list + [value]
    }

    // MARK: - Days

    private var daysSection: some View {
        let days = (0 ..< loadedDays).map { PlannerClock.shift(shownFrom, by: $0) }
        return VStack(alignment: .leading, spacing: 8) {
            daysBar
            HStack(spacing: 4) {
                ForEach(days.prefix(plannerWeekDays), id: \.self) { date in
                    Text(TimestampFormat.shortWeekday(PlannerClock.day(date), locale: appLocale, timeZone: .gmt))
                        .font(.golos(11))
                        .foregroundStyle(BrandColor.muted600)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .frame(maxWidth: .infinity)
                }
            }
            .accessibilityHidden(true)
            LazyVGrid(
                columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: plannerWeekDays),
                spacing: 4
            ) {
                ForEach(days, id: \.self) { date in dayToggle(date) }
            }
            if let daysFailure {
                LoadError(message: daysFailure, variant: .inline) { attempt += 1 }
            }
            if !adding {
                linkButton(text(week.people.count > 1
                        ? "contactsTasks.planAddDayOrPerson" : "contactsTasks.planAddDay")) { adding = true }
            }
        }
    }

    private var daysBar: some View {
        HStack(spacing: 0) {
            FieldLabel(TimestampFormat.dayRange(
                PlannerClock.day(shownFrom),
                PlannerClock.day(PlannerClock.shift(shownFrom, by: loadedDays - 1)),
                locale: appLocale,
                timeZone: .gmt
            ))
            Spacer(minLength: 8)
            daysButton("chevron.left", "contactsTasks.planEarlier", by: -loadedDays)
                .disabled(shownFrom <= PlannerClock.monday(of: opened.today))
            daysButton("chevron.right", "contactsTasks.planLater", by: loadedDays)
        }
    }

    private func daysButton(_ icon: String, _ key: String, by days: Int) -> some View {
        Button { shownFrom = PlannerClock.shift(shownFrom, by: days) } label: {
            Image(systemName: icon)
                .font(.scaled(IconSize.standard, weight: .semibold))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(text(key))
    }

    private func loadDays() async {
        daysFailure = nil
        guard !week.days.contains(shownFrom) else { return }
        do {
            let fresh = try await loadWeek(shownFrom)
            guard !Task.isCancelled else { return }
            more.append(fresh)
        } catch {
            guard !Task.isCancelled else { return }
            daysFailure = error.userMessage
        }
    }

    private func dayToggle(_ date: String) -> some View {
        let chosen = dates.contains(date)
        let past = date < week.today && !chosen && date != start.date
        let counted = people.isEmpty ? week.people.map(\.id) : people
        let everyoneOff = counted.allSatisfy { week.person($0)?.days[date]?.off ?? false }
        let ink = everyoneOff ? BrandColor.muted600 : BrandColor.ink
        return Button { dates = adding ? toggled(dates, date) : [date] } label: {
            Text(PlannerClock.dayNumber(date))
                .font(.golos(15, weight: .medium))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .foregroundStyle(chosen ? BrandColor.paper : ink)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(
                    chosen ? BrandColor.ink : BrandColor.paper,
                    in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(past)
        .opacity(past ? 0.35 : 1)
        .accessibilityLabel(
            TimestampFormat.weekdayAndDay(PlannerClock.day(date), locale: appLocale, timeZone: .gmt)
        )
        .accessibilityAddTraits(chosen ? [.isSelected] : [])
    }

    // MARK: - Times

    private var timesSection: some View {
        let times = self.times
        return HStack(spacing: 28) {
            timeField("contactsTasks.planFrom", times.start) { next in
                // The length stays the same when the start moves.
                let length = PlannerClock.minutes(from: times.start, to: times.end)
                typedTimes = BookingTimes(start: next, end: PlannerClock.time(next, plus: length))
            }
            timeField("contactsTasks.planTo", times.end) { next in
                typedTimes = BookingTimes(start: times.start, end: next)
            }
        }
    }

    private func timeField(
        _ key: String, _ value: String, onChange: @escaping @MainActor (String) -> Void
    ) -> some View {
        section(key) {
            DatePicker(
                text(key),
                selection: Binding(
                    get: { wallClockDate(value) },
                    set: { onChange(wallClockHhmm($0)) }
                ),
                displayedComponents: .hourAndMinute
            )
            .labelsHidden()
            .environment(\.timeZone, .gmt)
            .environment(\.locale, Locale(identifier: appLocale))
            .frame(minHeight: 44)
        }
    }

    // MARK: - Texting the customer

    private func customerToggle(_ customer: CustomerText) -> some View {
        Toggle(
            customer.customer.map { text("contactsTasks.planText", ["name": $0]) }
                ?? text("contactsTasks.planTextCustomer"),
            isOn: Binding(get: { textsCustomer ?? customer.on }, set: { textsCustomer = $0 })
        )
        .tint(BrandColor.accentMark)
        .font(.golos(15))
        .foregroundStyle(BrandColor.ink)
        .frame(minHeight: 44)
    }

    // MARK: - Actions

    private var links: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let task {
                linkButton(text("contactsTasks.planOpenTask")) { onOpenTask(task.id) }
            }
            if let booking = start.booking {
                let all = week.bookings.filter { $0.task_id == booking.task_id }
                linkButton(text("contactsTasks.planRemove")) { onRemove(visit) }
                if all.count > visit.count {
                    linkButton(text("contactsTasks.planRemoveAll", ["count": String(all.count)])) { onRemove(all) }
                }
            }
        }
    }

    private func linkButton(_ title: String, action: @escaping @MainActor () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(.secondary)
            .controlSize(.small)
            .frame(minHeight: 44)
    }

    private func book() {
        guard let taskId else { return }
        let choice = BookingChoice(
            taskId: taskId, assigneeIds: people, dates: dates.sorted(), times: times,
            text: customer.map { textsCustomer ?? $0.on }
        )
        saving = true
        Task {
            failure = await onBook(choice, week)
            saving = false
        }
    }
}
