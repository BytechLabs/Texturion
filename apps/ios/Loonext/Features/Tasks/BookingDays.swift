import SwiftUI

/// Two weeks of days to turn on and off, with the ones before and after an arrow away.
/// A day everybody going has off is muted, and can still be picked.
struct BookingDays: View {
    let opened: PlannerWeek
    /// The weeks loaded here, for whoever books in them.
    @Binding var more: [PlannerWeek]
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    /// Empty counts everybody.
    let people: [String]
    let dates: [String]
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
        let counted = people.isEmpty ? week.people.map(\.id) : people
        let everyoneOff = counted.allSatisfy { week.person($0)?.days[date]?.off ?? false }
        let ink = everyoneOff ? BrandColor.muted600 : BrandColor.ink
        return Button { onPick(date) } label: {
            Text(PlannerClock.dayNumber(date))
                .font(.golos(15, weight: .medium))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .foregroundStyle(chosen ? BrandColor.paper : ink)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(
                    chosen ? BrandColor.ink : BrandColor.paper,
                    in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!open)
        .opacity(open ? 1 : 0.35)
        .accessibilityLabel(
            TimestampFormat.weekdayAndDay(PlannerClock.day(date), locale: appLocale, timeZone: .gmt)
        )
        .accessibilityAddTraits(chosen ? [.isSelected] : [])
    }
}
