import SwiftUI

/// Moves everything on one day, or gives one person's day to somebody else.
/// Shows where each visit lands before anything is saved.
struct MoveDaySheet: View {
    let opened: PlannerWeek
    let date: String
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    let loadMove: @MainActor (DayMoveAsk) async throws -> DayMove
    /// Also gets what to say once it is saved.
    let onMove: @MainActor (BookingChange, String) -> Void

    private let bookings: [PlannerBooking]
    /// The people with a visit that day.
    private let onIt: [PlannerPerson]
    private let isOnePerson: Bool
    /// Whose visits, when it was opened from their row. They all have the same ones.
    private let people: [String]
    @State private var ask: DayMoveAsk
    @State private var answered: DayMoveAsk?
    @State private var move: DayMove?
    @State private var failure: String?
    @State private var attempt = 0
    @State private var more: [PlannerWeek] = []

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        week: PlannerWeek,
        date: String,
        people: [String] = [],
        loadWeek: @escaping @MainActor (String) async throws -> PlannerWeek,
        loadMove: @escaping @MainActor (DayMoveAsk) async throws -> DayMove,
        onMove: @escaping @MainActor (BookingChange, String) -> Void
    ) {
        opened = week
        self.date = date
        self.loadWeek = loadWeek
        self.loadMove = loadMove
        self.onMove = onMove
        let bookings = week.movable(on: date)
        let asked = people.isEmpty ? week.people : week.people.filter { people.contains($0.id) }
        let onIt = asked.filter { person in bookings.contains { $0.assignee_id == person.id } }
        let isOnePerson = onIt.count == 1 && (!people.isEmpty || bookings.allSatisfy { $0.assignee_id != nil })
        self.bookings = bookings
        self.onIt = onIt
        self.isOnePerson = isOnePerson
        self.people = people
        _ask = State(initialValue: DayMoveAsk(from: date, person: isOnePerson ? onIt[0].id : nil))
    }

    private var going: String? { ask.giveTo ?? ask.person }
    private var ready: Bool {
        guard let move, failure == nil, answered == ask else { return false }
        return !move.save.isEmpty || !move.remove.isEmpty
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if !people.isEmpty { whoseAndWhen }
                    whoSection
                    BookingDays(
                        opened: opened,
                        more: $more,
                        loadWeek: loadWeek,
                        people: going.map { [$0] } ?? onIt.map(\.id),
                        dates: (ask.to ?? move?.to).map { [$0] } ?? [],
                        isOpen: canGoOn
                    ) { ask.to = $0 }
                    visits
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }
                }
                SheetMainAction {
                    Button(saveTitle, action: save).disabled(!ready)
                }
            }
        }
        .task(id: MoveAttempt(ask: ask, number: attempt)) { await load() }
        .presentationDetents([.large])
    }

    /// One without room for any of the visits can't be pressed.
    private func canGoOn(_ day: String) -> Bool {
        if day < opened.today || (day == date && ask.giveTo == nil) { return false }
        return !(move?.full ?? []).contains(day)
    }

    private var whoseAndWhen: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(shortDay(date).capitalizedFirst)
                .font(.golos(16, weight: .semibold))
            if !isOnePerson {
                Text(PlannerRow(people: onIt).names(locale: appLocale))
                    .font(.golos(15))
            }
        }
        .foregroundStyle(BrandColor.ink)
    }

    private var saveTitle: String {
        ask.giveTo.map { text("contactsTasks.planGiveTo", ["name": name($0)]) } ?? text("contactsTasks.planMove")
    }

    private var title: String {
        if people.isEmpty { return text("contactsTasks.planMoveDayTitle", ["day": shortDay(date)]) }
        if !isOnePerson { return text("contactsTasks.planMoveVisits") }
        return text("contactsTasks.planMoveVisitsTitle", ["name": name(people[0])])
    }

    private func shortDay(_ day: String) -> String {
        TimestampFormat.weekdayDate(PlannerClock.day(day), includeYear: false, locale: appLocale, timeZone: .gmt)
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func name(_ id: String) -> String {
        opened.person(id)?.shownName(locale: appLocale) ?? text("contactsTasks.teammate")
    }

    // MARK: - Whose visits, and who goes

    @ViewBuilder
    private var whoSection: some View {
        let showsWhose = people.isEmpty && !isOnePerson && !onIt.isEmpty
        let mover = opened.people.count > 1 ? ask.person : nil
        if showsWhose || mover != nil {
            HStack(alignment: .top, spacing: 12) {
                if showsWhose { whoseField }
                if let mover { whoGoesField(mover) }
            }
        }
    }

    private var whoseField: some View {
        let everybody = SelectOption<String?>(nil, title: text("contactsTasks.planEverybody"))
        let options = onIt.map { SelectOption<String?>($0.id, title: name($0.id)) }
        return field("contactsTasks.planWhose") {
            SelectField(
                options: [everybody] + options, selected: ask.person,
                label: text("contactsTasks.planWhose"), fillsWidth: true, onSelect: choose
            )
        }
    }

    private func field<Content: View>(_ key: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(text(key))
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func choose(_ person: String?) {
        ask.person = person
        ask.giveTo = nil
    }

    private func whoGoesField(_ person: String) -> some View {
        let others = opened.people.map(\.id).filter { $0 != person }
        return field("contactsTasks.planWhoGoes") {
            SelectField(
                options: ([person] + others).map { SelectOption($0, title: name($0)) },
                selected: going ?? person,
                label: text("contactsTasks.planWhoGoes"),
                fillsWidth: true
            ) { id in ask.giveTo = id == person ? nil : id }
        }
    }

    // MARK: - Where the visits land

    @ViewBuilder
    private var visits: some View {
        if let failure {
            LoadError(message: failure, variant: .inline) { attempt += 1 }
        } else if let move {
            if move.visits.isEmpty {
                Text(text("contactsTasks.planMoveNone"))
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.muted600)
            } else {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(days(of: move), id: \.self) { day in dayVisits(day, in: move) }
                }
            }
        } else {
            ListSkeleton(rows: bookings.count, inset: 0)
        }
    }

    private func days(of move: DayMove) -> [String] { Set(move.visits.map(\.date)).sorted() }

    private func dayVisits(_ day: String, in move: DayMove) -> some View {
        let visits = lookFirst(move.visits.filter { $0.date == day }.map { visit in
            var visit = visit
            visit.warning = visit.warning ?? opened.pastDue(visit.task_id, on: day)
            return visit
        })
        return VStack(alignment: .leading, spacing: 8) {
            // The day marked above isn't said again. A visit it has no room for goes to another, maybe past the days shown.
            if days(of: move) != [move.to] || !opened.days.contains(day) {
                PlannerSheetHeading(title: shortDay(day).capitalizedFirst)
            }
            ForEach(Array(visits.enumerated()), id: \.offset) { _, visit in card(visit) }
        }
    }

    /// The ones to look at come first: another time, then something wrong or nobody going.
    private func lookFirst(_ visits: [MovedVisit]) -> [MovedVisit] {
        let changed = visits.filter { $0.was != nil }
        let others = visits.filter { $0.was == nil }
        return changed + others.filter(needsLook) + others.filter { !needsLook($0) }
    }

    private func needsLook(_ visit: MovedVisit) -> Bool { visit.warning != nil || visit.assignee_ids.isEmpty }

    private func card(_ visit: MovedVisit) -> some View {
        // Nobody is named on a visit when only those chosen above go to it.
        let chosen = going.map { [$0] } ?? people
        let isPlain = opened.people.count == 1 || visit.assignee_ids.allSatisfy(chosen.contains)
        return MovedVisitCard(
            visit: visit,
            names: isPlain ? [] : visit.assignee_ids.map(name),
            repeats: opened.task(visit.task_id)?.repeats == true
        )
    }

    // MARK: - Loading and saving

    private func load() async {
        let asked = ask
        // Everybody in a row has the same visits, so asking for one of them answers for all.
        var question = asked
        question.person = asked.person ?? people.first
        failure = nil
        do {
            let fresh = try await loadMove(question)
            guard !Task.isCancelled else { return }
            move = fresh
            answered = asked
        } catch {
            guard !Task.isCancelled else { return }
            failure = error.userMessage
        }
    }

    private func save() {
        guard let move, ready else { return }
        onMove(move.change, message(move))
    }

    private func message(_ move: DayMove) -> String {
        if let giveTo = ask.giveTo { return text("contactsTasks.planGiven", ["name": name(giveTo)]) }
        let first = move.visits.first?.date ?? move.to
        let last = move.visits.last?.date ?? move.to
        let when = first == last ? shortDay(first) : TimestampFormat.dayRange(
            PlannerClock.day(first), PlannerClock.day(last), locale: appLocale, timeZone: .gmt
        )
        return text("contactsTasks.planMoved", ["when": when])
    }
}

private struct MoveAttempt: Equatable {
    let ask: DayMoveAsk
    let number: Int
}

/// Where one visit lands, before it is saved: the new time, and the one it had when that has to change.
struct MovedVisitCard: View {
    let visit: MovedVisit
    let names: [String]
    var repeats = false

    @Environment(\.appLocale) private var appLocale

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func range(_ start: String, _ end: String) -> String {
        TimestampFormat.clockRange(wallClockDate(start), wallClockDate(end), locale: appLocale, timeZone: .gmt)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(visit.title)
                .font(.golos(15, weight: .medium))
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { times }
                VStack(alignment: .leading, spacing: 2) { times }
            }
            if visit.was != nil, !names.isEmpty {
                Text(names.joined(separator: ", "))
                    .font(.golos(13))
            }
            if visit.assignee_ids.isEmpty { PlannerWarningRow(text: text("contactsTasks.planNobody")) }
            if let warning = visit.warning?.text(locale: appLocale) { PlannerWarningRow(text: warning) }
            if visit.untold == true {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Image(systemName: "bubble.left.and.exclamationmark.bubble.right")
                        .font(.scaled(IconSize.small))
                        .accessibilityHidden(true)
                    Text(text("contactsTasks.planLateUntold", ["name": visit.customer ?? text("contactsTasks.planTheCustomer")]))
                        .font(.golos(13))
                }
            }
        }
        .foregroundStyle(BrandColor.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var times: some View {
        let who = visit.was == nil ? names.map { ", " + $0 }.joined() : ""
        HStack(spacing: 5) {
            (Text(range(visit.start, visit.end)).font(.golos(13, weight: .semibold)) + Text(who).font(.golos(13)))
                .monospacedDigit()
            if repeats {
                Image(systemName: "repeat")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .accessibilityLabel(text("contactsTasks.repeatingTask"))
            }
        }
        if let was = visit.was {
            Text(text("contactsTasks.planWas", ["time": range(was.start, was.end)]))
                .font(.golos(13))
                .monospacedDigit()
                .opacity(0.75)
        }
    }
}

/// Over the visits of one day.
struct PlannerSheetHeading: View {
    let title: String

    var body: some View {
        Text(title)
            .font(.golos(15, weight: .semibold))
            .foregroundStyle(BrandColor.ink)
            .accessibilityAddTraits(.isHeader)
    }
}

/// What is wrong with a booking, said and never refused.
struct PlannerWarningRow: View {
    let text: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.scaled(IconSize.small))
                .foregroundStyle(BrandColor.overdueAmber)
                .accessibilityHidden(true)
            Text(text)
                .font(.golos(13))
                .multilineTextAlignment(.leading)
        }
    }
}
