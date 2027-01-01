import SwiftUI

/// The day a task is due, and a time when it has one. Nothing is saved until it closes with an answer.
struct TaskDueSheet: View {
    let initial: TaskDue?
    let clock: TaskClock
    let onSave: @MainActor (TaskDue?) -> Void

    @State private var due: TaskDue

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    init(initial: TaskDue?, clock: TaskClock, onSave: @escaping @MainActor (TaskDue?) -> Void) {
        self.initial = initial
        self.clock = clock
        self.onSave = onSave
        _due = State(initialValue: initial ?? TaskDue(day: clock.today))
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    quickDays
                    calendar
                    time
                    if initial != nil {
                        Button(text("contactsTasks.removeDate")) { finish(nil) }
                            .buttonStyle(.secondary)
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
            .navigationTitle(text("contactsTasks.dueDate"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }
                }
                SheetMainAction {
                    Button(text("contactsTasks.dueDone")) { finish(due) }
                }
            }
        }
        .presentationDetents([.large])
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func finish(_ next: TaskDue?) {
        if next != initial { onSave(next) }
        dismiss()
    }

    private var quickDays: some View {
        WrappingRows(spacing: 8) {
            ForEach(quickDueDays(from: clock.today), id: \.choice) { choice, day in
                quickDay(choice.labelKey, day)
            }
        }
    }

    /// One press is the whole answer.
    private func quickDay(_ key: String, _ day: String) -> some View {
        TaskChoiceChip(title: text(key), selected: initial?.day == day) {
            finish(TaskDue.on(day, keeping: due.at, clock: clock))
        }
    }

    private var calendar: some View {
        DatePicker(
            text("contactsTasks.dueDate"),
            selection: Binding(
                get: { taskDay(due.day) ?? clock.now },
                set: { due = TaskDue.on(taskDateKey($0), sameTimeAs: due.at, clock: clock) }
            ),
            displayedComponents: [.date]
        )
        .datePickerStyle(.graphical)
        // Grey, the day that is chosen looks like one that can't be.
        .tint(BrandColor.ink)
        .environment(\.locale, Locale(identifier: appLocale))
    }

    @ViewBuilder
    private var time: some View {
        Toggle(
            text("contactsTasks.dueTime"),
            isOn: Binding(
                get: { due.at != nil },
                set: { due = TaskDue.on(due.day, sameTimeAs: $0 ? usualTime : nil, clock: clock) }
            )
        )
        .tint(BrandColor.accentMark)
        .frame(minHeight: 44)
        if let at = due.at {
            DatePicker(
                text("contactsTasks.dueTime"),
                selection: Binding(get: { at }, set: { due = TaskDue(at: $0, clock: clock) }),
                displayedComponents: [.hourAndMinute]
            )
            .labelsHidden()
            .environment(\.locale, Locale(identifier: appLocale))
            .environment(\.timeZone, clock.timeZone)
            .frame(minHeight: 44)
            ZoneLine(zone: clock.timeZone)
        }
    }

    /// Nine in the morning, until somebody says otherwise.
    private var usualTime: Date? {
        clock.calendar.date(bySettingHour: 9, minute: 0, second: 0, of: clock.now)
    }
}
