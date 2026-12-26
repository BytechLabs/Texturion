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
            VStack(alignment: .leading, spacing: 18) {
                ForEach(days(of: filled), id: \.self) { day in
                    VStack(alignment: .leading, spacing: 8) {
                        PlannerSheetHeading(title: dayName(day))
                        ForEach(filled.visits.filter { $0.date == day }, id: \.task_id) { row($0) }
                    }
                }
                noRoom(filled)
            }
        } else {
            ListSkeleton(rows: min(week.toBook.count, 6), inset: 0)
        }
    }

    private func days(of filled: FilledWeek) -> [String] { Set(filled.visits.map(\.date)).sorted() }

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

    private func row(_ visit: MovedVisit) -> some View {
        let isBooked = !skipped.contains(visit.task_id)
        return Button { toggle(visit.task_id) } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(visit.title)
                        .font(.golos(15, weight: .medium))
                    Text(when(visit))
                        .font(.golos(13))
                        .monospacedDigit()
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

    /// The time and who goes, as in "8 – 10 AM, Dana".
    private func when(_ visit: MovedVisit) -> String {
        let time = TimestampFormat.clockRange(
            wallClockDate(visit.start), wallClockDate(visit.end), locale: appLocale, timeZone: .gmt
        )
        return ([time] + (week.people.count > 1 ? visit.assignee_ids.map(name) : [])).joined(separator: ", ")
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
        onBook(
            booked.change(textsCustomers: textsCustomers),
            counted("contactsTasks.planBookedAllOne", "contactsTasks.planBookedAllMany", count)
        )
    }
}

private struct FillAsk: Equatable {
    /// Nil until somebody is chosen.
    var people: [String]?
    var attempt = 0
}
