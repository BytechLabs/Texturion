import SwiftUI

/// The days somebody is away: press one, or the first and the last.
struct TimeOffSheet: View {
    let opened: PlannerWeek
    /// Whose days off can be changed here: everybody's, or only one's own.
    let people: [PlannerPerson]
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    /// Both return what went wrong, if anything.
    let onSave: @MainActor (PlannerPerson, _ from: String, _ to: String) async -> String?
    let onRemove: @MainActor (PlannerPerson, TimeOff) async -> String?
    /// Nil for somebody who can't change people's hours.
    let onHours: (@MainActor (PlannerPerson) -> Void)?

    @State private var chosen: String
    @State private var picked: [String] = []
    @State private var more: [PlannerWeek] = []
    @State private var saving = false
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        opened: PlannerWeek,
        people: [PlannerPerson],
        startWith: String,
        loadWeek: @escaping @MainActor (String) async throws -> PlannerWeek,
        onSave: @escaping @MainActor (PlannerPerson, _ from: String, _ to: String) async -> String?,
        onRemove: @escaping @MainActor (PlannerPerson, TimeOff) async -> String?,
        onHours: (@MainActor (PlannerPerson) -> Void)?
    ) {
        self.opened = opened
        self.people = people
        self.loadWeek = loadWeek
        self.onSave = onSave
        self.onRemove = onRemove
        self.onHours = onHours
        _chosen = State(initialValue: startWith)
    }

    private var person: PlannerPerson? { people.first { $0.id == chosen } ?? people.first }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    if people.count > 1 { whoSection }
                    Text(text("contactsTasks.planTimeOffHint"))
                        .font(.golos(15))
                        .foregroundStyle(BrandColor.muted600)
                    BookingDays(
                        opened: opened,
                        more: $more,
                        loadWeek: loadWeek,
                        people: person.map { [$0.id] } ?? [],
                        dates: picked,
                        isOpen: { $0 >= opened.today }
                    ) { picked = PlannerClock.daysPicked(picked, pressing: $0) }
                    if let person { coming(person) }
                    InlineError(failure)
                    if let onHours, let person {
                        Button(text("contactsTasks.planWeeklyHours")) { onHours(person) }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                            .frame(minHeight: 44)
                            .disabled(saving)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle(text("contactsTasks.planTimeOff"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(text("common.cancel")) { dismiss() }.disabled(saving)
                }
                SheetMainAction {
                    Button(text(saving ? "common.saving" : "common.save"), action: save)
                        .disabled(saving || picked.isEmpty)
                        .accessibilityLabel(saveLabel)
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(saving)
    }

    private var saveLabel: String {
        guard let first = picked.first, let last = picked.last else { return text("common.save") }
        return text("contactsTasks.planTimeOffSave", ["days": label(first, last)])
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func label(_ from: String, _ to: String) -> String {
        from == to
            ? TimestampFormat.weekdayDate(PlannerClock.day(from), includeYear: false, locale: appLocale, timeZone: .gmt)
            : TimestampFormat.dayRange(PlannerClock.day(from), PlannerClock.day(to), locale: appLocale, timeZone: .gmt)
    }

    private var whoSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            FieldLabel(text("contactsTasks.planWho"))
            SelectField(
                options: people.map { SelectOption($0.id, title: $0.shownName(locale: appLocale)) },
                selected: person?.id ?? chosen,
                label: text("contactsTasks.planWho"),
                fillsWidth: true
            ) { id in
                chosen = id
                picked = []
            }
        }
    }

    @ViewBuilder
    private func coming(_ person: PlannerPerson) -> some View {
        let days = (person.time_off ?? []).filter { $0.to >= opened.today }
        if !days.isEmpty {
            VStack(spacing: 6) {
                ForEach(days) { row($0, of: person) }
            }
        }
    }

    private func row(_ off: TimeOff, of person: PlannerPerson) -> some View {
        let days = label(off.from, off.to)
        return ZStack(alignment: .trailing) {
            AwayBand(label: days)
            Button { send { await onRemove(person, off) } } label: {
                Image(systemName: "trash")
                    .font(.scaled(IconSize.standard, weight: .semibold))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .disabled(saving)
            .accessibilityLabel(text("contactsTasks.planTimeOffRemove", ["days": days]))
        }
    }

    private func save() {
        guard let person, let first = picked.first, let last = picked.last else { return }
        send { await onSave(person, first, last) }
    }

    private func send(_ work: @escaping @MainActor () async -> String?) {
        saving = true
        Task {
            failure = await work()
            saving = false
        }
    }
}
