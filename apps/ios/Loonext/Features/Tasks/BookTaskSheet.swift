import SwiftUI

/// Books a task, or changes its visit, over the page it was found on. So the customer is
/// still there afterwards. What can't be saved leaves the sheet as it was.
struct BookTaskSheet: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    let taskId: String
    /// The visit to change. Without one, the task is booked.
    var visit: VisitAhead?
    /// The last visit of a job that needs another day.
    var after: VisitAhead?
    /// Nil on the task's own page, which is right behind this.
    var onOpenTask: (@MainActor (String) -> Void)?
    /// What was booked, in words, and how to take it back.
    let onSaved: @MainActor (_ news: String, _ undo: @escaping @MainActor () async throws -> Void) -> Void
    /// The customer was asked to pick a time instead.
    let onOffered: @MainActor (_ news: String) -> Void

    @State private var week: PlannerWeek?
    /// What this opened on, as it was then. The page behind can learn of another visit meanwhile.
    @State private var start: BookingStart?
    @State private var failure: String?
    @State private var attempt = 0
    /// Saved, with a text on its way that says so. It is shown first, since it would cover Undo.
    @State private var correction: BookingCorrectionNotice?
    @State private var tellWhenClosed: (@MainActor () -> Void)?
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    private var clock: TaskClock { TaskClock(in: workspaceCalendar(timeZoneId: me.company?.timezone).timeZone) }
    private var monday: String { week?.days.first ?? PlannerClock.monday(of: (visit ?? after)?.when.day ?? clock.today) }

    var body: some View {
        VStack(spacing: 0) {
            if let correction {
                BookingCorrectionSheet(
                    repository: MessagingRepository(api: graph.api), companyId: companyId, notice: correction
                )
            } else if let week {
                sheet(week)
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
        .onDisappear { tellWhenClosed?() }
    }

    private func sheet(_ week: PlannerWeek) -> some View {
        BookingSheet(
            week: week,
            start: start ?? BookingStart(taskId: taskId),
            loadWeek: loadWeek,
            onBook: book,
            onRemove: remove,
            onOpenTask: onOpenTask == nil ? nil : openTask,
            offers: VisitOffersApi(api: graph.api, companyId: companyId),
            onOffered: { news in tellWhenClosed = { onOffered(news) } }
        )
    }

    private func loadWeek(_ day: String) async throws -> PlannerWeek {
        try await graph.api.get(
            "/v1/planner", query: PlannerWeek.query(day: day, task: taskId), companyId: companyId
        )
    }

    private func load() async {
        failure = nil
        do {
            let loaded = try await loadWeek(monday)
            start = BookingStart(
                taskId: taskId, booking: booking(of: visit, in: loaded), after: booking(of: after, in: loaded)
            )
            week = loaded
        } catch {
            if !Task.isCancelled { failure = error.userMessage }
        }
    }

    /// Its id counts where that is known: two people can start at the same time and finish at another.
    private func booking(of visit: VisitAhead?, in week: PlannerWeek) -> PlannerBooking? {
        guard let visit, let at = visit.when.at else { return nil }
        return week.booking(visit.id, of: taskId, at: at, clock: clock)
    }

    private func book(_ choice: BookingChoice, in days: PlannerWeek) async -> String? {
        let editing = start?.booking
        return await finish(
            days.change(for: choice, editing: editing.map(days.visit) ?? []),
            message: days.bookedMessage(choice, was: editing, locale: appLocale)
        )
    }

    private func remove(_ bookings: [PlannerBooking], later: Bool) async -> String? {
        await finish(
            .removing(bookings, later: later),
            message: AppStrings.translate(appLocale, "contactsTasks.planRemoved")
        )
    }

    /// Returns what went wrong, if anything.
    private func finish(_ change: BookingChange, message: String) async -> String? {
        do {
            let saved = try await save(change)
            tellWhenClosed = {
                onSaved(saved.news(message, locale: appLocale)) { _ = try await save(saved.undo) }
            }
            if let text = saved.correction { correction = text } else { dismiss() }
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
        onOpenTask?(taskId)
    }
}
