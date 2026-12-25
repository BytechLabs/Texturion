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

/// What a task says about itself, before and after it exists.
struct TaskFieldValues {
    var booked: TaskWhen?
    var due: TaskDue?
    /// Late, and still open.
    var isOverdue = false
    var isHeld = false
    var isConfirmed = false
    var people: [AssigneeFace] = []
    var customer: TaskCustomer?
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
}

/// What pressing each row does. A nil one leaves its row, or that part of it, out.
struct TaskFieldActions {
    var openPlanner: (@MainActor () -> Void)?
    /// Set once the visit is over and the task is still open.
    var bookAgain: (@MainActor () -> Void)?
    let setDue: @MainActor (TaskDue?) -> Void
    let setPeople: @MainActor ([String]) -> Void
    /// Nil when the text or call a task came from decides its customer.
    var setCustomer: (@MainActor (Contact?) -> Void)?
    var openCustomer: (@MainActor () -> Void)?
    var openConversation: (@MainActor () -> Void)?
    var setReminder: (@MainActor (Bool) -> Void)?
    /// Left out once there is a checklist, and before the task exists.
    var addChecklist: (@MainActor () -> Void)?
    let setAddress: @MainActor (String) -> Void
    let setNotes: @MainActor (String) -> Void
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

/// The five things every task is asked for are always here; the rest is a small button until
/// it's used. New task and the task itself both draw this, so a task looks the same before
/// and after it exists.
struct TaskFields: View {
    let values: TaskFieldValues
    let actions: TaskFieldActions
    let choices: TaskFieldChoices
    /// A form sends everything at once, so it reads each letter.
    var isForm = false

    private enum Sheet: String, Identifiable {
        case due, people, customer, tag, customRepeat
        var id: String { rawValue }
    }

    @State private var sheet: Sheet?
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            when
            if showsPeople { people }
            customer
            address
            notes
            extras
            offers
        }
        .sheet(item: $sheet) { sheetContent($0) }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func words(_ when: TaskWhen) -> String {
        formatWhen(when, now: Date(), underHeading: false, locale: appLocale)
    }

    /// A row that opens something. `isOffer` greys what isn't there yet.
    private func pressable(
        _ icon: String,
        _ title: String,
        spoken: String? = nil,
        isOffer: Bool = false,
        color: Color = BrandColor.ink,
        action: @escaping @MainActor () -> Void
    ) -> some View {
        Button(action: action) {
            TaskRow(icon: icon) {
                Text(title).foregroundStyle(isOffer ? BrandColor.muted600 : color)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(spoken ?? title)
    }

    // MARK: - When

    private var isBooked: Bool { values.booked != nil }

    @ViewBuilder
    private var when: some View {
        if let openPlanner = actions.openPlanner {
            TaskRowWithActions {
                pressable(
                    "calendar.badge.clock",
                    values.booked.map { text("contactsTasks.bookedWhen", ["when": words($0)]) }
                        ?? text("contactsTasks.bookTime"),
                    isOffer: !isBooked,
                    action: openPlanner
                )
            } actions: {
                if let bookAgain = actions.bookAgain {
                    Button(text("contactsTasks.bookAgain"), action: bookAgain)
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                } else if isBooked {
                    dateMarks
                }
            }
        }
        if values.due != nil || !isBooked {
            TaskRowWithActions {
                pressable(
                    "calendar",
                    values.due.map { text("contactsTasks.dueWhen", ["when": words($0.when)]) }
                        ?? text("contactsTasks.addDueDate"),
                    isOffer: values.due == nil,
                    color: values.isOverdue ? BrandColor.overdueAmber : BrandColor.ink
                ) { sheet = .due }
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
            Text(text("contactsTasks.confirmed"))
                .foregroundStyle(BrandColor.olive)
        }
    }

    // MARK: - Who

    /// Off in a one-person business, where every task is theirs.
    private var showsPeople: Bool {
        let active = choices.members.filter { $0.deactivated_at == nil }
        return active.isEmpty || active.count > 1 || values.people.count > 1
    }

    private var people: some View {
        let names = taskAssigneeSummary(values.people, meUserId: choices.meUserId, locale: appLocale)
        let isEmpty = values.people.isEmpty
        return pressable(
            "person.2",
            isEmpty ? text("contactsTasks.assignSomeone") : names,
            spoken: isEmpty ? nil : text("contactsTasks.assignees") + ", " + names,
            isOffer: isEmpty
        ) { sheet = .people }
    }

    @ViewBuilder
    private var customer: some View {
        if let customer = values.customer {
            TaskRowWithActions {
                customerName(customer)
            } actions: {
                if let openConversation = actions.openConversation {
                    TaskRowIconButton(
                        title: text("contactsTasks.openTheConversation"), icon: "bubble.left", action: openConversation
                    )
                }
                if let setCustomer = actions.setCustomer {
                    TaskRowIconButton(title: text("contactsTasks.removeCustomer"), icon: "xmark") { setCustomer(nil) }
                }
            }
        } else if actions.setCustomer != nil {
            pressable("person", text("contactsTasks.addCustomer"), isOffer: true) { sheet = .customer }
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
                        onSave: actions.setAddress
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
            if !values.address.isBlank, let url = routeURL([values.address]) {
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
                name: text("contactsTasks.notesField"),
                offer: text("contactsTasks.addNotes"),
                limit: taskDescriptionMax,
                isMultiline: true,
                savesWhileTyping: isForm,
                references: choices.searchReferences,
                onSave: actions.setNotes
            )
        }
    }

    // MARK: - Priority, repeat and tags

    @ViewBuilder
    private var extras: some View {
        if values.priority.isFlagged {
            priorityMenu {
                TaskRow(icon: "flag") {
                    Text(text(values.priority.labelKey))
                        .foregroundStyle(values.priority == .urgent ? BrandColor.destructive : BrandColor.overdueAmber)
                }
            }
            .buttonStyle(.plain)
        }
        if let rule = values.repeatRule {
            repeatMenu {
                TaskRow(icon: "repeat") { Text(taskRepeatDetailLine(rule, locale: appLocale)) }
            }
            .buttonStyle(.plain)
        }
        if !values.labels.isEmpty {
            TaskRow(icon: "tag", verticalPadding: 0) {
                WrappingRows(spacing: 8) {
                    ForEach(values.labels, id: \.id) { tagChip($0) }
                    Button { sheet = .tag } label: {
                        TaskAddLabel(title: text("contactsTasks.addLabel"), icon: "plus")
                    }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                }
            }
        }
    }

    private var offers: some View {
        WrappingRows(spacing: 8) {
            if let addChecklist = actions.addChecklist {
                Button(action: addChecklist) {
                    TaskAddLabel(title: text("contactsTasks.checklist"), icon: "checklist")
                }
            }
            if values.due == nil, isBooked {
                Button { sheet = .due } label: {
                    TaskAddLabel(title: text("contactsTasks.dueDate"), icon: "calendar")
                }
            }
            if !values.priority.isFlagged {
                priorityMenu { TaskAddLabel(title: text("contactsTasks.priority"), icon: "flag") }
            }
            if values.repeatRule == nil {
                repeatMenu { TaskAddLabel(title: text("contactsTasks.repeat"), icon: "repeat") }
            }
            if values.labels.isEmpty {
                Button { sheet = .tag } label: {
                    TaskAddLabel(title: text("contactsTasks.label"), icon: "tag")
                }
            }
        }
        .menuStyle(.button)
        .buttonStyle(.secondary)
        .controlSize(.small)
    }

    private func priorityMenu<Shown: View>(@ViewBuilder label: () -> Shown) -> some View {
        let chosen = values.priority.isFlagged ? values.priority : .normal
        let shown = label()
        return Menu {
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

    private func repeatMenu<Shown: View>(@ViewBuilder label: () -> Shown) -> some View {
        let shown = label()
        return Menu {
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

    private func openCustomRepeat() { sheet = .customRepeat }

    /// The day a repeat counts from: the due date, else the day it is booked, else today.
    private var countsFrom: String {
        values.due?.day ?? max(values.booked?.day ?? "", taskDateKey(Date()))
    }

    private func repeats(_ draft: TaskRepeatDraft) {
        let first = values.due == nil ? draft.firstDay(today: countsFrom) : nil
        actions.setRepeat(draft, first.map { TaskDue(day: $0) })
    }

    private func tagChip(_ label: TaskLabel) -> some View {
        Button { actions.removeTag(label) } label: {
            HStack(spacing: 6) {
                Text(label.name)
                    .font(.golos(14))
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(BrandColor.insetDeep, in: Capsule())
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(text("contactsTasks.labelRemove", ["name": label.name]))
    }

    // MARK: - Sheets

    @ViewBuilder
    private func sheetContent(_ sheet: Sheet) -> some View {
        switch sheet {
        case .due:
            TaskDueSheet(initial: values.due, onSave: actions.setDue)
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
