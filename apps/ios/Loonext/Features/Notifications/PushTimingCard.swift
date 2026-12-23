import SwiftUI

/// The fourth choice: not a mode the server knows, but the list of nine kinds.
private let perKind = "per_kind"

/// When push notifications arrive: all at once, grouped, or once a day, plus the
/// daily summary and quiet hours.
///
/// One answer covers every kind of notification. The nine kinds are listed only for
/// somebody who asks to set them one by one, or already has. The web twin is
/// `apps/web/src/components/settings/push-timing-card.tsx`.
@MainActor
struct PushTimingCard: View {
    let prefs: NotificationPrefs
    let onSave: @MainActor (NotificationPrefs) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var choosingPerKind = false

    private var categories: [(key: String, label: String)] {
        OnCall.localisedCategoryLabels(appLocale)
    }

    private var modes: Set<String> {
        Set(categories.map { prefs.mode(of: $0.key) })
    }

    private var selected: String {
        guard !choosingPerKind, modes.count == 1, let mode = modes.first else { return perKind }
        return mode
    }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        SettingsCard(
            title: t(OnCall.deliveryHeadingKey),
            anchor: "delivery-modes",
            description: t(OnCall.deliveryUrgentAlwaysKey)
        ) {
            VStack(alignment: .leading, spacing: 8) {
                ChoiceCards(
                    options: [
                        ChoiceOption(
                            OnCall.deliveryImmediate,
                            title: t("domain.deliveryImmediate"),
                            detail: t("domain.deliveryImmediateDetail")
                        ),
                        ChoiceOption(
                            OnCall.deliveryBatched,
                            title: t("domain.deliveryBatched"),
                            detail: t("domain.deliveryBatchedDetail")
                        ),
                        ChoiceOption(
                            OnCall.deliverySummary,
                            title: t("domain.deliverySummary"),
                            detail: t("domain.deliverySummaryDetail")
                        ),
                        ChoiceOption(
                            perKind,
                            title: t("domain.deliveryPerKind"),
                            detail: t("domain.deliveryPerKindDetail")
                        ),
                    ],
                    selected: selected
                ) { choice in
                    Haptics.tap()
                    choosingPerKind = choice == perKind
                    if choice != perKind {
                        onSave(prefs.withModes { _ in choice })
                    }
                }
                if selected == perKind {
                    ForEach(categories, id: \.key) { category in
                        kindRow(category.key, label: category.label)
                    }
                }
                if modes.contains(OnCall.deliveryBatched) {
                    Divider()
                    groupEveryRow
                }
                Divider()
                dailySummary
                Divider()
                quietHours
            }
        }
    }

    private func kindRow(_ category: String, label: String) -> some View {
        selectRow(
            label: label,
            options: [
                SelectOption(OnCall.deliveryImmediate, title: t("domain.deliveryImmediate")),
                SelectOption(OnCall.deliveryBatched, title: t("domain.deliveryBatched")),
                SelectOption(OnCall.deliverySummary, title: t("domain.deliverySummary")),
            ],
            selected: prefs.mode(of: category)
        ) { mode in
            onSave(prefs.withModes { $0 == category ? mode : prefs.mode(of: $0) })
        }
    }

    private var groupEveryRow: some View {
        selectRow(
            label: t("inbox.deliveryGroupEvery"),
            options: OnCall.batchWindowChoices.map { minutes in
                SelectOption(
                    minutes,
                    title: AppStrings.translate(
                        appLocale, "inbox.deliveryMinutes", ["minutes": String(minutes)]
                    )
                )
            },
            selected: prefs.batch_window_minutes ?? OnCall.defaultBatchWindow
        ) { minutes in
            var next = prefs
            next.batch_window_minutes = minutes
            onSave(next)
        }
    }

    /// No switch while notifications are waiting for the summary: it cannot be off then.
    @ViewBuilder
    private var dailySummary: some View {
        let label = t("domain.deliverySummaryLabel")
        if modes.contains(OnCall.deliverySummary) {
            VStack(alignment: .leading, spacing: 2) {
                Text(label)
                    .font(.golos(13.5, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                Text(t("domain.deliverySummaryBody"))
                    .font(.golos(11.5))
                    .foregroundStyle(BrandColor.muted500)
            }
        } else {
            LabeledToggleRow(
                label: label,
                supporting: t("domain.deliverySummaryBody"),
                isOn: prefs.summary_at != nil
            ) { on in
                Haptics.tap()
                var next = prefs
                next.summary_at = on ? OnCall.defaultSummaryTime : nil
                onSave(next)
            }
        }
        if modes.contains(OnCall.deliverySummary) || prefs.summary_at != nil {
            SavedTimePicker(label: label, value: prefs.summary_at ?? OnCall.defaultSummaryTime) { time in
                var next = prefs
                next.summary_at = time
                onSave(next)
            }
        }
    }

    @ViewBuilder
    private var quietHours: some View {
        LabeledToggleRow(
            label: t(OnCall.quietHeadingKey),
            supporting: t(OnCall.quietReassuranceKey),
            isOn: prefs.quiet_from != nil && prefs.quiet_to != nil
        ) { on in
            Haptics.tap()
            var next = prefs
            next.quiet_from = on ? OnCall.quietDefaultFrom : nil
            next.quiet_to = on ? OnCall.quietDefaultTo : nil
            // Where this person is, which can differ from the workspace's time zone.
            next.quiet_timezone = on ? TimeZone.current.identifier : nil
            onSave(next)
        }
        if let from = prefs.quiet_from, let to = prefs.quiet_to {
            HStack(spacing: 8) {
                SavedTimePicker(label: t("domain.quietHoursFrom"), value: from) { time in
                    var next = prefs
                    next.quiet_from = time
                    onSave(next)
                }
                Text(t("domain.quietHoursTo"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
                SavedTimePicker(label: t("domain.quietHoursUntil"), value: to) { time in
                    var next = prefs
                    next.quiet_to = time
                    onSave(next)
                }
            }
        }
    }

    private func selectRow<Value: Hashable>(
        label: String,
        options: [SelectOption<Value>],
        selected: Value,
        onSelect: @escaping @MainActor (Value) -> Void
    ) -> some View {
        HStack(alignment: .center, spacing: 12) {
            Text(label)
                .font(.golos(13.5))
                .foregroundStyle(BrandColor.ink)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            SelectField(options: options, selected: selected, label: label, onSelect: onSelect)
        }
    }
}

/// A time that is saved once the person stops turning the wheel, not on every notch.
private struct SavedTimePicker: View {
    let label: String
    let value: String
    let onSave: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var draft: String?

    var body: some View {
        DatePicker(
            label,
            selection: Binding(
                get: { wallClockDate(draft ?? value) },
                set: { draft = wallClockHhmm($0) }
            ),
            displayedComponents: .hourAndMinute
        )
        .labelsHidden()
        .environment(\.timeZone, .gmt)
        .environment(\.locale, Locale(identifier: appLocale))
        .task(id: draft) {
            guard let draft, draft != value else { return }
            try? await Task.sleep(for: .milliseconds(900))
            if !Task.isCancelled { onSave(draft) }
        }
        .onChange(of: value) { draft = nil }
        .onDisappear {
            if let draft, draft != value { onSave(draft) }
        }
    }
}

extension NotificationPrefs {
    /// The server reads a missing kind as "immediate".
    func mode(of category: String) -> String {
        delivery?[category] ?? OnCall.deliveryImmediate
    }

    /// These preferences with every kind set to what `pick` says, and the times that go
    /// with it.
    func withModes(_ pick: (_ category: String) -> String) -> NotificationPrefs {
        var modes: [String: String] = [:]
        for category in OnCall.localisedCategoryLabels() where pick(category.key) != OnCall.deliveryImmediate {
            modes[category.key] = pick(category.key)
        }
        var next = self
        next.delivery = modes
        next.batch_window_minutes = modes.values.contains(OnCall.deliveryBatched)
            ? batch_window_minutes ?? OnCall.defaultBatchWindow
            : nil
        if modes.values.contains(OnCall.deliverySummary), summary_at == nil {
            next.summary_at = OnCall.defaultSummaryTime
        }
        return next
    }
}
