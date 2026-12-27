import SwiftUI

/// Books every task that is waiting at once. Shows when each one is and who goes first.
struct FillWeekSheet: View {
    let week: PlannerWeek
    let from: String
    let load: @MainActor (String, [String]?) async throws -> FilledWeek
    /// Also gets what to say once it is saved.
    let onBook: @MainActor (BookingChange, String) -> Void

    @State private var ask = FillAsk()
    @State private var answered: FillAsk?
    @State private var filled: FilledWeek?
    @State private var skipped: Set<String> = []
    @State private var textsCustomers = true
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    private var booked: FilledWeek? { filled?.without(skipped) }
    private var count: Int { booked?.visits.count ?? 0 }
    private var isReady: Bool { count > 0 && failure == nil && answered == ask }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if failure == nil { sameAgain(filled?.visits.filter { $0.carried == true } ?? []) }
                    peopleSection
                    if let booked, !booked.texts.isEmpty {
                        Toggle(text("contactsTasks.planTextBooked"), isOn: $textsCustomers)
                            .font(.golos(15))
                            .foregroundStyle(BrandColor.ink)
                            .frame(minHeight: 44)
                    }
                    visits
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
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
            let chosen = ask.people ?? guessed
            VStack(alignment: .leading, spacing: 8) {
                FieldLabel(text("contactsTasks.planBookAllPeople"))
                WrappingRows(spacing: 8) {
                    ForEach(week.people) { person in
                        TaskChoiceChip(title: name(person.id), selected: chosen.contains(person.id)) {
                            choose(person.id, among: chosen)
                        }
                    }
                }
            }
        }
    }

    private func choose(_ person: String, among chosen: [String]) {
        let next = chosen.contains(person) ? chosen.filter { $0 != person } : chosen + [person]
        // Somebody has to go.
        if !next.isEmpty { ask.people = next }
    }

    // MARK: - The visits

    @ViewBuilder
    private var visits: some View {
        if let failure {
            LoadError(message: failure, variant: .inline) { ask.attempt += 1 }
        } else if let filled {
            let once = filled.visits.filter { $0.carried != true }
            let later = once.filter { week.isAfterShown($0.date) }
            let soon = once.filter { !week.isAfterShown($0.date) }
            VStack(alignment: .leading, spacing: 18) {
                ForEach(Set(soon.map(\.date)).sorted(), id: \.self) { day in
                    VStack(alignment: .leading, spacing: 8) {
                        PlannerSheetHeading(title: dayName(day))
                        ForEach(soon.filter { $0.date == day }, id: \.task_id) { row($0.task_id, $0.title, lines: [said($0)]) }
                    }
                }
                if !later.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        PlannerSheetHeading(title: text("contactsTasks.planWeekAfter", ["days": days(later)]))
                        ForEach(later, id: \.task_id) { visit in
                            row(visit.task_id, visit.title, lines: ["\(weekdays([visit])), \(said(visit))"])
                        }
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
            let jobs = Dictionary(grouping: visits, by: \.task_id)
            VStack(alignment: .leading, spacing: 8) {
                PlannerSheetHeading(title: text("contactsTasks.planSameAgain", ["days": days(visits)]))
                ForEach(jobs.keys.sorted { key($0, in: jobs) < key($1, in: jobs) }, id: \.self) { task in
                    let job = jobs[task] ?? []
                    row(task, job.first?.title ?? "", lines: job.alike.map { "\(weekdays($0)), \(said($0[0]))" })
                }
            }
        }
    }

    /// Jobs come in the order they start.
    private func key(_ task: String, in jobs: [String: [FilledVisit]]) -> String {
        (jobs[task]?.first).map { "\($0.date) \($0.start) \(task)" } ?? task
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

    /// The tasks that stay where they are. Nothing to tick.
    @ViewBuilder
    private func noRoom(_ filled: FilledWeek) -> some View {
        let placed = Set(filled.visits.map(\.task_id))
        let left = filled.left > 0 ? week.toBook.filter { !placed.contains($0.id) } : []
        if !left.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                PlannerSheetHeading(title: text("contactsTasks.planNoRoom"))
                ForEach(left) { task in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(task.title)
                            .font(.golos(15, weight: .medium))
                            .foregroundStyle(BrandColor.ink)
                        TaskDueLine(task: task, today: week.today)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(BrandColor.insetDeep, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
            }
        }
    }

    private func row(_ task: String, _ title: String, lines: [String]) -> some View {
        let isBooked = !skipped.contains(task)
        return Button { toggle(task) } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.golos(15, weight: .medium))
                    ForEach(lines, id: \.self) { line in
                        Text(line)
                            .font(.golos(13))
                            .monospacedDigit()
                    }
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Image(systemName: isBooked ? "checkmark.circle.fill" : "circle")
                    .font(.scaled(IconSize.standard))
                    .foregroundStyle(isBooked ? BrandColor.olive : BrandColor.muted600)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(BrandColor.ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isBooked ? [.isSelected] : [])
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
        let names = week.people.count > 1 ? visit.assignee_ids.map(name) : []
        return names.isEmpty ? time : "\(time), \(listed(names, locale: appLocale))"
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
            filled = fresh
            answered = asked
        } catch {
            guard !Task.isCancelled else { return }
            failure = error.userMessage
        }
    }

    private func save() {
        guard let booked, isReady else { return }
        onBook(booked.change(textsCustomers: textsCustomers), saved(booked.later(than: week)))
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
