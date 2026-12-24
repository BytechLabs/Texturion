import SwiftUI

/// Puts a task on people's days, or changes a booking that's already there.
struct BookingSheet: View {
    let week: PlannerWeek
    let start: BookingStart
    /// Returns what went wrong, if anything.
    let onBook: @MainActor (BookingChoice) async -> String?
    let onRemove: @MainActor ([PlannerBooking]) -> Void
    let onOpenTask: @MainActor (String) -> Void

    /// A task's id, or the title typed for a new one.
    @State private var taskId: String?
    @State private var people: [String]
    @State private var dates: [String]
    /// Nil until someone sets a time, so the usual times follow the day and the person.
    @State private var typedTimes: BookingTimes?
    @State private var search = ""
    @State private var saving = false
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        week: PlannerWeek,
        start: BookingStart,
        onBook: @escaping @MainActor (BookingChoice) async -> String?,
        onRemove: @escaping @MainActor ([PlannerBooking]) -> Void,
        onOpenTask: @escaping @MainActor (String) -> Void
    ) {
        self.week = week
        self.start = start
        self.onBook = onBook
        self.onRemove = onRemove
        self.onOpenTask = onOpenTask
        let likely = week.likelyPeople(start)
        let date = start.booking?.date ?? start.date
            ?? week.nextWorkingDay(likely.first, from: start.from ?? week.today)
        _taskId = State(initialValue: start.booking?.task_id ?? start.taskId)
        _people = State(initialValue: likely)
        _dates = State(initialValue: [date])
        _typedTimes = State(initialValue: start.booking.map { BookingTimes(start: $0.start, end: $0.end) })
    }

    private var choosesTask: Bool { start.taskId == nil && start.booking == nil }
    private var task: PlannerTask? { taskId.flatMap { week.task($0) } }
    private var times: BookingTimes {
        typedTimes ?? week.usualTimes(task: task, assigneeId: people.first ?? week.people.first?.id, dates: dates)
    }
    private var ready: Bool {
        taskId != nil && !people.isEmpty && !dates.isEmpty && times.start != times.end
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
                ToolbarItem(placement: .cancellationAction) {
                    Button(text("common.cancel")) { dismiss() }.disabled(saving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(text(saveKey), action: book).disabled(!ready || saving)
                }
            }
        }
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
            SectionLabel(text(key))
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
                    ) { people = toggled(people, person.id) }
                }
            }
        }
    }

    private func toggled(_ list: [String], _ value: String) -> [String] {
        list.contains(value) ? list.filter { $0 != value } : list + [value]
    }

    // MARK: - Days

    private var daysSection: some View {
        section("contactsTasks.planDays") {
            HStack(spacing: 4) {
                ForEach(week.days.prefix(plannerWeekDays), id: \.self) { date in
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
                ForEach(week.days, id: \.self) { date in dayToggle(date) }
            }
        }
    }

    private func dayToggle(_ date: String) -> some View {
        let chosen = dates.contains(date)
        let past = date < week.today && !chosen && date != start.date
        let everyoneOff = !people.isEmpty && people.allSatisfy { week.person($0)?.days[date]?.off ?? false }
        let ink = everyoneOff ? BrandColor.muted600 : BrandColor.ink
        return Button { dates = toggled(dates, date) } label: {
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

    // MARK: - Actions

    private var links: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let task {
                linkButton(text("contactsTasks.planOpenTask")) { onOpenTask(task.id) }
            }
            if let booking = start.booking {
                let all = week.bookings.filter { $0.task_id == booking.task_id }
                linkButton(text("contactsTasks.planRemove")) { onRemove([booking]) }
                if all.count > 1 {
                    linkButton(text("contactsTasks.planRemoveAll", ["count": String(all.count)])) { onRemove(all) }
                }
            }
        }
    }

    private func linkButton(_ title: String, action: @escaping @MainActor () -> Void) -> some View {
        Button(title, action: action)
            .font(.golos(14, weight: .medium))
            .frame(minHeight: 44)
    }

    private func book() {
        guard let taskId else { return }
        let choice = BookingChoice(taskId: taskId, assigneeIds: people, dates: dates.sorted(), times: times)
        saving = true
        Task {
            failure = await onBook(choice)
            saving = false
        }
    }
}

/// Lays views out side by side, starting a new row when one is full.
private struct WrappingRows: Layout {
    let spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let placed = frames(of: subviews, width: proposal.width ?? .infinity)
        return CGSize(width: placed.map(\.maxX).max() ?? 0, height: placed.map(\.maxY).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (subview, frame) in zip(subviews, frames(of: subviews, width: bounds.width)) {
            subview.place(
                at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
                proposal: ProposedViewSize(frame.size)
            )
        }
    }

    private func frames(of subviews: Subviews, width: CGFloat) -> [CGRect] {
        var placed: [CGRect] = []
        var next = CGPoint.zero
        var rowHeight: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if next.x > 0, next.x + size.width > width {
                next = CGPoint(x: 0, y: next.y + rowHeight + spacing)
                rowHeight = 0
            }
            placed.append(CGRect(origin: next, size: size))
            next.x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
        return placed
    }
}
