import SwiftUI

/// Now, on the business's clock. A task's times are on it, wherever this phone is.
struct TaskClock: Equatable, Sendable {
    let now: Date
    let timeZone: TimeZone

    init(now: Date = Date(), in timeZone: TimeZone) {
        self.now = now
        self.timeZone = timeZone
    }

    var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }

    /// "2026-12-24"
    var today: String { day(of: now) }

    func day(of date: Date) -> String { taskDateKey(date, calendar: calendar) }

    /// Whether a phone in `phone` shows another time right now.
    func isElsewhere(from phone: TimeZone = .current) -> Bool {
        phone.secondsFromGMT(for: now) != timeZone.secondsFromGMT(for: now)
    }
}

private struct WorkspaceZoneKey: EnvironmentKey {
    static var defaultValue: TimeZone { .current }
}

extension EnvironmentValues {
    /// The business's time zone. The shell sets it for every screen.
    var workspaceZone: TimeZone {
        get { self[WorkspaceZoneKey.self] }
        set { self[WorkspaceZoneKey.self] = newValue }
    }
}

/// "Pacific Time", where this phone's own clock says something else. It stands
/// where times are picked and planned (D271).
struct ZoneLine: View {
    let zone: TimeZone
    var color = BrandColor.muted600
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if TaskClock(in: zone).isElsewhere() {
            Text(TimestampFormat.timezoneTitle(zone.identifier, locale: appLocale))
                .font(.golos(14))
                .foregroundStyle(color)
        }
    }
}
