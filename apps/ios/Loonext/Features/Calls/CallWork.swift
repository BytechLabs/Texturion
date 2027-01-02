import SwiftUI

/// What is read about whoever is on the line, all before any of it is shown.
struct CallFacts: Sendable {
    let members: [Member]
    let tasks: [TaskItem]
    var offers: [VisitOffer] = []

    static func read(_ api: ApiClient, companyId: String, conversationId: String) async -> CallFacts? {
        let repo = MessagingRepository(api: api)
        async let members = repo.members(companyId: companyId).data
        async let tasks = repo.conversationTasks(companyId: companyId, conversationId: conversationId).data
        async let offers = VisitOffersApi(api: api, companyId: companyId).offers(conversationId: conversationId)
        guard let (people, work, times) = try? await (members, tasks, offers) else { return nil }
        return CallFacts(members: people, tasks: work, offers: times)
    }
}

/// The work that is open for whoever is on the line, as the line under their name in the
/// conversation would say it (D366).
///
/// Mirrors `apps/web/src/components/calls/call-work.tsx`.
struct CallWorkLine: Equatable {
    let taskId: String
    /// "Booked today 1 PM, Sam", or the task's name while it has no day.
    let words: String
    let detail: String
    let isLate: Bool
    /// Somebody is going there.
    let isVisit: Bool
    /// More is open than this one.
    let hasMore: Bool

    /// Nil when nothing is open.
    init?(_ facts: CallFacts, me: String, clock: TaskClock, locale: String?) {
        let groups = groupTasks(facts.tasks.filter { !$0.done }, clock: clock)
        let open = groups.flatMap { group in group.rows.map { (row: $0, group: group.group) } }
        let offers = facts.offers.byTask
        let lead = conversationLead(
            LeadFacts(
                now: isoTimestamp(clock.now),
                seen_until: nil,
                payments: [],
                quotes: [],
                tasks: open.map {
                    LeadTask(id: $0.row.id, today: $0.group == .today, today_at: nil, overdue: $0.group == .overdue)
                },
                note: nil,
                offers: facts.offers.map { LeadOffer(task_id: $0.task_id, picked: $0.picked != nil) }
            )
        )
        guard let lead, let first = open.first(where: { $0.row.id == lead.id }) else { return nil }
        let task = first.row.task
        let crew = crewNames(
            task, names: memberNames(facts.members, locale: locale), me: me, locale: locale
        )
        let work = WorkTask(
            task, when: first.row.when, isLate: first.group == .overdue, offer: offers[task.id], crew: crew,
            clock: clock, locale: locale
        )
        let more = open.count - 1
        // A long name gives way, so that how many more there are is never cut off.
        let name = TaskName.shortened(task.title)
        let title = more > 0
            ? AppStrings.translate(locale, "thread.leadAndMore", ["what": name, "count": String(more)])
            : name
        taskId = task.id
        words = work.day.isEmpty ? title : work.line
        detail = work.day.isEmpty ? (crew ?? "").capitalizedFirst : title
        isLate = work.isLate
        isVisit = offers[task.id] == nil && first.row.when?.booked == true
        hasMore = more > 0
    }
}

/// That line, and a way to note what they ask for now.
struct CallWorkCard: View {
    let line: CallWorkLine?
    /// They may write down what the customer asks for.
    let offersTask: Bool
    let onNewTask: @MainActor () -> Void
    let onOpen: @MainActor (CallWorkLine) -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        VStack(spacing: 0) {
            if let line {
                Button { onOpen(line) } label: { words(line) }
                    .buttonStyle(.plain)
                if offersTask { Divider().padding(.horizontal, 16) }
            }
            if offersTask {
                Button(action: onNewTask) { newTask }
                    .buttonStyle(.plain)
            }
        }
        .foregroundStyle(BrandColor.ink)
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    private func words(_ line: CallWorkLine) -> some View {
        HStack(spacing: 10) {
            // "Booked" and "Due" are told apart before they are read.
            if line.isVisit {
                Image(systemName: "calendar")
                    .font(.scaled(IconSize.standard, weight: .medium))
                    .foregroundStyle(line.isLate ? BrandColor.overdueAmber : BrandColor.muted600)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(line.words)
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(line.isLate ? BrandColor.overdueAmber : BrandColor.ink)
                    .lineLimit(textSize.isAccessibilitySize ? 5 : 3)
                if !line.detail.isEmpty {
                    Text(line.detail)
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            RowChevron()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
    }

    private var newTask: some View {
        HStack(spacing: 10) {
            Image(systemName: "text.badge.plus")
                .font(.scaled(IconSize.standard, weight: .medium))
                .foregroundStyle(BrandColor.muted600)
                .accessibilityHidden(true)
            Text(AppStrings.translate(appLocale, "thread.newTask"))
                .font(.golos(15, weight: .medium))
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .frame(minHeight: 48)
        .contentShape(Rectangle())
    }
}

#if DEBUG
/// What a pictured caller has open.
enum PicturedWork { case visit, more, late, nothing }

extension CallFacts {
    static func fixture(_ pictured: PicturedWork, zone: TimeZone = .current) -> CallFacts {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let today = calendar.startOfDay(for: Date())
        func at(_ day: Int, _ hour: Int) -> String {
            let date = calendar.date(byAdding: .day, value: day, to: today) ?? today
            return isoTimestamp(calendar.date(byAdding: .hour, value: hour, to: date) ?? date)
        }
        let visit = task("1", "Replace faucet", ["scheduled_at": at(1, 13), "scheduled_end": at(1, 15), "assignee_ids": ["user-2"]])
        let late = task("1", "Replace faucet", ["due_at": at(-3, 9), "assignee_ids": ["user-2"]])
        let quote = task("2", "Boiler service", [:])
        let tasks: [TaskItem?]
        switch pictured {
        case .visit: tasks = [visit]
        case .more: tasks = [quote, visit]
        case .late: tasks = [late]
        case .nothing: tasks = []
        }
        return CallFacts(members: [member("1", "Alex Morgan"), member("2", "Sam Ortiz")].compactMap { $0 }, tasks: tasks.compactMap { $0 })
    }

    private static func task(_ id: String, _ title: String, _ more: [String: Any]) -> TaskItem? {
        let written = "2026-12-01T00:00:00Z"
        let row: [String: Any] = [
            "id": id, "company_id": "co-preview", "title": title, "description": "", "done": false, "status": "open",
            "created_by_user_id": "user-1", "created_at": written, "updated_at": written,
        ]
        return read(row.merging(more) { $1 })
    }

    private static func member(_ id: String, _ name: String) -> Member? {
        read([
            "id": id, "user_id": "user-\(id)", "role": "owner", "display_name": name,
            "created_at": "2026-12-01T00:00:00Z",
        ])
    }

    private static func read<Row: Decodable>(_ row: [String: Any]) -> Row? {
        guard let data = try? JSONSerialization.data(withJSONObject: row) else { return nil }
        return try? JSONDecoder().decode(Row.self, from: data)
    }
}
#endif
