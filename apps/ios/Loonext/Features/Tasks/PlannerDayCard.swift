import SwiftUI

/// Everybody's day: what is booked, a striped band for a day off, and "Nothing booked"
/// for a free one. People who never work that weekday are one line.
struct PlannerDayCard: View {
    let week: PlannerWeek
    let date: String
    /// Nil for somebody who can look but not book.
    let onBook: (@MainActor (PlannerPerson) -> Void)?
    let onMove: (@MainActor (PlannerPerson) -> Void)?
    let canSetOff: @MainActor (PlannerPerson) -> Bool
    let onTimeOff: @MainActor (PlannerPerson) -> Void
    let onOpen: @MainActor (PlannerBooking) -> Void

    /// The day the people who aren't working are shown for.
    @State private var openIdleOn: String?
    @Environment(\.appLocale) private var appLocale

    private var isIdleOpen: Bool { openIdleOn == date }
    private var isAlone: Bool { week.people.count == 1 }
    private var nobodyYet: [PlannerBooking] { week.bookings(for: nil, on: date) }
    private var idle: [PlannerPerson] { week.people.filter(isIdle) }
    private var shown: [PlannerPerson] { week.people.filter { !isIdle($0) } }

    /// Never works that weekday, and has nothing booked on it.
    private func isIdle(_ person: PlannerPerson) -> Bool {
        !isAlone && person.days[date]?.off == true && person.away(on: date) == nil
            && week.bookings(for: person.id, on: date).isEmpty
    }

    var body: some View {
        PaperCard {
            if !nobodyYet.isEmpty {
                nobody
                RowDivider()
            }
            ForEach(shown) { person in
                if person.id != shown.first?.id { RowDivider() }
                personDay(person, note: text("contactsTasks.planNothing"))
            }
            if !idle.isEmpty {
                if !shown.isEmpty { RowDivider() }
                notWorking
                if isIdleOpen {
                    ForEach(idle) { personDay($0, note: nil) }
                }
            }
        }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var nobody: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: "exclamationmark.triangle")
                    .font(.scaled(IconSize.standard))
                    .foregroundStyle(BrandColor.overdueAmber)
                    .accessibilityHidden(true)
                Text(text("contactsTasks.planNobody"))
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .accessibilityAddTraits(.isHeader)
            }
            cards(nobodyYet, isUnderOff: false)
        }
        .padding(.horizontal, 15)
        .padding(.vertical, 14)
    }

    private var canPlanIdle: Bool { onBook != nil || idle.contains(where: canSetOff) }

    /// Who never works that day, in one line. It opens to the people, so what is behind a
    /// name is never out of reach.
    @ViewBuilder
    private var notWorking: some View {
        if canPlanIdle {
            Button { openIdleOn = isIdleOpen ? nil : date } label: { notWorkingLine }
                .buttonStyle(.plain)
        } else {
            notWorkingLine
        }
    }

    private var notWorkingLine: some View {
        let names = idle.map { $0.shownName(locale: appLocale) }.joined(separator: ", ")
        return HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: "calendar.badge.minus")
                .font(.scaled(IconSize.standard))
                .accessibilityHidden(true)
            Text(isIdleOpen
                ? text("contactsTasks.planNeverWorks")
                : text("contactsTasks.planNotWorking", ["names": names]))
                .font(.golos(14))
                .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if canPlanIdle {
                Image(systemName: "chevron.down")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .rotationEffect(.degrees(isIdleOpen ? 180 : 0))
                    .accessibilityHidden(true)
            }
        }
        .foregroundStyle(BrandColor.muted600)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 15)
        .padding(.vertical, 14)
        .contentShape(Rectangle())
    }

    // MARK: - One person

    @ViewBuilder
    private func personDay(_ person: PlannerPerson, note: String?) -> some View {
        let bookings = week.bookings(for: person.id, on: date)
        let off = person.away(on: date)
        let isFree = bookings.isEmpty && off == nil
        let actions = actions(for: person, isOff: off != nil, hasVisits: !bookings.isEmpty)
        if actions.isEmpty {
            nameRow(person, note: isFree ? note : nil, opens: false)
                .accessibilityElement(children: .combine)
        } else {
            Menu {
                LineActionButtons(actions: actions)
            } label: {
                nameRow(person, note: isFree ? note : nil, opens: true)
            }
            .accessibilityLabel(nameSpoken(person, note: isFree ? note : nil))
        }
        if !isFree {
            VStack(alignment: .leading, spacing: 8) {
                if let off { band(person, off) }
                cards(bookings, isUnderOff: off != nil)
            }
            .padding(.horizontal, 15)
            .padding(.bottom, 15)
        }
    }

    /// What can be done for somebody, behind their name.
    private func actions(for person: PlannerPerson, isOff: Bool, hasVisits: Bool) -> [LineAction] {
        var actions: [LineAction] = []
        if let onBook, !isOff {
            actions.append(LineAction(id: "book", label: text("contactsTasks.planBookTask")) { onBook(person) })
        }
        if let onMove, hasVisits {
            actions.append(LineAction(id: "move", label: text("contactsTasks.planMoveVisits")) { onMove(person) })
        }
        if canSetOff(person) {
            actions.append(LineAction(id: "off", label: text("contactsTasks.planTimeOff")) { onTimeOff(person) })
        }
        return actions
    }

    private func nameSpoken(_ person: PlannerPerson, note: String?) -> String {
        [person.shownName(locale: appLocale), note].compactMap { $0 }.joined(separator: ", ")
    }

    private func nameRow(_ person: PlannerPerson, note: String?, opens: Bool) -> some View {
        HStack(spacing: 12) {
            InitialsAvatar(name: person.name, size: 32, memberId: person.id)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 6) {
                    Text(person.shownName(locale: appLocale))
                        .font(.golos(15, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                    if opens {
                        Image(systemName: "chevron.down")
                            .font(.scaled(IconSize.small, weight: .semibold))
                            .foregroundStyle(BrandColor.muted600)
                            .accessibilityHidden(true)
                    }
                }
                if let note {
                    Text(note)
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 15)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// Somebody's day off. Pressing it changes it.
    @ViewBuilder
    private func band(_ person: PlannerPerson, _ off: TimeOff) -> some View {
        let label = offLabel(off)
        if canSetOff(person) {
            let change = text("contactsTasks.planTimeOffTitle", ["name": person.shownName(locale: appLocale)])
            Button { onTimeOff(person) } label: { AwayBand(label: label, symbol: "calendar.badge.minus") }
                .buttonStyle(.plain)
                .accessibilityLabel("\(change), \(label)")
        } else {
            AwayBand(label: label, symbol: "calendar.badge.minus")
        }
    }

    private func offLabel(_ off: TimeOff) -> String {
        guard off.to > date else { return text("contactsTasks.planOff") }
        let days = TimestampFormat.dayRange(
            PlannerClock.day(off.from), PlannerClock.day(off.to), locale: appLocale, timeZone: .gmt
        )
        return text("contactsTasks.planOffDays", ["days": days])
    }

    // MARK: - Visits

    private func cards(_ bookings: [PlannerBooking], isUnderOff: Bool) -> some View {
        ForEach(bookings) { booking in
            if let task = week.task(booking.task_id) { card(booking, task, isUnderOff: isUnderOff) }
        }
    }

    /// Under a day off that is said right above, a visit has only the sign.
    private func card(_ booking: PlannerBooking, _ task: PlannerTask, isUnderOff: Bool) -> some View {
        let isSaidAbove = isUnderOff && booking.warning?.reason == "off"
        return Button { onOpen(booking) } label: {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 5) {
                    Text(TimestampFormat.clockRange(
                        wallClockDate(booking.start), wallClockDate(booking.end), locale: appLocale, timeZone: .gmt
                    ))
                    .font(.golos(13))
                    .monospacedDigit()
                    if task.repeats == true {
                        Image(systemName: "repeat")
                            .font(.scaled(IconSize.small, weight: .medium))
                            .accessibilityLabel(text("contactsTasks.repeatingTask"))
                    }
                    if isSaidAbove {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.scaled(IconSize.small))
                            .foregroundStyle(BrandColor.overdueAmber)
                            .accessibilityLabel(text("contactsTasks.planNeedsLook"))
                    }
                }
                Text(task.title)
                    .font(.golos(15, weight: .medium))
                    .strikethrough(task.done)
                    .multilineTextAlignment(.leading)
                if let place = task.placeLine {
                    Text(place)
                        .font(.golos(13))
                        .multilineTextAlignment(.leading)
                }
                if !isSaidAbove, let warning = booking.warning?.text(locale: appLocale) {
                    PlannerWarningRow(text: warning)
                }
            }
            .foregroundStyle(BrandColor.ink)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Today, everywhere the planner shows days. The one chosen is filled instead.
struct TodayRing: View {
    var body: some View {
        RoundedRectangle(cornerRadius: 12, style: .continuous)
            .strokeBorder(BrandColor.ink, lineWidth: 1.5)
            .accessibilityHidden(true)
    }
}

/// A day somebody is off, everywhere the planner shows one. Striped, so nobody takes it
/// for a day with nothing booked.
struct AwayStripes: View {
    var body: some View {
        BrandColor.insetDeep
            .overlay { StripeLines().stroke(BrandColor.muted250.opacity(0.6), lineWidth: 1.5) }
            .clipped()
            .accessibilityHidden(true)
    }
}

private struct StripeLines: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        var x = rect.minX - rect.height
        while x < rect.maxX {
            path.move(to: CGPoint(x: x, y: rect.maxY))
            path.addLine(to: CGPoint(x: x + rect.height, y: rect.minY))
            x += 8
        }
        return path
    }
}

/// Words on stripes. They sit on a plain patch, so the stripes never run through them.
struct AwayBand: View {
    let label: String
    var symbol: String?

    var body: some View {
        HStack(spacing: 8) {
            if let symbol {
                Image(systemName: symbol)
                    .font(.scaled(IconSize.small, weight: .medium))
                    .accessibilityHidden(true)
            }
            Text(label)
                .font(.golos(14))
                .multilineTextAlignment(.leading)
        }
        .foregroundStyle(BrandColor.ink)
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .background(BrandColor.insetDeep, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .padding(6)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background { AwayStripes() }
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .contentShape(Rectangle())
    }
}

/// What is waiting for a day, one line until it is pressed. Not there when nothing waits.
struct ToBookLine: View {
    let week: PlannerWeek
    /// Nil for somebody who can look but not book.
    let onBookAll: (@MainActor () -> Void)?
    let onPick: @MainActor (PlannerTask) -> Void

    @State private var isOpen = false
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let waiting = week.toBook
        if !waiting.isEmpty {
            PaperCard {
                line(waiting)
                if isOpen {
                    ForEach(waiting) { task in
                        RowDivider()
                        row(task)
                    }
                    if week.more_tasks {
                        RowDivider()
                        Text(text("contactsTasks.planMoreTasks"))
                            .font(.golos(14))
                            .foregroundStyle(BrandColor.muted600)
                            .padding(.horizontal, 15)
                            .padding(.vertical, 12)
                    }
                }
            }
        }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    @ViewBuilder
    private func sign(isLate: Bool) -> some View {
        if isLate {
            Image(systemName: "exclamationmark.triangle")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.overdueAmber)
                .accessibilityLabel(text("contactsTasks.planNeedsLook"))
        } else {
            Image(systemName: "checklist")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .accessibilityHidden(true)
        }
    }

    private func line(_ waiting: [PlannerTask]) -> some View {
        HStack(spacing: 8) {
            Button { isOpen.toggle() } label: {
                HStack(spacing: 12) {
                    sign(isLate: waiting.contains { $0.isOverdue(on: week.today) })
                    Text(waiting.count == 1
                        ? text("contactsTasks.planWaitingOne")
                        : text("contactsTasks.planWaitingMany", ["count": String(waiting.count)]))
                        .font(.golos(15, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                        .multilineTextAlignment(.leading)
                    Image(systemName: "chevron.down")
                        .font(.scaled(IconSize.small, weight: .semibold))
                        .foregroundStyle(BrandColor.muted600)
                        .rotationEffect(.degrees(isOpen ? 180 : 0))
                        .accessibilityHidden(true)
                    Spacer(minLength: 0)
                }
                .frame(minHeight: 56)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if let onBookAll { bookButton(waiting, onBookAll) }
        }
        .padding(.leading, 15)
        .padding(.trailing, 10)
    }

    private func bookButton(_ waiting: [PlannerTask], _ onBookAll: @escaping @MainActor () -> Void) -> some View {
        Button(text(waiting.count == 1 ? "contactsTasks.planBook" : "contactsTasks.planBookAll")) {
            if waiting.count == 1 { onPick(waiting[0]) } else { onBookAll() }
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
        .frame(minHeight: 44)
        .fixedSize()
    }

    private func row(_ task: PlannerTask) -> some View {
        Button { onPick(task) } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(task.title)
                        .font(.golos(15, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                        .multilineTextAlignment(.leading)
                    TaskDueLine(task: task, today: week.today)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .padding(.horizontal, 15)
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// The day a task is due, with the triangle once that has passed.
struct TaskDueLine: View {
    let task: PlannerTask
    let today: String

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if let due = task.due {
            let isLate = task.isOverdue(on: today)
            HStack(spacing: 5) {
                if isLate {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.scaled(IconSize.small))
                        .accessibilityHidden(true)
                }
                Text(words(due, isLate: isLate))
                    .font(.golos(13))
            }
            .foregroundStyle(isLate ? BrandColor.overdueAmber : BrandColor.muted600)
        }
    }

    private func words(_ due: String, isLate: Bool) -> String {
        let day = TimestampFormat.weekdayDate(
            PlannerClock.day(due), includeYear: false, locale: appLocale, timeZone: .gmt
        )
        return isLate
            ? AppStrings.translate(appLocale, "inbox.forYouWhyOverdueSince", ["when": day])
            : AppStrings.translate(appLocale, "contactsTasks.planDue", ["day": day])
    }
}
