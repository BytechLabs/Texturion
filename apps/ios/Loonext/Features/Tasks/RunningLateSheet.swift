import SwiftUI

/// Who is late. Of several, all have the same visits.
struct LatePeople: Identifiable, Equatable {
    let ids: [String]
    var id: String { ids.joined(separator: ",") }
}

/// Pushes what somebody still has today back, shows the new times first, and tells the customers (D309).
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
    @State private var textsCustomers = true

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
                    if people != [meUserId] {
                        Text(people.map(name).joined(separator: ", "))
                            .font(.golos(16, weight: .semibold))
                            .foregroundStyle(BrandColor.ink)
                    }
                    SegmentedControl(
                        options: Self.delays.map { SegmentedOption($0, title: delay($0)) },
                        selection: $minutes,
                        label: text("contactsTasks.planLateBy")
                    )
                    if let move, !move.texts.isEmpty {
                        Toggle(text("contactsTasks.planLateText"), isOn: $textsCustomers)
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
            .navigationTitle(text("contactsTasks.planLate"))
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
                    if let untold = move.untold, !untold.isEmpty {
                        PlannerWarningRow(text: text("contactsTasks.planLateUntold", ["names": untold.joined(separator: ", ")]))
                            .foregroundStyle(BrandColor.ink)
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
        var change = move.change(textsCustomers: textsCustomers)
        if textsCustomers { change.late = true }
        var news = [counted(move.visits.count, "contactsTasks.planLateSavedOne", "contactsTasks.planLateSavedMany")]
        if textsCustomers, !move.texts.isEmpty {
            news.append(counted(move.texts.count, "contactsTasks.planLateTextOne", "contactsTasks.planLateTextMany"))
        }
        onMove(change, news.joined(separator: " "))
    }

    private func counted(_ count: Int, _ one: String, _ many: String) -> String {
        text(count == 1 ? one : many, ["count": String(count)])
    }
}

private struct LateAttempt: Equatable {
    let minutes: Int
    let number: Int
}
