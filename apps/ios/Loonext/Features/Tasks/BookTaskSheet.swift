import SwiftUI

/// Books a task over the page it was found on, so the customer is still there afterwards.
/// A booking that can't be saved leaves the sheet as it was.
struct BookTaskSheet: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    let taskId: String
    let onOpenTask: @MainActor (String) -> Void
    /// What was booked, in words, and how to take it back.
    let onSaved: @MainActor (_ news: String, _ undo: @escaping @MainActor () async throws -> Void) -> Void

    @State private var week: PlannerWeek?
    @State private var failure: String?
    @State private var attempt = 0
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    private var monday: String {
        let calendar = workspaceCalendar(timeZoneId: me.company?.timezone, base: Calendar(identifier: .gregorian))
        return PlannerClock.monday(of: taskDateKey(Date(), calendar: calendar))
    }

    var body: some View {
        VStack(spacing: 0) {
            if let week {
                BookingSheet(
                    week: week,
                    start: BookingStart(taskId: taskId),
                    loadWeek: loadWeek,
                    onBook: { choice, days in await book(choice, in: days) },
                    // Nothing is booked yet, so there is nothing to take off.
                    onRemove: { _, _ in },
                    onOpenTask: openTask
                )
            } else if let failure {
                LoadError(message: failure, variant: .card) { attempt += 1 }
                    .padding(18)
            } else {
                ListSkeleton(avatar: true, inset: 18)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(BrandColor.canvas.ignoresSafeArea())
        .task(id: attempt) { await load() }
    }

    private func loadWeek(_ day: String) async throws -> PlannerWeek {
        try await graph.api.get(
            "/v1/planner", query: PlannerWeek.query(day: day, task: taskId), companyId: companyId
        )
    }

    private func load() async {
        failure = nil
        do {
            week = try await loadWeek(monday)
        } catch {
            if !Task.isCancelled { failure = error.userMessage }
        }
    }

    private func book(_ choice: BookingChoice, in days: PlannerWeek) async -> String? {
        do {
            let saved = try await save(days.change(for: choice, editing: []))
            onSaved(saved.news(days.bookedMessage(choice, locale: appLocale), locale: appLocale)) {
                _ = try await save(saved.undo)
            }
            dismiss()
            return nil
        } catch {
            return error.userMessage
        }
    }

    private func save(_ change: BookingChange) async throws -> SavedBookings {
        try await graph.api.put(
            "/v1/planner/bookings",
            body: BookingsRequest(day: monday, task: taskId, change: change),
            companyId: companyId
        )
    }

    private func openTask(_ taskId: String) {
        dismiss()
        onOpenTask(taskId)
    }
}
