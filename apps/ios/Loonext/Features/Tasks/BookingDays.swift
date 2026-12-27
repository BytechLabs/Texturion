import SwiftUI

/// Two weeks of days to turn on and off, with the ones before and after an arrow away.
/// A day everybody going has off, or one of them is away, is striped and can still be picked.
struct BookingDays: View {
    let opened: PlannerWeek
    /// The weeks loaded here, for whoever books in them.
    @Binding var more: [PlannerWeek]
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    /// Empty counts everybody.
    let people: [String]
    let dates: [String]
    /// The task being booked, whose own days are marked whoever is going.
    var taskId: String?
    let isOpen: @MainActor (String) -> Bool
    let onPick: @MainActor (String) -> Void

    /// Weeks after or before the one it was opened from.
    @State private var offset = 0
    @State private var failure: String?
    @State private var attempt = 0

    @Environment(\.appLocale) private var appLocale

    private var week: PlannerWeek { opened.withDays(of: more) }
    private var from: String { PlannerClock.shift(opened.days[0], by: offset) }

    var body: some View {
        let days = (0 ..< loadedDays).map { PlannerClock.shift(from, by: $0) }
        VStack(alignment: .leading, spacing: 8) {
            bar
            HStack(spacing: 4) {
                ForEach(days.prefix(plannerWeekDays), id: \.self) { date in
                    Text(TimestampFormat.shortWeekday(PlannerClock.day(date), locale: appLocale, timeZone: .gmt))
                        .font(.golos(11))
                        .foregroundStyle(BrandColor.muted600)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .frame(maxWidth: .infinity)
                }
            }
            .accessibilityHidden(true)
            LazyVGrid(
                columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: plannerWeekDays),
                spacing: 4
            ) {
                ForEach(days, id: \.self) { date in dayToggle(date) }
            }
            if let failure {
                LoadError(message: failure, variant: .inline) { attempt += 1 }
            }
        }
        .task(id: "\(from):\(attempt)") { await load() }
    }

    private var bar: some View {
        HStack(spacing: 0) {
            FieldLabel(TimestampFormat.dayRange(
                PlannerClock.day(from),
                PlannerClock.day(PlannerClock.shift(from, by: loadedDays - 1)),
                locale: appLocale,
                timeZone: .gmt
            ))
            Spacer(minLength: 8)
            arrow("chevron.left", "contactsTasks.planEarlier", by: -loadedDays)
                .disabled(from <= PlannerClock.monday(of: opened.today))
            arrow("chevron.right", "contactsTasks.planLater", by: loadedDays)
        }
    }

    private func arrow(_ icon: String, _ key: String, by days: Int) -> some View {
        Button { offset += days } label: {
            Image(systemName: icon)
                .font(.scaled(IconSize.standard, weight: .semibold))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(AppStrings.translate(appLocale, key))
    }

    private func load() async {
        failure = nil
        guard !week.days.contains(from) else { return }
        do {
            let fresh = try await loadWeek(from)
            guard !Task.isCancelled else { return }
            more.append(fresh)
        } catch {
            guard !Task.isCancelled else { return }
            failure = error.userMessage
        }
    }

    private func dayToggle(_ date: String) -> some View {
        let chosen = dates.contains(date)
        let open = isOpen(date)
        let counted = week.people.filter { people.isEmpty || people.contains($0.id) }
        let isOff = !chosen && counted.areAllOff(on: date)
        let isBooked = week.hasWork(people, on: date, taskId: taskId)
        return Button { onPick(date) } label: {
            Text(PlannerClock.dayNumber(date))
                .font(.golos(15, weight: .medium))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .foregroundStyle(chosen ? BrandColor.paper : BrandColor.ink)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background {
                    if isOff { AwayStripes() } else if chosen { BrandColor.ink } else { BrandColor.paper }
                }
                .overlay(alignment: .bottom) {
                    if isBooked { BookedDot(onDark: chosen).padding(.bottom, 5) }
                }
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay { if date == opened.today, !chosen { TodayRing() } }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!open)
        .opacity(open ? 1 : 0.35)
        .accessibilityLabel(spoken(date, isOff: isOff, isBooked: isBooked))
        .accessibilityAddTraits(chosen ? [.isSelected] : [])
    }

    private func spoken(_ date: String, isOff: Bool, isBooked: Bool) -> String {
        var day = TimestampFormat.weekdayAndDay(PlannerClock.day(date), locale: appLocale, timeZone: .gmt)
        if isBooked { day = AppStrings.translate(appLocale, "contactsTasks.planDayBooked", ["day": day]) }
        return isOff ? "\(day), \(AppStrings.translate(appLocale, "contactsTasks.planOff"))" : day
    }
}

/// Somebody has something that day.
struct BookedDot: View {
    /// On the day that is chosen.
    let onDark: Bool

    var body: some View {
        Circle()
            .fill(onDark ? BrandColor.paper : BrandColor.accentMark)
            .frame(width: 5, height: 5)
    }
}
