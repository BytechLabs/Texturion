import SwiftUI

/// Books every task that is waiting at once. Shows when each one is and who goes first. Any of them
/// can be changed before that.
struct FillWeekSheet: View {
    let week: PlannerWeek
    let from: String
    let load: @MainActor (String, [String]?) async throws -> FilledWeek
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    /// Also gets what to say once it is saved.
    let onBook: @MainActor (BookingChange, String) -> Void

    @State private var ask = FillAsk()
    @State private var answered: FillAsk?
    @State private var loaded: FilledWeek?
    @State private var skipped: Set<String> = []
    /// What somebody changed, by task.
    @State var chosen: [String: ChosenVisit] = [:]
    @State private var changing: BookingStart?
    /// The task whose visit was changed last.
    @State private var changed: String?
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    private var filled: FilledWeek? { loaded?.with(chosen) }
    private var booked: FilledWeek? { filled?.without(skipped) }
    private var count: Int { booked?.visits.count ?? 0 }
    private var isReady: Bool { count > 0 && failure == nil && answered == ask }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        if failure == nil { sameAgain(filled?.visits.filter { $0.carried == true } ?? []) }
                        peopleSection
                        visits
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(18)
                }
                // Another day can put it further down.
                .onChange(of: changed) { _, task in
                    if let task { withAnimation { proxy.scrollTo(task, anchor: .center) } }
                }
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle(text("contactsTasks.planBookAllTitle"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }
                }
                SheetMainAction {
                    Button(text("contactsTasks.planBook"), action: save)
                        .disabled(!isReady)
                        .accessibilityLabel(counted("contactsTasks.planBookAllOne", "contactsTasks.planBookAllMany", count))
                }
            }
        }
        .sheet(item: $changing) { start in
            BookingSheet(
                week: week, start: start, loadWeek: loadWeek, onBook: { choice, looked in choose(choice, looked) },
                onRemove: { _, _ in nil }, onOpenTask: nil, offers: nil, besides: besides(start.taskId)
            )
        }
        .task(id: ask) { await fill() }
        .presentationDetents([.large])
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func counted(_ one: String, _ many: String, _ count: Int) -> String {
        count == 1 ? text(one) : text(many, ["count": "\(count)"])
    }

    private func name(_ id: String) -> String {
        week.person(id)?.shownName(locale: appLocale) ?? text("contactsTasks.teammate")
    }

    // MARK: - Who goes

    @ViewBuilder
    private var peopleSection: some View {
        if let guessed = filled?.people, week.people.count > 1 {
            let sharing = ask.people ?? guessed
            VStack(alignment: .leading, spacing: 8) {
                FieldLabel(text("contactsTasks.planBookAllPeople"))
                WrappingRows(spacing: 8) {
                    ForEach(week.people) { person in
                        TaskChoiceChip(title: name(person.id), selected: sharing.contains(person.id)) {
                            share(person.id, among: sharing)
                        }
                    }
                }
            }
        }
    }

    private func share(_ person: String, among sharing: [String]) {
        let next = sharing.contains(person) ? sharing.filter { $0 != person } : sharing + [person]
        // Somebody has to go.
        if !next.isEmpty { ask.people = next }
    }

    // MARK: - The visits

    @ViewBuilder
    private var visits: some View {
        if let failure {
            LoadError(message: failure, variant: .inline) { ask.attempt += 1 }
        } else if let filled {
            let once = jobs(filled.visits.filter { $0.carried != true })
            // What doesn't fit in the week on screen goes to the one after. Further on, somebody chose the day.
            let later = once.filter { week.isWeekAfter($0[0].date) }
            let byDay = once.filter { !week.isWeekAfter($0[0].date) }
            VStack(alignment: .leading, spacing: 18) {
                ForEach(Set(byDay.map { $0[0].date }).sorted(), id: \.self) { day in
                    VStack(alignment: .leading, spacing: 8) {
                        PlannerSheetHeading(title: dayName(day))
                        ForEach(byDay.filter { $0[0].date == day }, id: \.[0].task_id) { job in
                            row(job, lines: job.count == 1 ? [said(job[0])] : runs(job))
                        }
                    }
                }
                if !later.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        PlannerSheetHeading(title: text("contactsTasks.planWeekAfter", ["days": days(later.flatMap { $0 })]))
                        ForEach(later, id: \.[0].task_id) { job in row(job, lines: runs(job)) }
                    }
                }
                noRoom(filled)
            }
        } else {
            ListSkeleton(rows: min(week.toBook.count, 6), inset: 0)
        }
    }

    /// The jobs that go on as they were, one row for each.
    @ViewBuilder
    private func sameAgain(_ visits: [FilledVisit]) -> some View {
        if !visits.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                PlannerSheetHeading(title: text("contactsTasks.planSameAgain", ["days": days(visits)]))
                ForEach(jobs(visits), id: \.[0].task_id) { job in row(job, lines: runs(job)) }
            }
        }
    }

    /// The visits of each task, in the order the tasks start.
    private func jobs(_ visits: [FilledVisit]) -> [[FilledVisit]] {
        visits.reduce(into: []) { jobs, visit in
            if let job = jobs.firstIndex(where: { $0[0].task_id == visit.task_id }) {
                jobs[job].append(visit)
            } else {
                jobs.append([visit])
            }
        }
    }

    /// "Mon – Wed, 8 AM – 4 PM, Sam", one line for days alike.
    private func runs(_ job: [FilledVisit]) -> [String] {
        job.alike.map { "\(weekdays($0)), \(said($0[0]))" }
    }

    /// "Jan 4 – 8", or "Jan 4" for one day.
    private func days(_ visits: [FilledVisit]) -> String {
        guard let first = visits.first?.date, let last = visits.last?.date else { return "" }
        return first == last
            ? TimestampFormat.shortDate(PlannerClock.day(first), locale: appLocale, timeZone: .gmt)
            : TimestampFormat.dayRange(
                PlannerClock.day(first), PlannerClock.day(last), locale: appLocale, timeZone: .gmt
            )
    }

    /// The tasks that stay where they are, unless somebody finds a day for them.
    @ViewBuilder
    private func noRoom(_ filled: FilledWeek) -> some View {
        let placed = Set(filled.visits.map(\.task_id))
        let left = filled.left > 0 ? week.toBook.filter { !placed.contains($0.id) } : []
        if !left.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                PlannerSheetHeading(title: text("contactsTasks.planNoRoom"))
                ForEach(left) { task in
                    Button { changing = BookingStart(taskId: task.id) } label: {
                        opens {
                            Text(task.title)
                                .font(.golos(15, weight: .medium))
                                .foregroundStyle(BrandColor.ink)
                            TaskDueLine(task: task, today: week.today)
                        }
                        .padding(.leading, 14)
                    }
                    .buttonStyle(.plain)
                    .background(BrandColor.insetDeep, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
            }
        }
    }

    private func row(_ job: [FilledVisit], lines: [String]) -> some View {
        let visit = job[0]
        return HStack(spacing: 0) {
            tick(visit)
            // The days of one job can differ in their hours or people. Those are booked as they are, or left out.
            if job.alike.count == 1 {
                Button { change(job) } label: { opens { words(visit, lines) } }
                    .buttonStyle(.plain)
            } else {
                VStack(alignment: .leading, spacing: 2) { words(visit, lines) }
                    .multilineTextAlignment(.leading)
                    .padding(.vertical, 10)
                    .padding(.trailing, 14)
                Spacer(minLength: 0)
            }
        }
        .foregroundStyle(BrandColor.ink)
        .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .id(visit.task_id)
    }

    @ViewBuilder
    private func words(_ visit: FilledVisit, _ lines: [String]) -> some View {
        Text(visit.title)
            .font(.golos(15, weight: .medium))
        ForEach(lines, id: \.self) { line in
            Text(line)
                .font(.golos(13))
                .monospacedDigit()
        }
        if let warning = warning(visit)?.text(locale: appLocale) { PlannerWarningRow(text: warning) }
    }

    /// Words that open something, with the arrow that says so.
    private func opens<Words: View>(@ViewBuilder _ words: () -> Words) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) { words() }
                .multilineTextAlignment(.leading)
                .padding(.vertical, 10)
            Spacer(minLength: 0)
            RowChevron()
        }
        .padding(.trailing, 14)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }

    private func tick(_ visit: FilledVisit) -> some View {
        let isBooked = !skipped.contains(visit.task_id)
        return Button { toggle(visit.task_id) } label: {
            Image(systemName: isBooked ? "checkmark.square.fill" : "square")
                .font(.scaled(IconSize.large))
                .foregroundStyle(isBooked ? BrandColor.ink : BrandColor.muted600)
                .frame(minWidth: 48, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(visit.title)
        .accessibilityAddTraits(isBooked ? [.isToggle, .isSelected] : .isToggle)
    }

    // MARK: - Changing one before it is booked

    /// What is about to be booked beside this task.
    private func besides(_ task: String?) -> [FilledVisit] {
        booked?.visits.filter { $0.task_id != task } ?? []
    }

    /// Nothing else of this list is in the way of a visit that was worked out, only of one that somebody chose.
    private func warning(_ visit: FilledVisit) -> PlannerWarning? {
        if visit.carried == true { return nil }
        guard let own = chosen[visit.task_id] else { return week.pastDue(visit.task_id, on: visit.date) }
        return own.looked.with(besides(visit.task_id)).clash(of: own.choice)
    }

    private func change(_ job: [FilledVisit]) {
        let times = BookingTimes(start: job[0].start, end: job[0].end)
        changed = nil
        changing = BookingStart(
            taskId: job[0].task_id, assigneeIds: job[0].assignee_ids, planned: PlannedTime(dates: job.map(\.date), times: times)
        )
    }

    private func choose(_ choice: BookingChoice, _ looked: PlannerWeek) -> String? {
        chosen[choice.taskId] = ChosenVisit(choice: choice, looked: looked)
        skipped.remove(choice.taskId)
        changed = choice.taskId
        changing = nil
        return nil
    }

    private func dayName(_ day: String) -> String {
        TimestampFormat.weekdayDate(PlannerClock.day(day), includeYear: false, locale: appLocale, timeZone: .gmt)
            .capitalizedFirst
    }

    /// "Mon – Wed and Fri".
    private func weekdays(_ visits: [FilledVisit]) -> String {
        let runs = PlannerClock.runs(visits.map(\.date)).map { run in
            (run.lowerBound == run.upperBound ? [run.lowerBound] : [run.lowerBound, run.upperBound])
                .map { TimestampFormat.shortWeekday(PlannerClock.day($0), locale: appLocale, timeZone: .gmt) }
                .joined(separator: " – ")
        }
        return listed(runs, locale: appLocale).capitalizedFirst
    }

    /// The time and who goes, as in "8 – 10 AM, Dana and Sam".
    private func said(_ visit: FilledVisit) -> String {
        let time = TimestampFormat.clockRange(
            wallClockDate(visit.start), wallClockDate(visit.end), locale: appLocale, timeZone: .gmt
        )
        if week.people.count == 1 { return time }
        let names = visit.assignee_ids.map(name)
        return "\(time), \(names.isEmpty ? text("contactsTasks.planNobody") : listed(names, locale: appLocale))"
    }

    private func toggle(_ task: String) {
        Haptics.tap()
        if skipped.contains(task) { skipped.remove(task) } else { skipped.insert(task) }
    }

    // MARK: - Loading and saving

    private func fill() async {
        let asked = ask
        failure = nil
        do {
            let fresh = try await load(from, asked.people)
            guard !Task.isCancelled else { return }
            loaded = fresh
            answered = asked
        } catch {
            guard !Task.isCancelled else { return }
            failure = error.userMessage
        }
    }

    private func save() {
        guard let booked, isReady else { return }
        onBook(booked.change, saved(booked.later(than: week)))
    }

    /// What to say once it is booked, with how many visits are past the week on screen.
    private func saved(_ later: Int) -> String {
        if later == 0 { return counted("contactsTasks.planBookedAllOne", "contactsTasks.planBookedAllMany", count) }
        if later == count { return counted("contactsTasks.planBookedLaterOne", "contactsTasks.planBookedLaterMany", count) }
        return text("contactsTasks.planBookedSomeLater", ["count": "\(count)", "later": "\(later)"])
    }
}

private struct FillAsk: Equatable {
    /// Nil until somebody is chosen.
    var people: [String]?
    var attempt = 0
}
