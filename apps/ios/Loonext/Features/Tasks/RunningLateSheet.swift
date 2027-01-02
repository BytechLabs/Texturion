import SwiftUI

/// Who is late. Of several, all have the same visits.
struct LatePeople: Identifiable, Equatable {
    let ids: [String]
    var id: String { ids.joined(separator: ",") }
}

/// The same for somebody about themselves, from the page they are on: the visit's or the conversation's.
struct RunLateSheet: View {
    let graph: AppGraph
    let companyId: String
    let meUserId: String
    let nameOf: @MainActor (String) -> String?
    let today: String
    let onChanged: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        RunningLateSheet(people: [meUserId], meUserId: meUserId, nameOf: nameOf, load: load) { change, message in
            pushBack(change, message: message, locale: appLocale)
            dismiss()
        }
    }

    private func load(_ person: String, _ minutes: Int) async throws -> DayMove {
        try await graph.api.get(
            "/v1/planner/late", query: RunningLateSheet.query(person: person, minutes: minutes), companyId: companyId,
            useOfflineFallback: false
        )
    }

    private func save(_ change: BookingChange) async throws -> SavedBookings {
        try await graph.api.put(
            "/v1/planner/bookings",
            body: BookingsRequest(day: PlannerClock.monday(of: today), change: change),
            companyId: companyId
        )
    }

    private func pushBack(_ change: BookingChange, message: String, locale: String?) {
        Task {
            do {
                let saved = try await save(change)
                let tasks = saved.tasks(of: change)
                tell(saved, tasks: tasks, done: Toast.undoable(
                    id: AppRouter.newNoticeId(), text: saved.news(message, locale: locale), locale: locale
                ) {
                    Task {
                        do {
                            tell(try await save(saved.undo), tasks: tasks)
                        } catch {
                            AppRouter.shared.say(error.userMessage)
                        }
                    }
                })
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
        }
    }

    private func tell(_ saved: SavedBookings, tasks: [String], done: ThreadNotice? = nil) {
        onChanged()
        AskToText.shared.changed(tasks: tasks, offers: saved.offers, done: done, api: graph.api, companyId: companyId)
    }
}

/// Pushes what somebody still has today back, shows the new times first, and then offers to text the customers (D313).
struct RunningLateSheet: View {
    let people: [String]
    let meUserId: String
    let nameOf: @MainActor (String) -> String?
    let load: @MainActor (_ person: String, _ minutes: Int) async throws -> DayMove
    /// Also gets what to say once it is saved.
    let onMove: @MainActor (BookingChange, String) -> Void

    static let delays = [30, 60, 120]

    @State private var minutes = delays[0]
    @State private var answered: Int?
    @State private var move: DayMove?
    @State private var failure: String?
    @State private var attempt = 0

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    /// What the server is asked for, for these people.
    static func query(person: String, minutes: Int) -> [String: String?] {
        ["person": person, "by": String(minutes)]
    }

    private var ready: Bool {
        guard let move, failure == nil else { return false }
        return answered == minutes && !move.save.isEmpty
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    // Between "Cancel" and the button it would be cut off.
                    VStack(alignment: .leading, spacing: 4) {
                        Text(text("contactsTasks.planLate"))
                            .font(.golos(20, weight: .semibold))
                            .accessibilityAddTraits(.isHeader)
                        if people != [meUserId] {
                            Text(people.map(name).joined(separator: ", ")).font(.golos(16))
                        }
                    }
                    .foregroundStyle(BrandColor.ink)
                    SegmentedControl(
                        options: Self.delays.map { SegmentedOption($0, title: delay($0)) },
                        selection: $minutes,
                        label: text("contactsTasks.planLateBy")
                    )
                    visits
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }
                }
                SheetMainAction {
                    Button(text("contactsTasks.planLateMove"), action: save).disabled(!ready)
                }
            }
        }
        .task(id: LateAttempt(minutes: minutes, number: attempt)) { await ask() }
        .presentationDetents([.large])
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func name(_ id: String) -> String { nameOf(id) ?? text("contactsTasks.teammate") }

    private func delay(_ minutes: Int) -> String {
        switch minutes {
        case ..<60: text("contactsTasks.planLateMinutes", ["count": String(minutes)])
        case 60: text("contactsTasks.planLateHour")
        default: text("contactsTasks.planLateHours", ["count": String(minutes / 60)])
        }
    }

    @ViewBuilder
    private var visits: some View {
        if let failure {
            LoadError(message: failure, variant: .inline) { attempt += 1 }
        } else if let move {
            if move.visits.isEmpty {
                Text(text("contactsTasks.planLateNone"))
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.muted600)
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(move.visits.enumerated()), id: \.offset) { _, visit in
                        MovedVisitCard(visit: visit, names: names(on: visit))
                    }
                }
            }
        } else {
            ListSkeleton(rows: 2, inset: 0)
        }
    }

    /// Nobody is named on a visit when only those who are late go to it.
    private func names(on visit: MovedVisit) -> [String] {
        visit.assignee_ids.allSatisfy(people.contains) ? [] : visit.assignee_ids.map(name)
    }

    private func ask() async {
        let asked = minutes
        failure = nil
        do {
            let fresh = try await load(people[0], asked)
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
        var change = move.change
        change.late = true
        let saved = move.visits.count == 1 ? "contactsTasks.planLateSavedOne" : "contactsTasks.planLateSavedMany"
        onMove(change, text(saved, ["count": String(move.visits.count)]))
    }
}

private struct LateAttempt: Equatable {
    let minutes: Int
    let number: Int
}
