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
    @State private var ask: DayMoveAsk
    @State private var answered: DayMoveAsk?
    @State private var move: DayMove?
    @State private var failure: String?
    @State private var attempt = 0
    @State private var textsCustomers = true
    @State private var more: [PlannerWeek] = []

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        week: PlannerWeek,
        date: String,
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
        let onIt = week.people.filter { person in bookings.contains { $0.assignee_id == person.id } }
        let isOnePerson = onIt.count == 1 && bookings.allSatisfy { $0.assignee_id != nil }
        self.bookings = bookings
        self.onIt = onIt
        self.isOnePerson = isOnePerson
        // Somebody who is off that day is why the day is being moved.
        let away = onIt.filter { $0.days[date]?.off == true }
        let person = isOnePerson || (onIt.count > 1 && away.count == 1) ? (away.first ?? onIt[0]).id : nil
        _ask = State(initialValue: DayMoveAsk(from: date, person: person))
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
                    if !isOnePerson, !onIt.isEmpty { whoseSection }
                    if let person = ask.person, opened.people.count > 1 { whoGoesSection(person) }
                    BookingDays(
                        opened: opened,
                        more: $more,
                        loadWeek: loadWeek,
                        people: going.map { [$0] } ?? onIt.map(\.id),
                        dates: (ask.to ?? move?.to).map { [$0] } ?? [],
                        isOpen: { $0 >= opened.today && ($0 != date || ask.giveTo != nil) }
                    ) { ask.to = $0 }
                    visits
                    if let move, !move.texts.isEmpty {
                        Toggle(text("contactsTasks.planTextCustomers"), isOn: $textsCustomers)
                            .font(.golos(15))
                            .foregroundStyle(BrandColor.ink)
                            .frame(minHeight: 44)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle(text("contactsTasks.planMoveDayTitle", ["day": dayName]))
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

    private var saveTitle: String {
        ask.giveTo.map { text("contactsTasks.planGiveTo", ["name": name($0)]) } ?? text("contactsTasks.planMove")
    }

    private var dayName: String {
        TimestampFormat.weekdayAndDay(PlannerClock.day(date), locale: appLocale, timeZone: .gmt)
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

    private var whoseSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(text("contactsTasks.planWhose"))
            WrappingRows(spacing: 8) {
                TaskChoiceChip(title: text("contactsTasks.planEverybody"), selected: ask.person == nil) { choose(nil) }
                ForEach(onIt) { person in
                    TaskChoiceChip(title: name(person.id), selected: ask.person == person.id) { choose(person.id) }
                }
            }
        }
    }

    private func choose(_ person: String?) {
        ask.person = person
        ask.giveTo = nil
    }

    private func whoGoesSection(_ person: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(text("contactsTasks.planWhoGoes"))
            WrappingRows(spacing: 8) {
                TaskChoiceChip(title: name(person), selected: going == person) { ask.giveTo = nil }
                ForEach(opened.people.filter { $0.id != person }) { other in
                    TaskChoiceChip(title: name(other.id), selected: going == other.id) { ask.giveTo = other.id }
                }
            }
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
                VStack(spacing: 8) {
                    ForEach(Array(move.visits.enumerated()), id: \.offset) { _, visit in card(visit) }
                }
            }
        } else {
            ListSkeleton(rows: bookings.count, inset: 0)
        }
    }

    private func card(_ visit: MovedVisit) -> some View {
        let time = TimestampFormat.clockRange(
            wallClockDate(visit.start), wallClockDate(visit.end), locale: appLocale, timeZone: .gmt
        )
        return VStack(alignment: .leading, spacing: 2) {
            Text("\(shortDay(visit.date)), \(time)")
                .font(.golos(13))
                .monospacedDigit()
            Text(visit.title)
                .font(.golos(15, weight: .medium))
            if opened.people.count > 1, !visit.assignee_ids.isEmpty {
                Text(visit.assignee_ids.map(name).joined(separator: ", "))
                    .font(.golos(13))
            }
            if let warning = visit.warning?.text(locale: appLocale) { PlannerWarningRow(text: warning) }
        }
        .foregroundStyle(BrandColor.ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    // MARK: - Loading and saving

    private func load() async {
        let asked = ask
        failure = nil
        do {
            let fresh = try await loadMove(asked)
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
        onMove(move.change(textsCustomers: textsCustomers), message(move))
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
