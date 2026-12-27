import SwiftUI

/// Visits whose calendar event somebody changed, for the crew to decide on.
@MainActor
@Observable
final class ScheduleDecisions {
    let companyId: String

    private(set) var loadFailed = false
    /// The one being answered, so the rest wait.
    private(set) var pendingId: String?
    private(set) var failedId: String?

    private let api: ForYouApi
    private let onChanged: @MainActor () -> Void
    private var rows: [ScheduleDecision] = []
    /// The ones they weren't sure about, out of the way until they come back to the app.
    private var putOff: Set<String> = []

    var open: [ScheduleDecision] { rows.filter { !putOff.contains($0.id) } }

    init(api: ForYouApi, companyId: String, onChanged: @escaping @MainActor () -> Void) {
        self.api = api
        self.companyId = companyId
        self.onChanged = onChanged
    }

    func load() async {
        do {
            let response = try await api.scheduleDecisions(companyId: companyId)
            guard !Task.isCancelled else { return }
            rows = response.attention
            loadFailed = false
        } catch {
            guard !Task.isCancelled else { return }
            loadFailed = rows.isEmpty
        }
    }

    func resolve(_ decision: ScheduleDecision, action: String, date: Date? = nil) {
        pendingId = decision.id
        failedId = nil
        let request = ScheduleDecisionRequest(action: action, new_due_at: date?.ISO8601Format())
        Task {
            defer { pendingId = nil }
            do {
                _ = try await api.resolveScheduleDecision(companyId: companyId, id: decision.id, decision: request)
                if action == "not_sure" {
                    putOff.insert(decision.id)
                } else {
                    rows.removeAll { $0.id == decision.id }
                }
                onChanged()
            } catch {
                failedId = decision.id
            }
        }
    }
}

struct ScheduleDecisionsPanel: View {
    let decisions: ScheduleDecisions

    @Environment(\.appLocale) private var appLocale
    @State private var moving: ScheduleDecision?

    var body: some View {
        PanelSection(text("calendarFeed.attentionTitle"), figure: String(decisions.open.count)) {
            ForEach(Array(decisions.open.enumerated()), id: \.element.id) { index, decision in
                if index > 0 { RowDivider() }
                row(decision)
            }
        }
        .sheet(item: $moving) { decision in
            if let zone = decision.timeZone {
                MovedScheduleSheet(decision: decision, timeZone: zone) { picked in
                    moving = nil
                    decisions.resolve(decision, action: "moved", date: picked)
                }
            }
        }
    }

    private func text(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private func row(_ decision: ScheduleDecision) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(decision.task.title).font(.golos(13.5, weight: .semibold))
            Text(text(decision.reasonKey)).font(.golos(13.5))
            if decision.state == "conflict" {
                if let ours = decision.ours {
                    snapshot(text("calendarFeed.loonextSchedule"), ours)
                }
                if let theirs = decision.theirs {
                    let provider = text(decision.connection.provider == "google" ? "calendarFeed.googleProvider" : "calendarFeed.microsoftProvider")
                    snapshot(AppStrings.translate(appLocale, "calendarFeed.providerSchedule", ["provider": provider]), theirs)
                }
            }
            actions(decision)
            if decisions.failedId == decision.id {
                Text(text("calendarFeed.resolutionFailed")).font(.golos(13)).foregroundStyle(BrandColor.destructive)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func snapshot(_ label: String, _ version: ScheduleDecision.Snapshot) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.golos(12, weight: .semibold))
            Text(version.title).font(.golos(13))
            if let zone = TimeZone(identifier: version.time_zone) {
                let start = TimestampFormat.exact(version.start, locale: appLocale, timeZone: zone)
                let end = TimestampFormat.exact(version.end, locale: appLocale, timeZone: zone)
                Text("\(start) – \(end)").font(.golos(13)).foregroundStyle(BrandColor.muted600)
            }
        }
    }

    private func actions(_ decision: ScheduleDecision) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if decision.state == "conflict", decision.allowed_actions.contains("resolve_conflict") {
                Button(text("calendarFeed.useLoonext")) { decisions.resolve(decision, action: "use_app") }
                if decision.provider_condition == "conflict" {
                    Button(text("calendarFeed.useCalendar")) { decisions.resolve(decision, action: "use_calendar") }
                }
            }
            if decision.state == "event_removed", decision.allowed_actions.contains("resolve_event_removed") {
                Button(text("calendarFeed.cancelJob"), role: .destructive) { decisions.resolve(decision, action: "cancelled") }
                if decision.timeZone != nil {
                    Button(text("calendarFeed.movedJob")) { moving = decision }
                }
            }
            if decision.allowed_actions.contains("resolve_conflict") || decision.allowed_actions.contains("resolve_event_removed") {
                Button(text("calendarFeed.notSure")) { decisions.resolve(decision, action: "not_sure") }
            }
            Button(text("calendarFeed.openTask")) { AppRouter.shared.openTaskId = decision.task.id }
        }
        .buttonStyle(.secondary)
        .disabled(decisions.pendingId != nil)
    }
}

private struct MovedScheduleSheet: View {
    let timeZone: TimeZone
    let onSave: (Date) -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss
    @State private var date: Date

    init(decision: ScheduleDecision, timeZone: TimeZone, onSave: @escaping (Date) -> Void) {
        self.timeZone = timeZone
        self.onSave = onSave
        _date = State(initialValue: parseWireTimestamp(decision.task.due_at) ?? Date())
    }

    var body: some View {
        NavigationStack {
            Form {
                DatePicker(AppStrings.translate(appLocale, "calendarFeed.newDateLabel"), selection: $date)
                    .environment(\.timeZone, timeZone)
                Text(AppStrings.translate(appLocale, "calendarFeed.newDateTimeZone", ["zone": timeZone.identifier]))
                    .foregroundStyle(.secondary)
            }
            .navigationTitle(AppStrings.translate(appLocale, "calendarFeed.movedJob"))
            .toolbar {
                SheetDismissAction {
                    Button(AppStrings.translate(appLocale, "common.cancel")) { dismiss() }
                }
                SheetMainAction {
                    Button(AppStrings.translate(appLocale, "calendarFeed.saveMovedDate")) { onSave(date) }
                }
            }
        }
    }
}

private extension ScheduleDecision {
    var reasonKey: String {
        switch state {
        case "conflict":
            switch provider_condition {
            case "event_removed": return "calendarFeed.conflictProviderRemoved"
            case "refused": return "calendarFeed.conflictProviderRefused"
            default: return "calendarFeed.conflictTitle"
            }
        case "event_removed": return "calendarFeed.removedTitle"
        default:
            switch refusal?.code {
            case "all_day": return "calendarFeed.refusedAllDayTitle"
            case "invalid_time": return "calendarFeed.refusedTimeTitle"
            case "invalid_title": return "calendarFeed.refusedTitleTitle"
            case "unknown_time_zone": return "calendarFeed.refusedZoneTitle"
            case "description_too_long": return "calendarFeed.refusedDescriptionTitle"
            case "outside_sync_window": return "calendarFeed.refusedWindowTitle"
            case "unsafe_meeting": return "calendarFeed.refusedMeetingTitle"
            case "recurrence": return "calendarFeed.refusedRecurrenceTitle"
            default: return "calendarFeed.refusedUnknownTitle"
            }
        }
    }
}
