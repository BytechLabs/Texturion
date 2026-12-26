import SwiftUI

/// Everybody's day: what is booked, a striped band for a day off, and "Nothing booked"
/// for a free one. People who never work that weekday are one line.
struct PlannerDayCard: View {
    let week: PlannerWeek
    let date: String
    /// Nil for somebody who can look but not book.
    let onBook: (@MainActor (PlannerPerson) -> Void)?
    let canSetOff: @MainActor (PlannerPerson) -> Bool
    /// Without a person, one's own.
    let onTimeOff: @MainActor (PlannerPerson?) -> Void
    let onOpen: @MainActor (PlannerBooking) -> Void

    @Environment(\.appLocale) private var appLocale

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
                personDay(person)
            }
            if !idle.isEmpty {
                if !shown.isEmpty { RowDivider() }
                notWorking
            }
            if week.people.contains(where: canSetOff) {
                RowDivider()
                timeOffRow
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
            cards(nobodyYet)
        }
        .padding(.horizontal, 15)
        .padding(.vertical, 14)
    }

    private var notWorking: some View {
        let names = idle.map { $0.shownName(locale: appLocale) }.joined(separator: ", ")
        return Text(text("contactsTasks.planNotWorking", ["names": names]))
            .font(.golos(14))
            .foregroundStyle(BrandColor.muted600)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 15)
            .padding(.vertical, 14)
    }

    private var timeOffRow: some View {
        Button { onTimeOff(nil) } label: {
            HStack(spacing: 12) {
                Image(systemName: "calendar.badge.minus")
                    .font(.scaled(IconSize.standard))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
                Text(text("contactsTasks.planTimeOff"))
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 15)
            .frame(maxWidth: .infinity, minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: - One person

    @ViewBuilder
    private func personDay(_ person: PlannerPerson) -> some View {
        let bookings = week.bookings(for: person.id, on: date)
        let off = person.away(on: date)
        let isFree = bookings.isEmpty && off == nil
        if !isAlone || isFree { head(person, isFree: isFree, canBook: off == nil) }
        if !isFree {
            VStack(alignment: .leading, spacing: 8) {
                if let off { band(person, off) }
                cards(bookings)
            }
            .padding(.horizontal, 15)
            .padding(.top, isAlone ? 15 : 0)
            .padding(.bottom, 15)
        }
    }

    /// A person's name over their day. Pressing it books them that day.
    @ViewBuilder
    private func head(_ person: PlannerPerson, isFree: Bool, canBook: Bool) -> some View {
        if let onBook, canBook {
            Button { onBook(person) } label: { headRow(person, isFree: isFree, books: true) }
                .buttonStyle(.plain)
                .accessibilityLabel(bookLabel(person, isFree: isFree))
        } else {
            headRow(person, isFree: isFree, books: false)
                .accessibilityElement(children: .combine)
        }
    }

    private func bookLabel(_ person: PlannerPerson, isFree: Bool) -> String {
        let day = TimestampFormat.weekdayAndDay(PlannerClock.day(date), locale: appLocale, timeZone: .gmt)
        let book = text("contactsTasks.planBookOn", ["name": person.shownName(locale: appLocale), "day": day])
        return isFree ? "\(book), \(text("contactsTasks.planNothing"))" : book
    }

    private func headRow(_ person: PlannerPerson, isFree: Bool, books: Bool) -> some View {
        HStack(spacing: 12) {
            if !isAlone {
                InitialsAvatar(name: person.name, size: 32, memberId: person.id)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 1) {
                if !isAlone {
                    Text(person.shownName(locale: appLocale))
                        .font(.golos(15, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                }
                if isFree {
                    Text(text("contactsTasks.planNothing"))
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if books {
                Image(systemName: "plus")
                    .font(.scaled(IconSize.standard, weight: .medium))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
            }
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
        let last = TimestampFormat.weekdayDate(
            PlannerClock.day(off.to), includeYear: false, locale: appLocale, timeZone: .gmt
        )
        return text("contactsTasks.planOffUntil", ["day": last])
    }

    // MARK: - Visits

    private func cards(_ bookings: [PlannerBooking]) -> some View {
        ForEach(bookings) { booking in
            if let task = week.task(booking.task_id) { card(booking, task) }
        }
    }

    private func card(_ booking: PlannerBooking, _ task: PlannerTask) -> some View {
        Button { onOpen(booking) } label: {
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
                }
                Text(task.title)
                    .font(.golos(15, weight: .medium))
                    .strikethrough(task.done)
                    .multilineTextAlignment(.leading)
                if let warning = booking.warning?.text(locale: appLocale) {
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

    private func line(_ waiting: [PlannerTask]) -> some View {
        HStack(spacing: 8) {
            Button { isOpen.toggle() } label: {
                HStack(spacing: 12) {
                    Image(systemName: "checklist")
                        .font(.scaled(IconSize.standard))
                        .foregroundStyle(BrandColor.muted600)
                        .accessibilityHidden(true)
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
            VStack(alignment: .leading, spacing: 2) {
                Text(task.title)
                    .font(.golos(15, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                    .multilineTextAlignment(.leading)
                if let due = task.due {
                    Text(text("contactsTasks.planDue", ["day": TimestampFormat.weekdayDate(
                        PlannerClock.day(due), includeYear: false, locale: appLocale, timeZone: .gmt
                    )]))
                    .font(.golos(13))
                    .foregroundStyle(due < week.today ? BrandColor.overdueAmber : BrandColor.muted600)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
            .padding(.horizontal, 15)
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
