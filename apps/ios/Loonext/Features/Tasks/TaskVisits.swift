import SwiftUI

/// A visit still to come: the booking to change, when it starts and who goes.
struct VisitAhead: Equatable, Sendable {
    /// Nil for a visit known only by its time.
    let id: String?
    let when: TaskWhen
    let crew: [AssigneeFace]

    /// "Ben and you", or that nobody is going yet.
    func crewText(meUserId: String, locale: String?) -> String {
        guard !crew.isEmpty else {
            let nobody = AppStrings.translate(locale, "contactsTasks.planNobody")
            return nobody.prefix(1).lowercased() + nobody.dropFirst()
        }
        let names = crew.map { person in
            if person.id == meUserId { return AppStrings.translate(locale, "thread.you") }
            let name = person.name ?? ""
            return name.isBlank ? AppStrings.translate(locale, "contactsTasks.teammate") : name
        }
        return listed(names, locale: locale)
    }
}

extension [VisitAhead] {
    /// With more visits than this, only `shownAtFirst` of them show until the rest are asked for.
    static let mostShown = 4
    static let shownAtFirst = 3

    /// Whether a visit has to say who goes: it isn't everybody on the task every time, or it is nobody.
    func crewsDiffer(from people: [AssigneeFace]) -> Bool {
        let everybody = Set(people.map(\.id))
        return contains { $0.crew.isEmpty || Set($0.crew.map(\.id)) != everybody }
    }

    /// Whether everybody on the task is named by a visit that shows from the start.
    func nameEverybody(of people: [AssigneeFace]) -> Bool {
        count <= Self.mostShown && people.allSatisfy { person in
            contains { visit in visit.crew.contains { $0.id == person.id } }
        }
    }

    /// The ones that show under the next visit before the rest are asked for. The first one
    /// nobody is going to never waits behind the rest.
    func shownLater(namesCrews: Bool) -> [VisitAhead] {
        let later = Array(dropFirst())
        guard count > Self.mostShown else { return later }
        let soon = Array(later.prefix(Self.shownAtFirst - 1))
        guard namesCrews, !(prefix(1) + soon).contains(where: \.crew.isEmpty),
              let missing = later.first(where: \.crew.isEmpty)
        else { return soon }
        return soon + [missing]
    }
}

/// The visits after the next one, each a line that opens it. A long job stays short until the rest is asked for.
struct LaterVisits: View {
    /// The next one too, which is shown above these.
    let visits: [VisitAhead]
    /// Each names who goes, or says that nobody does. Off while everybody on the task goes every time.
    let namesCrews: Bool
    let meUserId: String
    let clock: TaskClock
    /// Nil for somebody who can only read.
    let onOpen: (@MainActor (VisitAhead?) -> Void)?

    @State private var showsAll = false
    @Environment(\.appLocale) private var appLocale

    private var shown: [VisitAhead] {
        showsAll ? Array(visits.dropFirst()) : visits.shownLater(namesCrews: namesCrews)
    }

    var body: some View {
        ForEach(shown, id: \.id) { visit in
            line(visit)
        }
        let hidden = visits.count - 1 - shown.count
        if hidden > 0 {
            Button { showsAll = true } label: {
                TaskRow(icon: nil) {
                    Text(AppStrings.translate(
                        appLocale, "contactsTasks.showCount", ["count": String(hidden)]
                    ))
                    .foregroundStyle(BrandColor.muted600)
                }
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder
    private func line(_ visit: VisitAhead) -> some View {
        let missing = namesCrews && visit.crew.isEmpty
        let row = TaskRow(icon: nil) {
            Text(words(visit)).foregroundStyle(missing ? LeadTone.late.ink : BrandColor.ink)
        }
        TaskRowWithActions(isLate: missing) {
            if let onOpen {
                Button { onOpen(visit) } label: { row }
                    .buttonStyle(.plain)
            } else {
                row
            }
        } actions: {}
    }

    private func words(_ visit: VisitAhead) -> String {
        let day = formatWhen(visit.when, clock: clock, underHeading: false, locale: appLocale).capitalizedFirst
        return namesCrews ? day + ", " + visit.crewText(meUserId: meUserId, locale: appLocale) : day
    }
}
