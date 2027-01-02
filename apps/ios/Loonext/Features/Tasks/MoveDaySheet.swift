import SwiftUI

/// Moves everything on one day, or gives one person's day to somebody else. Shows where each visit
/// lands before anything is saved. Any of them can stay, or go somewhere else than the rest.
/// Somebody who is off that day has theirs go to whoever is free.
struct MoveDaySheet: View {
    let opened: PlannerWeek
    let date: String
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    let loadMove: @MainActor (DayMoveAsk) async throws -> DayMove
    /// Also gets what to say once it is saved.
    let onMove: @MainActor (BookingChange, String) -> Void

    /// Everybody on a visit together, in the order of the day. It stays the same whatever is pressed.
    private let crews: [[PlannerBooking]]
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
    /// What somebody chose instead for a visit, by its first booking.
    @State var chosen: [String: ChosenVisit] = [:]
    @State private var changing: BookingStart?
    /// The visit that was changed last.
    @State private var changed: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        week: PlannerWeek,
        date: String,
        people: [String] = [],
        keep: [String] = [],
        chosen: [String: ChosenVisit] = [:],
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
        crews = bookings.map(week.visit).reduce(into: []) { crews, crew in
            if !crews.contains(where: { $0[0].id == crew[0].id }) { crews.append(crew) }
        }.sorted { $0[0].start < $1[0].start }
        self.onIt = onIt
        self.isOnePerson = isOnePerson
        self.people = people
        let mover = isOnePerson ? onIt[0].id : nil
        _ask = State(initialValue: DayMoveAsk(
            from: date, person: mover, isShared: week.needsCover(mover, on: date), keep: keep
        ))
        _chosen = State(initialValue: chosen)
    }

    private var going: String? { ask.isShared ? nil : ask.giveTo ?? ask.person }
    private var ready: Bool {
        guard let move, failure == nil, answered == ask else { return false }
        let change = day.change(move)
        return !change.save.isEmpty || !change.remove.isEmpty
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        if !people.isEmpty { whoseAndWhen }
                        whoSection
                        BookingDays(
                            opened: opened,
                            more: $more,
                            loadWeek: loadWeek,
                            people: going.map { [$0] } ?? (ask.isShared ? opened.people : onIt).map(\.id),
                            dates: (ask.to ?? move?.to).map { [$0] } ?? [],
                            isOpen: canGoOn
                        ) { ask.to = $0 }
                        visits
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(18)
                }
                .onChange(of: changed) { _, visit in
                    if let visit { withAnimation { proxy.scrollTo(visit, anchor: .center) } }
                }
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
        .sheet(item: $changing) { start in form(start) }
        .task(id: MoveAttempt(ask: ask, number: attempt)) { await load() }
        .presentationDetents([.large])
    }

    /// One without room for any of the visits can't be pressed.
    private func canGoOn(_ day: String) -> Bool {
        if day < opened.today || (day == date && ask.giveTo == nil && !ask.isShared) { return false }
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
        guard let giveTo = ask.giveTo else { return text("contactsTasks.planMove") }
        return givesAll(to: giveTo) ? text("contactsTasks.planGiveTo", ["name": name(giveTo)]) : text("common.save")
    }

    /// Nobody gave one of them to somebody else again.
    private func givesAll(to person: String) -> Bool {
        day.moving.allSatisfy { chosen[$0.crew[0].id] == nil || $0.visit.assignee_ids.contains(person) }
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
        ask.isShared = opened.needsCover(person, on: date)
        // Nothing chosen so far is about somebody else's visits.
        ask.keep = []
        chosen = [:]
    }

    private func whoGoesField(_ person: String) -> some View {
        let others = opened.people.map(\.id).filter { $0 != person }
        let anybody = SelectOption<String?>(nil, title: text("contactsTasks.planWhoeverIsFree"))
        return field("contactsTasks.planWhoGoes") {
            SelectField(
                options: [SelectOption<String?>(person, title: name(person)), anybody]
                    + others.map { SelectOption<String?>($0, title: name($0)) },
                selected: going,
                label: text("contactsTasks.planWhoGoes"),
                fillsWidth: true
            ) { id in
                ask.giveTo = id == person ? nil : id
                ask.isShared = id == nil
                chosen = [:]
            }
        }
    }

    // MARK: - Where the visits land

    @ViewBuilder
    private var visits: some View {
        if let failure {
            LoadError(message: failure, variant: .inline) { attempt += 1 }
        } else if move != nil {
            let rows = self.rows
            if rows.isEmpty {
                Text(text("contactsTasks.planMoveNone"))
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.muted600)
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(rows, id: \.[0].id) { crew in row(crew, isAlone: rows.count == 1) }
                }
            }
        } else {
            ListSkeleton(rows: crews.count, inset: 0)
        }
    }

    /// The visits of whoever was chosen.
    private var theirs: [[PlannerBooking]] {
        let whose = ask.person.map { [$0] } ?? people
        if whose.isEmpty { return crews }
        return crews.filter { crew in crew.contains { whose.contains($0.assignee_id ?? "") } }
    }

    /// Its visits with what was pressed so far.
    private var day: DayBeingMoved {
        DayBeingMoved(week: opened, crews: theirs, keep: ask.keep, chosen: chosen, move: move)
    }

    /// What is still being worked out keeps its place, and a visit that is over by now has none.
    private var rows: [[PlannerBooking]] {
        let day = self.day
        return theirs.filter { day.place($0) != nil || day.isKept($0) || answered != ask }
    }

    /// The day marked above isn't said again. A visit it has no room for goes to another, maybe past the days shown.
    private func isElsewhere(_ visit: MovedVisit) -> Bool {
        visit.date != (ask.to ?? move?.to) || !opened.days.contains(visit.date)
    }

    private func row(_ crew: [PlannerBooking], isAlone: Bool) -> some View {
        let day = self.day
        let visit = day.place(crew)
        let title = visit?.title ?? opened.task(crew[0].task_id)?.title ?? ""
        let stays = day.isKept(crew)
        var onToggle: (@MainActor () -> Void)?
        if !isAlone { onToggle = { toggle(crew[0].id) } }
        return VisitRow(title: title, isOn: !stays, onToggle: onToggle, onOpen: { change(crew) }) {
            if let visit, !stays {
                WhereItLands(
                    visit: day.warned(visit, crew), names: names(on: visit.assignee_ids),
                    repeats: opened.task(visit.task_id)?.repeats == true, day: isElsewhere(visit) ? shortDay(visit.date) : nil,
                    isShared: ask.isShared
                )
            } else {
                Text(title)
                    .font(.golos(15, weight: .medium))
                Text(stays ? staying(crew) : time(crew[0]))
                    .font(.golos(13))
                    .monospacedDigit()
            }
        }
        .id(crew[0].id)
    }

    private func time(_ booking: PlannerBooking) -> String {
        TimestampFormat.clockRange(
            wallClockDate(booking.start), wallClockDate(booking.end), locale: appLocale, timeZone: .gmt
        )
    }

    /// "Stays 10 AM – 12 PM, Sam".
    private func staying(_ crew: [PlannerBooking]) -> String {
        let stays = text("contactsTasks.planStays", ["when": time(crew[0])])
        return ([stays] + names(on: crew.compactMap(\.assignee_id))).joined(separator: ", ")
    }

    /// Nobody is named on a visit when only those chosen above go to it. A line ends between two
    /// names and not inside one.
    private func names(on ids: [String]) -> [String] {
        let known = going.map { [$0] } ?? people
        if opened.people.count == 1 || (!ask.isShared && ids.allSatisfy(known.contains)) { return [] }
        return ids.map { name($0).replacingOccurrences(of: " ", with: "\u{00A0}") }
    }

    private func toggle(_ id: String) {
        if let index = ask.keep.firstIndex(of: id) { ask.keep.remove(at: index) } else { ask.keep.append(id) }
    }

    // MARK: - Another place for one visit

    private func change(_ crew: [PlannerBooking]) {
        let booking = crew[0]
        let visit = day.isKept(crew) ? nil : day.place(crew)
        let times = BookingTimes(start: visit?.start ?? booking.start, end: visit?.end ?? booking.end)
        changed = nil
        changing = BookingStart(
            taskId: booking.task_id, assigneeIds: visit?.assignee_ids ?? crew.compactMap(\.assignee_id), booking: booking,
            planned: PlannedTime(dates: [visit?.date ?? booking.date], times: times, warning: visit?.warning)
        )
    }

    @ViewBuilder
    private func form(_ start: BookingStart) -> some View {
        if let booking = start.booking {
            let crew = opened.visit(of: booking)
            BookingSheet(
                week: day.without(crew, in: opened), start: start, loadWeek: loadWeek,
                onBook: { choice, looked in choose(choice, looked, for: crew) },
                onRemove: { _, _ in nil }, onOpenTask: nil, offers: nil, besides: day.besides(crew)
            )
        }
    }

    private func choose(_ choice: BookingChoice, _ looked: PlannerWeek, for crew: [PlannerBooking]) -> String? {
        let booking = crew[0]
        // Put back where it is, it stays.
        let isThere = choice.dates == [date] && choice.times == BookingTimes(start: booking.start, end: booking.end)
            && Set(choice.assigneeIds) == Set(crew.compactMap(\.assignee_id))
        if !isThere { chosen[booking.id] = ChosenVisit(choice: choice, looked: looked) }
        if isThere != day.isKept(crew) { toggle(booking.id) }
        changed = booking.id
        changing = nil
        return nil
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
        onMove(day.change(move), message(move))
    }

    private func message(_ move: DayMove) -> String {
        if ask.isShared { return text("common.saved") }
        if let giveTo = ask.giveTo {
            return givesAll(to: giveTo) ? text("contactsTasks.planGiven", ["name": name(giveTo)]) : text("common.saved")
        }
        let days = day.moving.map(\.visit.date)
        let first = days.min() ?? move.to
        let last = days.max() ?? move.to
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

/// One visit of a list that can only be read.
struct MovedVisitCard: View {
    let visit: MovedVisit
    let names: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: 2) { WhereItLands(visit: visit, names: names) }
            .foregroundStyle(BrandColor.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .accessibilityElement(children: .combine)
    }
}

/// Where one visit lands, before it is saved: the new time, and the one it had when that has to change.
struct WhereItLands: View {
    let visit: MovedVisit
    let names: [String]
    var repeats = false
    /// Said where the day isn't plain.
    var day: String? = nil
    /// Somebody else goes, so the names are what is new. The time is too only when it changed.
    var isShared = false

    @Environment(\.appLocale) private var appLocale

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func range(_ start: String, _ end: String) -> String {
        TimestampFormat.clockRange(wallClockDate(start), wallClockDate(end), locale: appLocale, timeZone: .gmt)
    }

    @ViewBuilder
    var body: some View {
        Text(visit.title)
            .font(.golos(15, weight: .medium))
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) { times }
            VStack(alignment: .leading, spacing: 2) { times }
        }
        if visit.was != nil, !names.isEmpty {
            Text(names.joined(separator: ", "))
                .font(.golos(13, weight: isShared ? .semibold : .regular))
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

    @ViewBuilder
    private var times: some View {
        let who = visit.was == nil ? names.joined(separator: ", ") : ""
        let isMoved = visit.was != nil || day != nil
        let when = [day?.capitalizedFirst, range(visit.start, visit.end)].compactMap { $0 }.joined(separator: ", ")
        HStack(spacing: 5) {
            (Text(when).font(.golos(13, weight: isMoved || !isShared ? .semibold : .regular))
                + Text(who.isEmpty ? "" : ", ").font(.golos(13))
                + Text(who).font(.golos(13, weight: isShared ? .semibold : .regular)))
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
            Image(systemName: "exclamationmark.triangle")
                .font(.scaled(IconSize.small))
                .foregroundStyle(BrandColor.overdueAmber)
                .accessibilityHidden(true)
            Text(text)
                .font(.golos(13))
                .multilineTextAlignment(.leading)
        }
    }
}
