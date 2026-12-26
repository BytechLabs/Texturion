import SwiftUI

/// #237: the text that stops a no-show. Mirrors the web and Android cards.
///
/// - No workspace sends reminders until somebody switches one on. Until then the
///   suggested ones are here, off.
/// - A switch saves when it is pressed, like every other automatic text. Changed
///   words or times wait for Save, because saving them moves reminders that are
///   already planned. A switch pressed in between waits for that same Save.
/// - One that is off is its row and nothing more, and keeps its words. Only then
///   can it be removed, to make room for another.
/// - Two at most, at fixed times: the day before, so the customer can still move
///   it, and a couple of hours out, so somebody is home.
@MainActor
struct ReminderRulesCard: View {
    let scope: SettingsScope
    let businessName: String

    @State private var loaded = false
    @State private var loadError: String?
    @State private var saved: [ReminderRule] = []
    @State private var draft: [ReminderRule] = []
    @State private var suggested: [ReminderRule] = []
    @State private var cap = AppointmentReminders.rulesCap
    @State private var saving = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var starting: [ReminderRule] { Self.startingRules(saved, suggested) }
    private var dirty: Bool { draft != starting }
    private var words: [String: String] {
        MergeFields.messageWords(MergeFields.tokens, businessName: businessName, locale: appLocale)
    }

    /// The saved reminders, or the suggested ones, off.
    private static func startingRules(
        _ saved: [ReminderRule], _ suggested: [ReminderRule]
    ) -> [ReminderRule] {
        guard saved.isEmpty else { return saved }
        return suggested.map { rule in
            var copy = rule
            copy.enabled = false
            return copy
        }
    }

    var body: some View {
        SettingsCard(
            title: t("settingsMore.remindersTitle"), anchor: "appointment-reminders",
            description: t("settingsMore.remindersDesc")
        ) {
            if let loadError {
                LoadError(message: loadError, variant: .inline) {
                    self.loadError = nil
                    Task { await load() }
                }
            } else if !loaded {
                Text(t("settingsMore.loading"))
                    .font(.golos(13))
                    .foregroundStyle(.secondary)
            } else {
                rules
                saveRow
            }
        }
        .task(id: scope.companyId) { await load() }
    }

    @ViewBuilder
    private var rules: some View {
        ForEach(Array(draft.enumerated()), id: \.element.rowId) { index, rule in
            ReminderRuleRow(
                rule: rule,
                words: words,
                canEdit: canEdit && !saving,
                takenOffsets: draft.map(\.offset_minutes),
                onChange: { updated in draft[index] = updated },
                onToggle: { isOn in
                    var next = draft
                    next[index].enabled = isOn
                    if dirty { draft = next } else { commit(next) }
                },
                onRemove: removal(of: rule)
            )
            .padding(.top, index == 0 ? 0 : 12)
        }

        if canEdit, draft.count < cap {
            Spacer().frame(height: 8)
            Button(t("settingsMore.remindersAddAnother")) {
                let free = AppointmentReminders.offsetChoices.first { choice in
                    !draft.contains { $0.offset_minutes == choice }
                } ?? 120
                draft.append(
                    ReminderRule(
                        offset_minutes: free,
                        body: suggested.count > 1 ? suggested[1].body : "",
                        enabled: true
                    )
                )
            }
            .buttonStyle(.secondary)
        }
    }

    /// Nil while the reminder is on, or is the only one, or was never saved.
    private func removal(of rule: ReminderRule) -> (@MainActor () -> Void)? {
        guard canEdit, !saved.isEmpty, draft.count > 1, !rule.enabled else { return nil }
        return { draft.removeAll { $0.rowId == rule.rowId } }
    }

    @ViewBuilder
    private var saveRow: some View {
        if canEdit, dirty, !saving {
            Spacer().frame(height: 10)
            HStack(spacing: 8) {
                Button(t("settingsMore.remindersSave")) { commit(draft) }
                    .buttonStyle(.filled)
                Button(t("settingsMore.discard")) { draft = starting }
                    .buttonStyle(.secondary)
            }
        }
    }

    private func load() async {
        do {
            let response = try await scope.repo.reminderRules(scope.companyId)
            saved = response.rules
            suggested = response.suggested
            draft = Self.startingRules(response.rules, response.suggested)
            cap = response.cap
            loaded = true
        } catch is CancellationError {
            return
        } catch {
            loadError = error.userMessage
        }
    }

    private func commit(_ rules: [ReminderRule]) {
        guard canEdit, !saving else { return }
        let isSwitch = !dirty
        let before = starting
        draft = rules
        saving = true
        Task { await save(rules, undo: isSwitch ? before : nil) }
    }

    /// `undo` puts a switch back when its save fails; edited words stay to try again.
    private func save(_ rules: [ReminderRule], undo: [ReminderRule]?) async {
        defer { saving = false }
        do {
            let result = try await scope.repo.saveReminderRules(
                scope.companyId,
                rules: rules
            )
            saved = result.rules
            draft = Self.startingRules(result.rules, suggested)
            if !result.rules.contains(where: \.enabled) {
                scope.showMessage(t("settingsMore.remindersNowOff"))
            } else if let count = result.replanned_jobs, count > 0 {
                let key = count == 1 ? "settingsMore.remindersUpdatingOne" : "settingsMore.remindersUpdatingMany"
                scope.showMessage(AppStrings.translate(appLocale, key, ["count": String(count)]))
            } else {
                scope.showMessage(t("settingsMore.remindersSaved"))
            }
        } catch {
            if let undo { draft = undo }
            scope.showMessage(error.userMessage)
        }
    }
}

@MainActor
private struct ReminderRuleRow: View {
    let rule: ReminderRule
    let words: [String: String]
    let canEdit: Bool
    let takenOffsets: [Int]
    let onChange: @MainActor (ReminderRule) -> Void
    let onToggle: @MainActor (Bool) -> Void
    let onRemove: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var whenLabel: String {
        AppointmentReminders.offsetLabel(rule.offset_minutes, locale: appLocale)
    }

    private var spokenWhen: [String: String] { ["when": whenLabel.lowercased()] }

    /// Two rules at the same offset is the same reminder arriving twice, which is the
    /// failure a customer notices and blames the business for, so a taken offset is shown
    /// and not choosable. A stored offset outside the list stays in it.
    private var offsetOptions: [SelectOption<Int>] {
        var minutes = AppointmentReminders.offsetChoices
        if !minutes.contains(rule.offset_minutes) { minutes.append(rule.offset_minutes) }
        return minutes.map { choice in
            SelectOption(
                choice,
                title: AppointmentReminders.offsetLabel(choice, locale: appLocale),
                isDisabled: choice != rule.offset_minutes && takenOffsets.contains(choice)
            )
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                // A fixed list rather than a free number field: "how many
                // minutes before?" is a question nobody in a van wants to
                // answer, and the ones that matter are already the industry's.
                SelectField(
                    options: offsetOptions,
                    selected: rule.offset_minutes,
                    label: t("settingsMore.remindersOffsetLabel"),
                    enabled: canEdit,
                    onSelect: { minutes in
                        var updated = rule
                        updated.offset_minutes = minutes
                        onChange(updated)
                    }
                )

                Spacer(minLength: 0)

                if let onRemove {
                    Button(action: onRemove) {
                        Image(systemName: "xmark")
                            .font(.scaled(IconSize.small, weight: .medium))
                            .foregroundStyle(BrandColor.muted500)
                            .frame(width: 44, height: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(t("settingsMore.remindersRemoveAria", spokenWhen))
                }
                Toggle(whenLabel, isOn: Binding(get: { rule.enabled }, set: { onToggle($0) }))
                    .labelsHidden()
                    .tint(BrandColor.accentMark)
                    .disabled(!canEdit)
            }

            if rule.enabled {
                MessageBox(
                    label: t("settingsMore.remindersBodyAria", spokenWhen),
                    text: Binding(
                        get: { rule.body },
                        set: { body in
                            var updated = rule
                            updated.body = body
                            onChange(updated)
                        }
                    ),
                    words: words,
                    enabled: canEdit
                )
            }
        }
    }
}
