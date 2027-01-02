import SwiftUI

/// Everybody's day: what is booked, a striped band for a day off, and "Nothing booked"
/// for a free one. A crew on the same visits is one row, and people who never work that
/// weekday are one line.
struct PlannerDayCard: View {
    let week: PlannerWeek
    let date: String
    /// Nil for somebody who can look but not book.
    let onBook: (@MainActor ([PlannerPerson]) -> Void)?
    let onMove: (@MainActor ([PlannerPerson]) -> Void)?
    var onLate: (@MainActor ([PlannerPerson]) -> Void)?
    let canSetOff: @MainActor (PlannerPerson) -> Bool
    let onTimeOff: @MainActor (PlannerPerson) -> Void
    var canOpen: @MainActor (PlannerBooking) -> Bool = { _ in true }
    let onOpen: @MainActor (PlannerBooking) -> Void

    /// The day the people who aren't working are shown for.
    @State private var openIdleOn: String?
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private var isIdleOpen: Bool { openIdleOn == date }
    private var isAlone: Bool { week.people.count == 1 }
    private var nobodyYet: [PlannerBooking] { week.bookings(for: nil, on: date) }
    private var idle: [PlannerPerson] { week.people.filter(isIdle) }
    private var shown: [PlannerRow] { week.rows(on: [date]).filter { !isIdle($0.people[0]) } }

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
            ForEach(shown) { row in
                if row.id != shown.first?.id { RowDivider() }
                rowDay(row, note: text("contactsTasks.planNothing"))
            }
            if !idle.isEmpty {
                if !shown.isEmpty { RowDivider() }
                notWorking
                if isIdleOpen {
                    ForEach(idle) { rowDay(PlannerRow(people: [$0]), note: nil) }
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

    // MARK: - One row

    /// The day of the people in one row, which is the same for all of them.
    @ViewBuilder
    private func rowDay(_ row: PlannerRow, note: String?) -> some View {
        let person = row.people[0]
        let bookings = week.bookings(for: person.id, on: date)
        let off = person.away(on: date)
        let isFree = bookings.isEmpty && off == nil
        let canMove = week.movable(on: date).contains { $0.assignee_id == person.id }
        let actions = actions(for: row, isOff: off != nil, canMove: canMove)
        if actions.visible.isEmpty {
            nameRow(row, note: isFree ? note : nil, opens: false)
                .accessibilityElement(children: .combine)
        } else {
            Menu {
                RecordMenuContent(actions: actions) { action, whose in choose(action, whose, for: row) }
            } label: {
                nameRow(row, note: isFree ? note : nil, opens: true)
            }
            .accessibilityLabel(nameSpoken(row, note: isFree ? note : nil))
        }
        if !isFree {
            VStack(alignment: .leading, spacing: 8) {
                if let off { dayOff(row, off, isBooked: canMove) }
                cards(bookings, isUnderOff: off != nil)
            }
            .padding(.horizontal, 15)
            .padding(.bottom, 15)
        }
    }

    /// What can be done for the people in a row, behind their names.
    private func actions(for row: PlannerRow, isOff: Bool, canMove: Bool) -> [RecordAction] {
        let canBeOff = row.people.filter(canSetOff)
        // With one of them it is theirs.
        let whose = canBeOff.count < 2 ? [] : canBeOff.map {
            RecordSubAction(id: $0.id, label: $0.shownName(locale: appLocale))
        }
        let canBeLate = date == week.today && week.can_run_late?.contains(row.people[0].id) == true
        return [
            RecordAction(
                id: "plan-book", labelKey: "contactsTasks.planBookTask", group: .primary,
                allowed: onBook != nil && !isOff
            ),
            RecordAction(
                id: "plan-late", labelKey: "contactsTasks.planLate", group: .primary,
                allowed: onLate != nil && canBeLate
            ),
            RecordAction(
                id: "plan-move", labelKey: "contactsTasks.planMoveVisits", group: .primary,
                allowed: onMove != nil && canMove
            ),
            RecordAction(
                id: "plan-off", labelKey: "contactsTasks.planTimeOff", group: .primary,
                allowed: !canBeOff.isEmpty, submenu: whose
            ),
        ]
    }

    private func choose(_ action: String, _ whose: String?, for row: PlannerRow) {
        switch action {
        case "plan-book": onBook?(row.people)
        case "plan-late": onLate?(row.people)
        case "plan-move": onMove?(row.people)
        default:
            let canBeOff = row.people.filter(canSetOff)
            if let person = canBeOff.first(where: { $0.id == whose }) ?? canBeOff.first { onTimeOff(person) }
        }
    }

    private func nameSpoken(_ row: PlannerRow, note: String?) -> String {
        [row.names(locale: appLocale), note].compactMap { $0 }.joined(separator: ", ")
    }

    /// A face, or a sign for several people.
    @ViewBuilder
    private func face(_ row: PlannerRow) -> some View {
        if row.people.count == 1 {
            InitialsAvatar(name: row.people[0].name, size: 32, memberId: row.id)
        } else {
            Image(systemName: "person.2")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .frame(minWidth: 32)
        }
    }

    private func names(_ row: PlannerRow, opens: Bool) -> Text {
        let names = row.names(locale: appLocale)
        return opens ? titleWithArrow(names, "chevron.down", color: BrandColor.muted600) : Text(names)
    }

    private func nameRow(_ row: PlannerRow, note: String?, opens: Bool) -> some View {
        HStack(spacing: 12) {
            face(row)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                names(row, opens: opens)
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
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
        .padding(.vertical, row.people.count > 1 ? 12 : 8)
        .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// A day off with visits still booked has the way to move them beside it, or under it where both don't fit.
    @ViewBuilder
    private func dayOff(_ row: PlannerRow, _ off: TimeOff, isBooked: Bool) -> some View {
        if isBooked, let onMove {
            let move = Button(text("contactsTasks.planMoveVisits")) { onMove(row.people) }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .frame(minHeight: 44)
                .fixedSize()
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    band(row.people[0], off, isBooked: true)
                    move
                }
                VStack(alignment: .leading, spacing: textSize.isAccessibilitySize ? 10 : 4) {
                    band(row.people[0], off, isBooked: true)
                    move
                }
            }
            // The height of whichever of the two stands there, so the visits under it keep theirs.
            .fixedSize(horizontal: false, vertical: true)
        } else {
            band(row.people[0], off, isBooked: isBooked)
        }
    }

    /// Somebody's day off. Pressing it changes it. It has the warning sign while visits are still theirs.
    @ViewBuilder
    private func band(_ person: PlannerPerson, _ off: TimeOff, isBooked: Bool) -> some View {
        let label = offLabel(off)
        let needsLook = isBooked ? text("contactsTasks.planNeedsLook") : nil
        let words = AwayBand(label: label, symbol: isBooked ? "exclamationmark.triangle" : "calendar.badge.minus", isWarning: isBooked)
        if canSetOff(person) {
            let change = text("contactsTasks.planTimeOffTitle", ["name": person.shownName(locale: appLocale)])
            Button { onTimeOff(person) } label: { words }
                .buttonStyle(.plain)
                .accessibilityLabel([change, label, needsLook].compactMap { $0 }.joined(separator: ", "))
        } else {
            words
                .accessibilityElement(children: .ignore)
                .accessibilityLabel([label, needsLook].compactMap { $0 }.joined(separator: ", "))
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

    /// A day off that is said right above isn't said again on each visit.
    @ViewBuilder
    private func card(_ booking: PlannerBooking, _ task: PlannerTask, isUnderOff: Bool) -> some View {
        if canOpen(booking) {
            Button { onOpen(booking) } label: {
                words(booking, task, isUnderOff: isUnderOff)
                    .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else {
            words(booking, task, isUnderOff: isUnderOff)
                .accessibilityElement(children: .combine)
        }
    }

    private func words(_ booking: PlannerBooking, _ task: PlannerTask, isUnderOff: Bool) -> some View {
        let warning = booking.warning ?? week.pastDue(task.id, on: booking.date)
        let shown = isUnderOff && warning?.reason == "off" ? nil : warning
        return VStack(alignment: .leading, spacing: 2) {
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
            if let place = task.placeLine {
                Text(place)
                    .font(.golos(13))
                    .multilineTextAlignment(.leading)
            }
            if let warning = shown?.text(locale: appLocale) {
                PlannerWarningRow(text: warning)
            }
        }
        .foregroundStyle(BrandColor.ink)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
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
    var isWarning = false

    var body: some View {
        HStack(spacing: 8) {
            if let symbol {
                Image(systemName: symbol)
                    .font(.scaled(IconSize.small, weight: .medium))
                    .foregroundStyle(isWarning ? BrandColor.overdueAmber : BrandColor.ink)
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

/// What is waiting for a day, one line until it is pressed, with the customers who are picking one below it.
/// Not there when nothing waits.
struct ToBookLine: View {
    let week: PlannerWeek
    let onBookAll: @MainActor () -> Void
    let onPick: @MainActor (PlannerTask) -> Void

    @State var isOpen = false
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        let waiting = week.toBook
        let offered = week.offered
        if !waiting.isEmpty || !offered.isEmpty {
            PaperCard {
                line(waiting, offered: offered.count)
                if isOpen {
                    ForEach(waiting + offered) { task in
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
    private func sign(_ name: String, isLate: Bool) -> some View {
        if isLate {
            Image(systemName: "exclamationmark.triangle")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.overdueAmber)
                .accessibilityLabel(text("contactsTasks.planNeedsLook"))
        } else {
            Image(systemName: name)
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .accessibilityHidden(true)
        }
    }

    private func words(waiting: Int, offered: Int) -> String {
        let (one, many) = waiting > 0
            ? ("contactsTasks.planWaitingOne", "contactsTasks.planWaitingMany")
            : ("contactsTasks.planPickingOne", "contactsTasks.planPickingMany")
        let count = waiting > 0 ? waiting : offered
        return count == 1 ? text(one) : text(many, ["count": String(count)])
    }

    private func line(_ waiting: [PlannerTask], offered: Int) -> some View {
        BesideOrUnder(lineSpacing: 0) {
            Button { isOpen.toggle() } label: {
                HStack(spacing: 12) {
                    sign(waiting.isEmpty ? "hourglass" : "checklist", isLate: waiting.contains { $0.offer != nil || $0.isOverdue(on: week.today) })
                    Text(words(waiting: waiting.count, offered: offered))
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
                .padding(.vertical, 10)
                .frame(minHeight: 56)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if !waiting.isEmpty {
                bookButton(waiting)
                    .padding(.bottom, textSize.isAccessibilitySize ? 10 : 0)
            }
        }
        .padding(.leading, 15)
        .padding(.trailing, 10)
    }

    private func bookButton(_ waiting: [PlannerTask]) -> some View {
        Button(text(waiting.count == 1 ? "contactsTasks.planBook" : "contactsTasks.planBookAll")) {
            if waiting.count == 1, !waiting[0].goesOn, waiting[0].offer == nil { onPick(waiting[0]) } else { onBookAll() }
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

/// The day a task is due, with the triangle once that has passed. Or what its customer has to do with the day.
struct TaskDueLine: View {
    let task: PlannerTask
    let today: String

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    var body: some View {
        let isLate = task.isOverdue(on: today)
        if let offer = task.offer {
            // Theirs until they answer, then it is somebody's turn here.
            let hasPicked = offer.picked_at != nil
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                Image(systemName: hasPicked ? "exclamationmark.triangle" : "hourglass")
                    .font(.scaled(IconSize.small))
                    .accessibilityHidden(true)
                Text(VisitOffer.line(
                    pickedAt: offer.picked_at, name: task.customer_text?.customer, clock: TaskClock(in: workspaceZone), locale: appLocale
                ))
                    .font(.golos(13))
            }
            .foregroundStyle(hasPicked ? BrandColor.overdueAmber : BrandColor.muted600)
        } else if let date = isLate ? task.due : task.last_day ?? task.due {
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                if isLate {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.scaled(IconSize.small))
                        .accessibilityHidden(true)
                }
                Text(words(date, isLate: isLate))
                    .font(.golos(13))
            }
            .foregroundStyle(isLate ? BrandColor.overdueAmber : BrandColor.muted600)
        }
    }

    private func words(_ date: String, isLate: Bool) -> String {
        let day = TimestampFormat.weekdayDate(
            PlannerClock.day(date), includeYear: false, locale: appLocale, timeZone: .gmt
        )
        if isLate { return AppStrings.translate(appLocale, "inbox.forYouWhyOverdueSince", ["when": day]) }
        guard let visited = task.last_day else {
            return AppStrings.translate(appLocale, "contactsTasks.planDue", ["day": day])
        }
        return visited < today
            ? AppStrings.translate(appLocale, "contactsTasks.planLastVisit", ["day": day])
            : AppStrings.translate(appLocale, "contactsTasks.planBookedUntil", ["day": day])
    }
}
