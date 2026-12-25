import SwiftUI

/// The days somebody is away: press one, or the first and the last.
struct TimeOffSheet: View {
    let opened: PlannerWeek
    let person: PlannerPerson
    let loadWeek: @MainActor (String) async throws -> PlannerWeek
    /// Both return what went wrong, if anything.
    let onSave: @MainActor (_ from: String, _ to: String) async -> String?
    let onRemove: @MainActor (TimeOff) async -> String?
    /// Nil for somebody who can't change people's hours.
    let onHours: (@MainActor () -> Void)?

    @State private var picked: [String] = []
    @State private var more: [PlannerWeek] = []
    @State private var saving = false
    @State private var failure: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Text(text("contactsTasks.planTimeOffHint"))
                        .font(.golos(15))
                        .foregroundStyle(BrandColor.muted600)
                    BookingDays(
                        opened: opened,
                        more: $more,
                        loadWeek: loadWeek,
                        people: [person.id],
                        dates: picked,
                        isOpen: { $0 >= opened.today }
                    ) { picked = PlannerClock.daysPicked(picked, pressing: $0) }
                    if let away = person.time_off, !away.isEmpty {
                        VStack(spacing: 6) {
                            ForEach(away) { row($0) }
                        }
                    }
                    InlineError(failure)
                    if let onHours {
                        Button(text("contactsTasks.planWeeklyHours"), action: onHours)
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
            .navigationTitle(text("contactsTasks.planTimeOffTitle", ["name": person.shownName(locale: appLocale)]))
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

    private func row(_ off: TimeOff) -> some View {
        let days = label(off.from, off.to)
        return HStack(spacing: 0) {
            Text(days)
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
            Spacer(minLength: 8)
            Button { send { await onRemove(off) } } label: {
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.standard, weight: .semibold))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .disabled(saving)
            .accessibilityLabel(text("contactsTasks.planTimeOffRemove", ["days": days]))
        }
        .padding(.leading, 14)
        .background(BrandColor.limeChip, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private func save() {
        guard let first = picked.first, let last = picked.last else { return }
        send { await onSave(first, last) }
    }

    private func send(_ work: @escaping @MainActor () async -> String?) {
        saving = true
        Task {
            failure = await work()
            saving = false
        }
    }
}
