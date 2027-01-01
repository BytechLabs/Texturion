import SwiftUI

/// Visits whose calendar event somebody changed, answered one at a time.
@MainActor
@Observable
final class ScheduleDecisions {
    let companyId: String

    private(set) var loadFailed = false
    /// The one being answered, so the rest wait.
    private(set) var pendingId: String?
    private(set) var failedId: String?

    private let api: ForYouApi
    private let onAnswered: @MainActor (ScheduleDecision, String) -> Void
    private(set) var open: [ScheduleDecision] = []

    init(api: ForYouApi, companyId: String, onAnswered: @escaping @MainActor (ScheduleDecision, String) -> Void) {
        self.api = api
        self.companyId = companyId
        self.onAnswered = onAnswered
    }

    func load() async {
        do {
            let response = try await api.scheduleDecisions(companyId: companyId)
            guard !Task.isCancelled else { return }
            open = response.attention
            loadFailed = false
        } catch {
            guard !Task.isCancelled else { return }
            loadFailed = open.isEmpty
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
                open.removeAll { $0.id == decision.id }
                onAnswered(decision, action)
            } catch {
                failedId = decision.id
            }
        }
    }
}

struct ScheduleDecisionsPanel: View {
    let decisions: ScheduleDecisions

    @Environment(\.appLocale) private var appLocale
    @Environment(\.panelRowOpened) private var onOpened
    @State private var moving: ScheduleDecision?
    /// The next one stays shut after an answer, so a second press can't answer that too.
    @State private var openId: String?

    init(decisions: ScheduleDecisions) {
        self.decisions = decisions
        _openId = State(initialValue: decisions.open.count == 1 ? decisions.open.first?.id : nil)
    }

    var body: some View {
        PanelSection(text("calendarFeed.attentionTitle"), figure: String(decisions.open.count), alert: text("calendarFeed.remindersStopped")) {
            Text(text("calendarFeed.remindersWait"))
                .font(.golos(12.5))
                .foregroundStyle(BrandColor.muted600)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(EdgeInsets(top: 12, leading: 16, bottom: 0, trailing: 16))
            ForEach(Array(decisions.open.enumerated()), id: \.element.id) { index, decision in
                if index > 0 { RowDivider() }
                row(decision).id(decision.id)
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

    private func text(_ key: String, _ values: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, values)
    }

    private func provider(_ decision: ScheduleDecision) -> String {
        text(decision.connection.provider == "google" ? "calendarFeed.googleProvider" : "calendarFeed.microsoftProvider")
    }

    /// A task and what its calendar did. Pressed, it opens the answers, or the task when there are none.
    private func row(_ decision: ScheduleDecision) -> some View {
        let isOpen = decision.takesAnswer && openId == decision.id
        return VStack(alignment: .leading, spacing: 0) {
            Button { press(decision) } label: {
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(decision.task.title).font(.golos(13.5, weight: .semibold)).foregroundStyle(BrandColor.ink)
                        Text(change(decision)).font(.golos(13.5)).foregroundStyle(BrandColor.muted600)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if decision.takesAnswer {
                        Image(systemName: "chevron.down")
                            .font(.scaled(IconSize.small, weight: .medium))
                            .foregroundStyle(BrandColor.muted600)
                            .rotationEffect(.degrees(isOpen ? 180 : 0))
                            .accessibilityHidden(true)
                    } else {
                        RowChevron()
                    }
                }
                .multilineTextAlignment(.leading)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if isOpen {
                VStack(alignment: .leading, spacing: 10) {
                    answers(decision)
                    if decisions.failedId == decision.id {
                        Text(text("calendarFeed.resolutionFailed")).font(.golos(13)).foregroundStyle(BrandColor.destructive)
                    }
                }
                .padding(EdgeInsets(top: 0, leading: 16, bottom: 14, trailing: 16))
            }
        }
    }

    private func press(_ decision: ScheduleDecision) {
        guard decision.takesAnswer else { return AppRouter.shared.openTaskId = decision.task.id }
        openId = openId == decision.id ? nil : decision.id
        guard openId != nil, let onOpened else { return }
        // Low on the page the answers open out of sight. They are laid out by the next turn.
        Task { @MainActor in
            withAnimation { onOpened(decision.id) }
        }
    }

    private func change(_ decision: ScheduleDecision) -> String {
        let time = decision.ours?.range(locale: appLocale)
        let key = decision.state == "event_removed" && time != nil ? "calendarFeed.removedFrom" : decision.reasonKey
        return text(key, ["provider": provider(decision), "time": time ?? ""])
    }

    private func answers(_ decision: ScheduleDecision) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let (ours, theirs) = decision.versions {
                let isRetitled = ours.title != theirs.title
                if decision.differences?.description == true {
                    Text(text("calendarFeed.conflictNotes")).font(.golos(13.5)).foregroundStyle(BrandColor.muted600)
                }
                choice(ours, isRetitled, text("calendarFeed.inLoonext")) {
                    decisions.resolve(decision, action: "use_app")
                }
                choice(theirs, isRetitled, text("calendarFeed.inProvider", ["provider": provider(decision)])) {
                    decisions.resolve(decision, action: "use_calendar")
                }
            }
            WrappingRows(spacing: 8) {
                if decision.state == "event_removed" {
                    if decision.timeZone != nil {
                        Button(text("calendarFeed.movedJob")) { moving = decision }
                    }
                    Button(text("calendarFeed.cancelJob")) { decisions.resolve(decision, action: "cancelled") }
                } else if decision.versions == nil {
                    Button(text("calendarFeed.putBack", ["provider": provider(decision)])) {
                        decisions.resolve(decision, action: "use_app")
                    }
                }
                Button(text("thread.openTask")) { AppRouter.shared.openTaskId = decision.task.id }
            }
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
        .disabled(decisions.pendingId != nil)
    }

    /// One of the two times a task has now. Pressing it keeps that one.
    private func choice(
        _ version: ScheduleDecision.Snapshot, _ isRetitled: Bool, _ place: String, keep: @escaping () -> Void
    ) -> some View {
        Button(action: keep) {
            VStack(alignment: .leading, spacing: 2) {
                if let time = version.range(locale: appLocale) {
                    Text(time.capitalizedFirst).font(.golos(14, weight: .semibold))
                }
                if isRetitled { Text(version.title).font(.golos(13.5)) }
                Text(place).font(.golos(12.5))
            }
            .multilineTextAlignment(.leading)
            .foregroundStyle(BrandColor.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(BrandColor.ink.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
            .opacity(decisions.pendingId == nil ? 1 : 0.4)
        }
        .buttonStyle(.plain)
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
                if timeZone.secondsFromGMT(for: date) != TimeZone.current.secondsFromGMT(for: date) {
                    let zone = TimestampFormat.timezoneName(timeZone.identifier, locale: appLocale)
                    Text(AppStrings.translate(appLocale, "calendarFeed.newDateTimeZone", ["zone": zone]))
                        .foregroundStyle(.secondary)
                }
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

private extension ScheduleDecision.Snapshot {
    /// "Fri 9 AM to 11 AM", on the clock that calendar keeps.
    func range(locale: String?) -> String? {
        guard let zone = TimeZone(identifier: time_zone) else { return nil }
        let clock = TaskClock(in: zone)
        guard let from = visitWhen(start, clock: clock), let to = visitWhen(end, clock: clock) else { return nil }
        let until: String
        if from.day == to.day, let at = to.at {
            until = taskTime(at, clock: clock, locale: locale)
        } else {
            until = formatWhen(to, clock: clock, underHeading: false, locale: locale)
        }
        return AppStrings.translate(locale, "calendarFeed.timeRange", [
            // The end says it when the clock isn't this phone's.
            "start": formatWhen(from, clock: clock, underHeading: false, locale: locale, phone: zone),
            "end": until,
        ])
    }
}

private extension ScheduleDecision {
    /// Whether there is anything to answer here. An event we can't follow is put right in the calendar.
    var takesAnswer: Bool {
        switch state {
        case "conflict": allowed_actions.contains("resolve_conflict")
        case "event_removed": allowed_actions.contains("resolve_event_removed")
        default: false
        }
    }

    /// The two times to pick from, while both are still there.
    var versions: (ours: Snapshot, theirs: Snapshot)? {
        guard state == "conflict", provider_condition == "conflict", allowed_actions.contains("resolve_conflict"),
              let ours, let theirs else { return nil }
        return (ours, theirs)
    }

    var reasonKey: String {
        switch state {
        case "conflict":
            switch provider_condition {
            case "event_removed": return "calendarFeed.conflictGone"
            case "refused": return "calendarFeed.conflictUnusable"
            default: return "calendarFeed.conflictAsk"
            }
        case "event_removed": return "calendarFeed.removed"
        default:
            switch refusal?.code {
            case "all_day": return "calendarFeed.refusedAllDay"
            case "invalid_time": return "calendarFeed.refusedTime"
            case "invalid_title": return "calendarFeed.refusedTitle"
            case "unknown_time_zone": return "calendarFeed.refusedZone"
            case "description_too_long": return "calendarFeed.refusedNotes"
            case "outside_sync_window": return "calendarFeed.refusedDate"
            case "unsafe_meeting": return "calendarFeed.refusedMeeting"
            case "recurrence": return "calendarFeed.refusedRepeats"
            default: return "calendarFeed.refusedUnknown"
            }
        }
    }
}
