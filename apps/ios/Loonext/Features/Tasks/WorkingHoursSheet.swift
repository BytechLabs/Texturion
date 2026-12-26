import SwiftUI

/// The days and times one person works.
struct WorkingHoursSheet: View {
    let person: PlannerPerson
    /// Nil goes back to the workspace's hours. Returns what went wrong, if anything.
    let onSave: @MainActor ([DayForm]?) async -> String?

    @State private var days: [DayForm]
    @State private var saving = false
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(person: PlannerPerson, onSave: @escaping @MainActor ([DayForm]?) async -> String?) {
        self.person = person
        self.onSave = onSave
        _days = State(initialValue: hasBusinessHours(person.hours) ? toFormState(person.hours) : usualWeek())
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach($days, id: \.weekday) { $day in
                        WeekdayRow(day: $day, enabled: !saving, closedKey: "contactsTasks.planNeverWorks")
                    }
                    InlineError(failure)
                    if person.own_hours {
                        Button(text("contactsTasks.planCompanyHours")) { save(nil) }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                            .frame(minHeight: 44)
                            .disabled(saving)
                            .padding(.top, 10)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle(text("contactsTasks.planHoursTitle", ["name": person.shownName(locale: appLocale)]))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }.disabled(saving)
                }
                SheetMainAction {
                    Button(text(saving ? "common.saving" : "common.save")) { save(days) }.disabled(!valid || saving)
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(saving)
    }

    private var valid: Bool {
        days.allSatisfy { !$0.enabled || isValidDayWindow(open: $0.open, close: $0.close) }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func save(_ hours: [DayForm]?) {
        saving = true
        Task {
            failure = await onSave(hours)
            saving = false
        }
    }
}
