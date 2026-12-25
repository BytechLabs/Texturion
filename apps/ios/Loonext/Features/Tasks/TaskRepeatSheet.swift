import SwiftUI

/// The repeats most tasks want, chosen in one press.
enum TaskRepeatChoice: CaseIterable {
    case everyDay, everyWeek, everyTwoWeeks, everyMonth, everyYear

    var labelKey: String {
        switch self {
        case .everyDay: return "contactsTasks.everyDay"
        case .everyWeek: return "contactsTasks.everyWeek"
        case .everyTwoWeeks: return "contactsTasks.everyTwoWeeks"
        case .everyMonth: return "contactsTasks.everyMonth"
        case .everyYear: return "contactsTasks.everyYear"
        }
    }

    var draft: TaskRepeatDraft {
        switch self {
        case .everyDay: return TaskRepeatDraft(unit: TaskRepeatUnit.day)
        case .everyWeek: return TaskRepeatDraft(unit: TaskRepeatUnit.week)
        case .everyTwoWeeks: return TaskRepeatDraft(unit: TaskRepeatUnit.week, every: 2)
        case .everyMonth: return TaskRepeatDraft(unit: TaskRepeatUnit.month)
        case .everyYear: return TaskRepeatDraft(unit: TaskRepeatUnit.year)
        }
    }
}

/// Every part of a repeat, for the ones the short list doesn't cover.
struct TaskRepeatSheet: View {
    /// The day the repeat counts from: the task's due date, or today.
    let countsFrom: String
    /// A repeat that is already saved can be paused.
    let canPause: Bool
    /// Whose visits can be texted about. Nil when the task has no conversation.
    let textingCustomer: String?
    let onSave: @MainActor (TaskRepeatDraft) -> Void

    @State private var draft: TaskRepeatDraft

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    init(
        initial: TaskRepeatDraft,
        countsFrom: String,
        canPause: Bool,
        textingCustomer: String?,
        onSave: @escaping @MainActor (TaskRepeatDraft) -> Void
    ) {
        self.countsFrom = countsFrom
        self.canPause = canPause
        self.textingCustomer = textingCustomer
        self.onSave = onSave
        _draft = State(initialValue: initial)
    }

    private var isSchedule: Bool { draft.kind == TaskRepeatKind.schedule }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    kindPicker
                    every
                    if isSchedule { scheduleDays }
                    ends
                    if isSchedule, let textingCustomer { textToggle(textingCustomer) }
                    if canPause {
                        Toggle(text("contactsTasks.repeatPause"), isOn: $draft.paused)
                            .tint(BrandColor.accentMark)
                            .frame(minHeight: 44)
                    }
                }
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle(text("contactsTasks.repeat"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }
                }
                SheetMainAction {
                    Button(text("common.save")) {
                        onSave(draft)
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.large])
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func section<Content: View>(_ key: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(text(key))
                .font(.golos(15, weight: .medium))
            content()
        }
    }

    private var kindPicker: some View {
        SegmentedControl(
            options: [
                SegmentedOption(TaskRepeatKind.schedule, title: text("contactsTasks.repeatKindSchedule")),
                SegmentedOption(TaskRepeatKind.afterDone, title: text("contactsTasks.repeatKindAfterDone")),
            ],
            selected: draft.kind,
            label: text("contactsTasks.repeat"),
            minSegmentHeight: 44,
            labelLines: 2
        ) { kind in
            draft.setKind(kind)
        }
    }

    // MARK: - How often

    private var every: some View {
        section("contactsTasks.repeatEveryLabel") {
            Stepper(value: $draft.every, in: 1 ... 99) {
                Text(String(draft.every)).monospacedDigit()
            }
            .frame(minHeight: 44)
            .accessibilityLabel(text("contactsTasks.repeatEveryLabel"))
            .accessibilityValue(String(draft.every))
            WrappingRows(spacing: 8) {
                ForEach(TaskRepeatDraft.units(for: draft.kind), id: \.self) { unit in
                    TaskChoiceChip(title: text(unitKey(unit)), selected: draft.unit == unit) {
                        draft.unit = unit
                    }
                }
            }
        }
    }

    private func unitKey(_ unit: String) -> String {
        switch unit {
        case TaskRepeatUnit.week: return "contactsTasks.repeatUnitWeeks"
        case TaskRepeatUnit.month: return "contactsTasks.repeatUnitMonths"
        case TaskRepeatUnit.year: return "contactsTasks.repeatUnitYears"
        default: return "contactsTasks.repeatUnitDays"
        }
    }

    // MARK: - Which days

    @ViewBuilder
    private var scheduleDays: some View {
        if draft.unit == TaskRepeatUnit.week {
            section("contactsTasks.repeatDays") { weekdayChips }
        } else if draft.unit == TaskRepeatUnit.month {
            VStack(alignment: .leading, spacing: 8) {
                TaskChoiceChip(title: onDayTitle, selected: draft.monthMode == .day) {
                    draft.monthMode = .day
                }
                TaskChoiceChip(title: onNthTitle, selected: draft.monthMode == .nth) {
                    draft.monthMode = .nth
                }
            }
        }
    }

    private static let weekdayKeys = [
        "contactsTasks.weekdayMon", "contactsTasks.weekdayTue", "contactsTasks.weekdayWed",
        "contactsTasks.weekdayThu", "contactsTasks.weekdayFri", "contactsTasks.weekdaySat",
        "contactsTasks.weekdaySun",
    ]

    /// The day the task is due, until somebody picks others.
    private var weekdays: [Int] {
        draft.weekdays.isEmpty ? [isoWeekday(anchor)] : draft.weekdays
    }

    private var weekdayChips: some View {
        let chosen = weekdays
        return WrappingRows(spacing: 8) {
            ForEach(1 ... 7, id: \.self) { day in
                TaskChoiceChip(
                    title: text(Self.weekdayKeys[day - 1]),
                    selected: chosen.contains(day)
                ) {
                    toggleWeekday(day)
                }
            }
        }
    }

    private func toggleWeekday(_ day: Int) {
        let chosen = weekdays
        draft.weekdays = chosen.contains(day)
            ? chosen.filter { $0 != day }
            : (chosen + [day]).sorted()
    }

    private var anchor: Date { taskDay(countsFrom) ?? Date() }

    private var onDayTitle: String {
        text("contactsTasks.repeatOnDay", ["date": PlannerClock.dayNumber(countsFrom)])
    }

    private var onNthTitle: String {
        text("contactsTasks.repeatOnNth", [
            "nth": repeatOrdinal(TaskRepeatDraft.nthOfMonth(anchor), locale: appLocale),
            "day": repeatWeekdayName(isoWeekday(anchor), locale: appLocale) ?? "",
        ])
    }

    // MARK: - When it ends

    private var ends: some View {
        section("contactsTasks.repeatEnds") {
            WrappingRows(spacing: 8) {
                endsChip("never", "contactsTasks.repeatEndsNever")
                endsChip("on", "contactsTasks.repeatEndsOn")
                endsChip("after", "contactsTasks.repeatEndsAfter")
            }
            if draft.endsKind == "on" {
                DatePicker(
                    text("contactsTasks.repeatEndsOn"),
                    selection: $draft.endsOn,
                    in: anchor...,
                    displayedComponents: [.date]
                )
                .labelsHidden()
                .environment(\.locale, Locale(identifier: appLocale))
                .frame(minHeight: 44)
            } else if draft.endsKind == "after" {
                Stepper(value: $draft.endsAfter, in: 1 ... 999) {
                    Text(text("contactsTasks.repeatTimes", ["count": String(draft.endsAfter)]))
                }
                .frame(minHeight: 44)
            }
        }
    }

    private func endsChip(_ kind: String, _ key: String) -> some View {
        TaskChoiceChip(title: text(key), selected: draft.endsKind == kind) {
            draft.endsKind = kind
            draft.endsOn = max(draft.endsOn, anchor)
        }
    }

    private func textToggle(_ customer: String) -> some View {
        Toggle(
            customer.isEmpty
                ? text("contactsTasks.repeatTextEveryVisit")
                : text("contactsTasks.repeatTextCustomer", ["name": customer]),
            isOn: Binding(
                get: { draft.remindCustomer ?? false },
                set: { draft.remindCustomer = $0 }
            )
        )
        .tint(BrandColor.accentMark)
        .frame(minHeight: 44)
    }
}
