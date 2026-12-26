import SwiftUI

/// Two choices that are not a mode the server knows: the list of nine kinds, and push off.
private let perKind = "per_kind"
private let never = "never"

/// What holds on all of somebody's devices: when notifications arrive, the daily summary and
/// quiet hours. "Never" turns push off everywhere, once `onNever` has asked whoever is on
/// call. The web twin is `apps/web/src/components/settings/push-timing-rows.tsx`.
@MainActor
struct PushTimingRows: View {
    let prefs: NotificationPrefs
    let onSave: @MainActor (NotificationPrefs) -> Void
    let onNever: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var isChoosing = false
    /// The question for whoever is on call can only show once the sheet is gone.
    @State private var choseNever = false

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        let choice = t(choiceLabelKey(prefs.savedChoice))
        SettingsRowAnchor(anchor: "delivery-modes") {
            ItemRow(
                title: t("domain.deliveryWhen"),
                detail: TimedText(visible: choice, spoken: choice),
                onOpen: { isChoosing = true }
            )
        }
        .sheet(isPresented: $isChoosing, onDismiss: {
            if choseNever { onNever() }
            choseNever = false
        }) {
            DeliveryChoicesSheet(prefs: prefs, onSave: onSave) {
                choseNever = true
                isChoosing = false
            }
        }
        if prefs.push_enabled {
            Divider()
            dailySummary
            Divider()
            SettingsRowAnchor(anchor: "quiet-hours-row") { quietHours }
        }
    }

    /// No switch while notifications are waiting for the summary: it cannot be off then.
    @ViewBuilder
    private var dailySummary: some View {
        let label = t("domain.deliverySummaryLabel")
        if prefs.modes.contains(OnCall.deliverySummary) {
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
        if prefs.modes.contains(OnCall.deliverySummary) || prefs.summary_at != nil {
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
}

private func choiceLabelKey(_ choice: String) -> String {
    switch choice {
    case OnCall.deliveryBatched: "domain.deliveryBatched"
    case OnCall.deliverySummary: "domain.deliverySummary"
    case perKind: "domain.deliveryPerKind"
    case never: "domain.deliveryNever"
    default: "domain.deliveryImmediate"
    }
}

/// One answer covers every kind of notification. The nine kinds are listed only for somebody
/// who asks to set them one by one, or already has.
@MainActor
struct DeliveryChoicesSheet: View {
    let prefs: NotificationPrefs
    let onSave: @MainActor (NotificationPrefs) -> Void
    let onNever: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var choosingPerKind = false

    private let each = [OnCall.deliveryImmediate, OnCall.deliveryBatched, OnCall.deliverySummary]

    private var choice: String { choosingPerKind ? perKind : prefs.savedChoice }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        let urgent = t(OnCall.deliveryUrgentAlwaysKey)
        SettingSheet(
            title: t(OnCall.deliveryHeadingKey),
            message: prefs.push_enabled ? TimedText(visible: urgent, spoken: urgent) : nil
        ) {
            VStack(alignment: .leading, spacing: 8) {
                ChoiceCards(
                    options: (each + [perKind, never]).map { option in
                        let key = choiceLabelKey(option)
                        return ChoiceOption(option, title: t(key), detail: t("\(key)Detail"))
                    },
                    selected: choice
                ) { next in
                    Haptics.tap()
                    choosingPerKind = next == perKind
                    if next == never {
                        onNever()
                    } else if next != perKind {
                        onSave(prefs.withModes { _ in next })
                    } else if !prefs.push_enabled {
                        var on = prefs
                        on.push_enabled = true
                        onSave(on)
                    }
                }
                if choice == perKind {
                    ForEach(OnCall.localisedCategoryLabels(appLocale), id: \.key) { category in
                        selectRow(
                            label: category.label,
                            options: each.map { SelectOption($0, title: t(choiceLabelKey($0))) },
                            selected: prefs.mode(of: category.key)
                        ) { mode in
                            onSave(prefs.withModes { $0 == category.key ? mode : prefs.mode(of: $0) })
                        }
                    }
                }
                if choice != never, prefs.modes.contains(OnCall.deliveryBatched) {
                    Divider()
                    groupEveryRow
                }
            }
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

    var modes: Set<String> {
        Set(OnCall.localisedCategoryLabels().map { mode(of: $0.key) })
    }

    /// The one answer that covers every kind, or nil when they differ.
    var sharedMode: String? { modes.count == 1 ? modes.first : nil }

    fileprivate var savedChoice: String { push_enabled ? sharedMode ?? perKind : never }

    /// These preferences with push on, every kind set to what `pick` says, and the times that
    /// go with it.
    func withModes(_ pick: (_ category: String) -> String) -> NotificationPrefs {
        var modes: [String: String] = [:]
        for category in OnCall.localisedCategoryLabels() where pick(category.key) != OnCall.deliveryImmediate {
            modes[category.key] = pick(category.key)
        }
        var next = self
        next.push_enabled = true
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
