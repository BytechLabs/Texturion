import SwiftUI

/// Who a task is for.
struct TaskCustomer: Equatable {
    /// Nil for a caller nobody has saved.
    let contactId: String?
    let name: String
}

/// Whether the customer is reminded of the task, and what happens next.
struct TaskReminder: Equatable {
    let isOn: Bool
    let news: String?
}

/// The same work at another time.
struct OtherTask: Equatable {
    let id: String
    let when: TaskWhen
}

/// What a task says about itself, before and after it exists.
struct TaskFieldValues {
    var booked: TaskWhen?
    /// Every visit still ahead, that one first. None once the task is done.
    var visits: [VisitAhead] = []
    /// Its visit is over, and it is still open.
    var isVisitOver = false
    var due: TaskDue?
    /// Late, and still open.
    var isOverdue = false
    var isHeld = false
    var isConfirmed = false
    var people: [AssigneeFace] = []
    var customer: TaskCustomer?
    /// What they can be told on the day of the visit.
    var onMyWay: [OnMyWayChoice] = []
    /// They go there today themselves, and may get there later.
    var canRunLate = false
    /// They still expect somebody earlier, and this person can text them the new time.
    var canTell = false
    /// What they were told about today.
    var told: ToldCustomer?
    var reminder: TaskReminder?
    var address = ""
    /// Where an address that nobody typed came from.
    var addressSource: String?
    var notes = ""
    var priority = TaskPriority.normal
    var repeatRule: TaskRepeatRule?
    /// A saved repeat can be paused.
    var isRepeatSaved = false
    var labels: [TaskLabel] = []
    var isDone = false
    /// When it was finished, and by whom. There is nothing left to plan about it then, so its due date goes.
    var finished: TaskWhen?
    var finishedBy: AssigneeFace?
    /// Where the price they agreed to stands: to bill, owed, paid or let go (D338).
    var money: TaskMoney?
    /// The one to do next, once this one is finished.
    var nextOne: OtherTask?
    /// The last time it was done, on the one that came after.
    var lastOne: OtherTask?
}

/// What pressing each row does. A nil one leaves its row, or that part of it, out.
struct TaskFieldActions {
    /// Changes that visit, or books another. Nil for a task that is done, and for somebody who can only read.
    var book: (@MainActor (VisitAhead?) -> Void)?
    /// Has the finished work done again, that many months from now.
    var again: (@MainActor (Int) -> Void)?
    /// Asks for the money of finished work. Nil until it is known how.
    var bill: NextStep?
    /// The same for work nobody quoted (D345). Busy until it is known how, and its place is kept.
    var askForWork: NextStep?
    /// What else can be done about that money, such as writing down that they paid.
    var money: [LineAction] = []
    let setDue: @MainActor (TaskDue?) -> Void
    let setPeople: @MainActor ([String]) -> Void
    /// Nil when the text or call a task came from decides its customer.
    var setCustomer: (@MainActor (Contact?) -> Void)?
    var openCustomer: (@MainActor () -> Void)?
    var openConversation: (@MainActor () -> Void)?
    /// Tells them somebody is driving there.
    var sayOnMyWay: (@MainActor (OnMyWayChoice) -> Void)?
    /// Pushes back what they still have today. Nil when somebody else goes there.
    var runLate: (@MainActor () -> Void)?
    var tellThem: (@MainActor () -> Void)?
    var setReminder: (@MainActor (Bool) -> Void)?
    /// Left out once there is a checklist, and before the task exists.
    var addChecklist: (@MainActor () -> Void)?
    let setAddress: @MainActor (String) -> Void
    let setNotes: @MainActor (_ text: String, _ was: String) -> Void
    let setPriority: @MainActor (TaskPriority) -> Void
    /// The due date is set when the repeat needs a first day and the task has none.
    let setRepeat: @MainActor (TaskRepeatDraft?, TaskDue?) -> Void
    let addTag: @MainActor (Tag) -> Void
    let createTag: @MainActor (String) -> Void
    let removeTag: @MainActor (TaskLabel) -> Void
}

/// Everyone and everything there is to choose from.
struct TaskFieldChoices {
    /// Empty until they load.
    let members: [Member]
    let tags: [Tag]
    let meUserId: String
    /// Who can be texted before each visit. Blank when nobody saved a name, nil when there is no conversation.
    let textingCustomer: String?
    let searchCustomers: @MainActor (String) async -> [Contact]?
    let searchReferences: @MainActor (String) async -> [ReferencePick]
}

let taskAddressMax = 200

/// Only what a task says is a row, and what is out of the ordinary comes first: that it is
/// urgent, or waits on another task. What it doesn't say yet is a few buttons for the next
/// thing to do, with the rest behind "More". New task and the task itself both draw this, so
/// a task looks the same before and after it exists.
struct TaskFields: View {
    let values: TaskFieldValues
    let actions: TaskFieldActions
    let choices: TaskFieldChoices
    /// A form sends everything at once, so it reads each letter.
    var isForm = false
    /// Nothing to press but what opens something: what it says is text, and nothing is offered.
    var isReadOnly = false
    /// The tasks that have to be done first.
    var blockers: TaskBlockers?
    /// The times the customer can pick from, where its visit goes.
    var offer: TaskOfferRow?

    private enum Sheet: String, Identifiable {
        case due, people, customer, tag, customRepeat
        var id: String { rawValue }
    }

    /// Typed where it stands, so choosing it from "More" brings its row out.
    private enum Typed { case address, notes }

    @State private var sheet: Sheet?
    @State private var typing: Typed?
    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            finished
            priority
            blockers
            when
            if showsPeople, !peopleAreOnVisits, !isByThemAlone { people }
            customer
            if !values.address.isEmpty || typing == .address { address }
            if !values.notes.isEmpty || typing == .notes { notes }
            extras
            if !isReadOnly { offers.padding(.top, 8) }
        }
        .sheet(item: $sheet) { sheetContent($0) }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var clock: TaskClock { TaskClock(in: workspaceZone) }

    private func words(_ when: TaskWhen) -> String {
        formatWhen(when, clock: clock, underHeading: false, locale: appLocale)
    }

    /// A row that opens something, and only says it when there is nothing to open.
    @ViewBuilder
    private func pressable(
        _ icon: String,
        _ title: String,
        spoken: String? = nil,
        color: Color = BrandColor.ink,
        iconColor: Color? = nil,
        action: (@MainActor () -> Void)?
    ) -> some View {
        let row = TaskRow(icon: icon, iconColor: iconColor ?? (color == BrandColor.ink ? BrandColor.muted600 : color)) {
            Text(title).foregroundStyle(color)
        }
        if let action {
            Button(action: action) { row }
                .buttonStyle(.plain)
                .accessibilityLabel(spoken ?? title)
        } else {
            row.accessibilityLabel(spoken ?? title)
        }
    }

    /// Opens what changes it. Nil for somebody who may only look.
    private func opens(_ next: Sheet) -> (@MainActor () -> Void)? {
        guard !isReadOnly else { return nil }
        return { sheet = next }
    }

    // MARK: - When

    /// Who finished it, when that says something.
    private var finisher: String? {
        guard hasCrew, values.finished != nil, let by = values.finishedBy else { return nil }
        return by.id == choices.meUserId ? text("thread.you") : by.name
    }

    /// The first line has their name already.
    private var isByThemAlone: Bool { finisher != nil && values.people.map(\.id) == [values.finishedBy?.id] }

    /// "Done Dec 24, 1:10 PM by Sam Rivera". Working alone, there is no need to say who.
    @ViewBuilder
    private var finished: some View {
        if let done = values.finished {
            let name = finisher
            TaskRow(icon: "calendar") {
                Text(text(
                    name == nil ? "contactsTasks.doneWhen" : "contactsTasks.doneWhenBy",
                    ["when": words(done), "name": name ?? ""]
                ))
            }
        }
        if let money = values.money {
            TaskRowWithActions(isLate: money.tone == .late) {
                moneyRow(money)
            } actions: {
                if let bill = actions.bill { NextStepButton(step: bill, tone: .good) }
            }
        }
    }

    @ViewBuilder
    private func moneyRow(_ money: TaskMoney) -> some View {
        let isLate = money.tone == .late
        let ink = isLate ? LeadTone.late.ink : BrandColor.ink
        let quiet = isLate ? ink : BrandColor.muted600
        let signs: [MoneyLine.Tone: Color] = [.failed: BrandColor.destructive, .alert: NoteAmber.ink]
        let words = actions.money.isEmpty ? Text(money.title) : titleWithArrow(money.title, "chevron.down", color: quiet)
        let row = TaskRow(icon: money.symbol, iconColor: signs[money.tone] ?? quiet) { words.foregroundStyle(ink) }
        if actions.money.isEmpty {
            row
        } else {
            Menu { LineActionButtons(actions: actions.money) } label: { row }
                .menuStyle(.button)
                .buttonStyle(.plain)
                .accessibilityLabel(money.title)
        }
    }

    private var isBooked: Bool { values.booked != nil }

    /// The visits say who goes, because it isn't everybody on the task every time.
    private var namesCrews: Bool { hasCrew && values.visits.crewsDiffer(from: values.people) }
    private var peopleAreOnVisits: Bool { namesCrews && values.visits.nameEverybody(of: values.people) }

    private var nextCrew: String? {
        guard namesCrews else { return nil }
        return values.visits.first?.crewText(meUserId: choices.meUserId, locale: appLocale)
    }

    /// Nobody is going to the next visit.
    private var needsPeople: Bool { namesCrews && values.visits.first?.crew.isEmpty == true }

    /// Pressing it changes the visit. One that is over stays as it was.
    @ViewBuilder
    private func bookedRow(_ booked: TaskWhen) -> some View {
        let isOver = values.isVisitOver
        let ink = isOver || needsPeople ? LeadTone.late.ink : BrandColor.ink
        let day = text(isOver || values.isDone ? "thread.leadWasBooked" : "contactsTasks.bookedWhen", ["when": words(booked)])
        let title = [day, nextCrew].compactMap { $0 }.joined(separator: ", ")
        if let next = values.visits.first, let book = actions.book {
            pressable("calendar.badge.clock", title, color: ink) { book(next) }
        } else {
            pressable("calendar.badge.clock", title, color: ink, action: nil)
        }
    }

    @ViewBuilder
    private var when: some View {
        if let booked = values.booked {
            TaskRowWithActions(isLate: values.isVisitOver || needsPeople) {
                bookedRow(booked)
            } actions: {
                if !values.isVisitOver {
                    dateMarks
                } else if let book = actions.book {
                    Button(text("contactsTasks.bookAgain")) { book(nil) }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                }
            }
            LaterVisits(
                visits: values.visits, namesCrews: namesCrews, meUserId: choices.meUserId,
                clock: clock, onOpen: actions.book
            )
        }
        offer
        if let due = values.due {
            // Once somebody is going, its visit is the date to go by, as in the list.
            // Somebody goes after the day it is due, and that day can still be met.
            let isTooLate = !values.isOverdue && values.repeatRule == nil && !values.isDone
                && values.booked.map { $0.day > due.when.day } == true
            let isLate = values.isOverdue && (!isBooked || values.isVisitOver)
            TaskRowWithActions(isLate: isLate) {
                pressable(
                    isTooLate ? "exclamationmark.triangle" : "calendar",
                    text(
                        values.isOverdue ? "thread.leadWasDue" : "contactsTasks.dueWhen",
                        ["when": words(due.when)]
                    ),
                    color: isLate ? LeadTone.late.ink : BrandColor.ink,
                    iconColor: isTooLate ? BrandColor.overdueAmber : nil,
                    action: opens(.due)
                )
            } actions: {
                if !isBooked { dateMarks }
            }
        }
    }

    @ViewBuilder
    private var dateMarks: some View {
        if values.isHeld {
            Text(text("contactsTasks.calendarHold"))
        }
        if values.isConfirmed {
            RecordSign(symbol: "calendar.badge.checkmark", label: text("contactsTasks.confirmed"))
        }
    }

    // MARK: - Who

    /// Off in a one-person business, where every task is theirs.
    private var hasCrew: Bool {
        let active = choices.members.filter { $0.deactivated_at == nil }
        return active.isEmpty || active.count > 1
    }

    private var showsPeople: Bool {
        values.people.count > 1 || (hasCrew && !values.people.isEmpty)
    }

    private var people: some View {
        let names = taskAssigneeSummary(values.people, meUserId: choices.meUserId, locale: appLocale)
        return pressable(
            "person.2",
            names,
            spoken: text("contactsTasks.assignees") + ", " + names,
            action: opens(.people)
        )
    }

    @ViewBuilder
    private var customer: some View {
        if let customer = values.customer {
            TaskRowWithActions {
                VStack(alignment: .leading, spacing: 0) {
                    customerName(customer)
                    // The button stands under the name there, and this belongs to the name.
                    if typeSize.isAccessibilitySize { told }
                }
            } actions: {
                if let say = actions.sayOnMyWay, let step = onMyWayStep(
                    values.onMyWay, locale: appLocale, onTell: values.canTell ? actions.tellThem : nil,
                    onLate: values.canRunLate ? actions.runLate : nil, onChoose: say
                ) {
                    NextStepButton(step: step, tone: .plain)
                }
                if let openConversation = actions.openConversation {
                    TaskRowIconButton(
                        title: text("contactsTasks.openTheConversation"), icon: "bubble.left", action: openConversation
                    )
                }
                if let setCustomer = actions.setCustomer {
                    TaskRowIconButton(title: text("contactsTasks.removeCustomer"), icon: "xmark") { setCustomer(nil) }
                }
            }
            if !typeSize.isAccessibilitySize { told }
        }
        if let reminder = values.reminder, let setReminder = actions.setReminder {
            Toggle(isOn: Binding(get: { reminder.isOn }, set: { setReminder($0) })) {
                TaskRow(icon: "bell") {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(text("contactsTasks.remindCustomer"))
                        if let news = reminder.news {
                            Text(news)
                                .font(.golos(13))
                                .foregroundStyle(BrandColor.muted600)
                        }
                    }
                }
            }
            .tint(BrandColor.accentMark)
        }
    }

    @ViewBuilder
    private var told: some View {
        if let told = values.told {
            // Close under the name, so it is about them and not about the address.
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                if let sign = told.sign {
                    Image(systemName: sign)
                        .font(.scaled(IconSize.small))
                        .accessibilityHidden(true)
                }
                Text(told.words)
                    .font(.golos(13, weight: told.state == .holds ? .regular : .medium))
            }
            .foregroundStyle(told.ink)
            .multilineTextAlignment(.leading)
            .padding(.leading, TypeScale.scaledValue(for: 22) + 12)
            .padding(.top, -3)
            .padding(.bottom, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func customerName(_ customer: TaskCustomer) -> some View {
        if let openCustomer = actions.openCustomer {
            pressable("person", customer.name, action: openCustomer)
        } else if actions.setCustomer != nil {
            pressable("person", customer.name) { sheet = .customer }
        } else {
            TaskRow(icon: "person") { Text(customer.name) }
        }
    }

    // MARK: - Where and what

    private var address: some View {
        TaskRowWithActions {
            TaskRow(icon: "mappin.and.ellipse", verticalPadding: 0) {
                VStack(alignment: .leading, spacing: 2) {
                    TaskTextField(
                        value: values.address,
                        name: text("contactsTasks.address"),
                        offer: text("contactsTasks.addAddress"),
                        limit: taskAddressMax,
                        savesWhileTyping: isForm,
                        startsFocused: typing == .address,
                        isReadOnly: isReadOnly,
                        onSave: { text, _ in actions.setAddress(text) }
                    )
                    .textInputAutocapitalization(.words)
                    if let source = values.addressSource {
                        Text(source)
                            .font(.golos(13))
                            .foregroundStyle(BrandColor.muted600)
                    }
                }
            }
        } actions: {
            if !isForm, !values.address.isBlank, let url = routeURL([values.address]) {
                Link(text("contactsTasks.directions"), destination: url)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
        }
    }

    private var notes: some View {
        TaskRow(icon: "text.alignleft", verticalPadding: 0) {
            TaskTextField(
                value: values.notes,
                name: text("contactsTasks.detailsField"),
                offer: text("contactsTasks.addDetails"),
                limit: taskDescriptionMax,
                isMultiline: true,
                savesWhileTyping: isForm,
                startsFocused: typing == .notes,
                isReadOnly: isReadOnly,
                references: choices.searchReferences,
                onSave: actions.setNotes
            )
        }
    }

    // MARK: - Priority, repeat and tags

    @ViewBuilder
    private var priority: some View {
        if values.priority.isFlagged {
            priorityMenu {
                TaskRow(icon: values.priority.symbol, iconColor: values.priority.ink) {
                    Text(text(values.priority.labelKey))
                        .font(.golos(15, weight: .semibold))
                        .foregroundStyle(values.priority.ink)
                }
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder
    private var extras: some View {
        if let last = values.lastOne {
            OtherTaskRow(
                task: last, icon: "clock.arrow.circlepath",
                text: text("contactsTasks.lastDone", ["when": words(last.when)])
            )
        }
        if let next = values.nextOne {
            OtherTaskRow(task: next, icon: "repeat", text: text("contactsTasks.nextOne", ["when": words(next.when)]))
        } else if let rule = values.repeatRule {
            repeatMenu {
                TaskRow(icon: "repeat") { Text(taskRepeatDetailLine(rule, locale: appLocale)) }
            }
            .buttonStyle(.plain)
        }
        if !values.labels.isEmpty {
            TaskRow(icon: "tag", verticalPadding: 0) {
                WrappingRows(spacing: 8) {
                    ForEach(values.labels, id: \.id) { tagChip($0) }
                    if !isReadOnly {
                        Button { sheet = .tag } label: {
                            TaskAddLabel(title: text("contactsTasks.addLabel"), icon: "plus")
                        }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                    }
                }
            }
        }
    }

    private var offers: some View {
        WrappingRows(spacing: 8) {
            if !isBooked || !values.visits.isEmpty, let book = actions.book {
                Button { book(nil) } label: {
                    TaskAddLabel(
                        title: text(isBooked ? "contactsTasks.planAddDay" : "contactsTasks.bookTime"),
                        icon: "calendar.badge.clock"
                    )
                }
            }
            if offersDue {
                Button { sheet = .due } label: {
                    TaskAddLabel(title: text("contactsTasks.addDueDate"), icon: "calendar")
                }
            }
            if hasCrew, !values.isDone, !peopleAreOnVisits, values.people.isEmpty {
                Button { sheet = .people } label: {
                    TaskAddLabel(title: text("contactsTasks.assignSomeone"), icon: "person.2")
                }
            }
            if let ask = actions.askForWork {
                Button { ask.actions.first?.onSelect() } label: {
                    TaskAddLabel(title: ask.label, icon: "banknote")
                }
                .disabled(ask.isBusy)
                .opacity(ask.isBusy ? 0 : 1)
                .accessibilityHidden(ask.isBusy)
            }
            if values.repeatRule == nil {
                if !values.isDone {
                    repeatMenu { TaskAddLabel(title: text("contactsTasks.repeat"), icon: "repeat") }
                } else if !againWaits, let again = actions.again {
                    againMenu(again) { TaskAddLabel(title: text("contactsTasks.doAgain"), icon: "repeat") }
                }
            }
            if hasMore {
                Menu { more } label: { TaskAddLabel(title: text("contactsTasks.addMore"), icon: "plus") }
            }
        }
        .menuStyle(.button)
        .buttonStyle(.secondary)
        .controlSize(.small)
    }

    /// A task that isn't made yet has no visit to book, so the day it's due comes first.
    private var offersDue: Bool { isForm && values.due == nil }

    /// Money comes first, so with something else to hold it waits behind "More".
    private var againWaits: Bool {
        values.isDone && values.repeatRule == nil && actions.askForWork != nil && hasMore
    }

    private var hasMore: Bool {
        let isComplete = !values.address.isEmpty && !values.notes.isEmpty && !values.labels.isEmpty
        let hasCustomer = values.customer != nil || actions.setCustomer == nil
        guard isComplete, hasCustomer else { return true }
        return !values.isDone && (values.due == nil || !values.priority.isFlagged || actions.addChecklist != nil)
    }

    /// What few tasks need, out of the way until it's asked for.
    @ViewBuilder
    private var more: some View {
        if againWaits, let again = actions.again {
            againMenu(again) { Label(text("contactsTasks.doAgain"), systemImage: "repeat") }
        }
        if !values.isDone, let addChecklist = actions.addChecklist {
            Button(text("contactsTasks.checklist"), systemImage: "checklist", action: addChecklist)
        }
        if values.due == nil, !offersDue, !values.isDone {
            Button(text("contactsTasks.addDueDate"), systemImage: "calendar") { sheet = .due }
        }
        if values.customer == nil, actions.setCustomer != nil {
            Button(text("contactsTasks.addCustomer"), systemImage: "person") { sheet = .customer }
        }
        if values.address.isEmpty {
            Button(text("contactsTasks.addAddress"), systemImage: "mappin.and.ellipse") { typing = .address }
        }
        if values.notes.isEmpty {
            Button(text("contactsTasks.addDetails"), systemImage: "text.alignleft") { typing = .notes }
        }
        if !values.priority.isFlagged, !values.isDone {
            priorityMenu { Label(text("contactsTasks.priority"), systemImage: "flag") }
        }
        if values.labels.isEmpty {
            Button(text("contactsTasks.label"), systemImage: "tag") { sheet = .tag }
        }
    }

    @ViewBuilder
    private func priorityMenu<Shown: View>(@ViewBuilder label: () -> Shown) -> some View {
        let chosen = values.priority.isFlagged ? values.priority : .normal
        let shown = label()
        if isReadOnly {
            shown
        } else {
            Menu {
                ForEach([TaskPriority.urgent, .high, .normal]) { choice in
                    Toggle(
                        text(choice.labelKey),
                        isOn: Binding(get: { choice == chosen }, set: { _ in actions.setPriority(choice) })
                    )
                }
            } label: {
                shown
            }
        }
    }

    @ViewBuilder
    private func repeatMenu<Shown: View>(@ViewBuilder label: () -> Shown) -> some View {
        let shown = label()
        if isReadOnly {
            shown
        } else {
            Menu {
                ForEach(TaskRepeatChoice.allCases, id: \.self) { choice in
                    Button(text(choice.labelKey)) { repeats(choice.draft) }
                }
                Button(text("contactsTasks.repeatCustom")) { openCustomRepeat() }
                if values.repeatRule != nil {
                    Button(text("contactsTasks.repeatStop")) { actions.setRepeat(nil, nil) }
                }
            } label: {
                shown
            }
        }
    }

    /// Finished work that is worth doing again later: a yearly service, a check after the winter.
    private func againMenu<Shown: View>(
        _ again: @escaping @MainActor (Int) -> Void,
        @ViewBuilder label: () -> Shown
    ) -> some View {
        let shown = label()
        return Menu {
            ForEach(taskAgainAfter, id: \.self) { months in
                Button(
                    months == 12
                        ? text("contactsTasks.everyYear")
                        : text("contactsTasks.againMonths", ["count": String(months)])
                ) { again(months) }
            }
        } label: {
            shown
        }
    }

    private func openCustomRepeat() { sheet = .customRepeat }

    /// The day a repeat counts from: the due date, else the day it is booked, else today.
    private var countsFrom: String {
        values.due?.day ?? max(values.booked?.day ?? "", clock.today)
    }

    private func repeats(_ draft: TaskRepeatDraft) {
        let first = values.due == nil ? draft.firstDay(today: countsFrom) : nil
        actions.setRepeat(draft, first.map { TaskDue(day: $0) })
    }

    @ViewBuilder
    private func tagChip(_ label: TaskLabel) -> some View {
        let chip = HStack(spacing: 6) {
            Text(label.name)
                .font(.golos(14))
            if !isReadOnly {
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(BrandColor.insetDeep, in: Capsule())
        .frame(minHeight: 44)
        if isReadOnly {
            chip
        } else {
            Button { actions.removeTag(label) } label: { chip.contentShape(Rectangle()) }
                .buttonStyle(.plain)
                .accessibilityLabel(text("contactsTasks.labelRemove", ["name": label.name]))
        }
    }

    // MARK: - Sheets

    @ViewBuilder
    private func sheetContent(_ sheet: Sheet) -> some View {
        switch sheet {
        case .due:
            TaskDueSheet(initial: values.due, clock: clock, onSave: actions.setDue)
        case .people:
            TaskAssigneesSheet(
                members: choices.members,
                meUserId: choices.meUserId,
                initial: values.people.map(\.id),
                titleKey: "contactsTasks.assigneesTitle",
                allowEmpty: true,
                onApply: actions.setPeople
            )
        case .customer:
            TaskCustomerSheet(search: choices.searchCustomers) { actions.setCustomer?($0) }
        case .tag:
            TaskTagSheet(
                tags: choices.tags,
                taken: values.labels.map(\.name),
                onPick: actions.addTag,
                onCreate: actions.createTag
            )
        case .customRepeat:
            customRepeat
        }
    }

    private var customRepeat: some View {
        TaskRepeatSheet(
            initial: values.repeatRule.map { TaskRepeatDraft(rule: $0, due: countsFrom) }
                ?? TaskRepeatDraft.starting(hasCustomer: values.customer != nil),
            countsFrom: countsFrom,
            canPause: values.isRepeatSaved,
            textingCustomer: choices.textingCustomer,
            onSave: repeats
        )
    }
}
