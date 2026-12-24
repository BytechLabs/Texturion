import SwiftUI

/// The day a task is due, and a time when it has one. Nothing is saved until it closes with an answer.
struct TaskDueSheet: View {
    let initial: TaskDue?
    let onSave: @MainActor (TaskDue?) -> Void

    @State private var due: TaskDue

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    init(initial: TaskDue?, onSave: @escaping @MainActor (TaskDue?) -> Void) {
        self.initial = initial
        self.onSave = onSave
        _due = State(initialValue: initial ?? TaskDue(day: taskDateKey(Date())))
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
                            .foregroundStyle(BrandColor.muted600)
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
                ToolbarItem(placement: .cancellationAction) {
                    Button(text("common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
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
        let today = taskDateKey(Date())
        return WrappingRows(spacing: 8) {
            quickDay("contactsTasks.today", today)
            quickDay("contactsTasks.tomorrow", PlannerClock.shift(today, by: 1))
            quickDay("contactsTasks.nextWeek", nextMonday(after: today))
        }
    }

    /// One press is the whole answer, and a time already set stays.
    private func quickDay(_ key: String, _ day: String) -> some View {
        TaskChoiceChip(title: text(key), selected: initial?.day == day) {
            finish(TaskDue.on(day, sameTimeAs: due.at))
        }
    }

    private var calendar: some View {
        DatePicker(
            text("contactsTasks.dueDate"),
            selection: Binding(
                get: { taskDay(due.day) ?? Date() },
                set: { due = TaskDue.on(taskDateKey($0), sameTimeAs: due.at) }
            ),
            displayedComponents: [.date]
        )
        .datePickerStyle(.graphical)
        .environment(\.locale, Locale(identifier: appLocale))
    }

    @ViewBuilder
    private var time: some View {
        Toggle(
            text("contactsTasks.dueTime"),
            isOn: Binding(
                get: { due.at != nil },
                set: { due = TaskDue.on(due.day, sameTimeAs: $0 ? usualTime : nil) }
            )
        )
        .frame(minHeight: 44)
        if let at = due.at {
            DatePicker(
                text("contactsTasks.dueTime"),
                selection: Binding(get: { at }, set: { due = TaskDue(at: $0) }),
                displayedComponents: [.hourAndMinute]
            )
            .labelsHidden()
            .environment(\.locale, Locale(identifier: appLocale))
            .frame(minHeight: 44)
        }
    }

    /// Nine in the morning, until somebody says otherwise.
    private var usualTime: Date? {
        Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: Date())
    }
}
