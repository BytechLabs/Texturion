import SwiftUI

/// #307: how one number answers, where it differs from the workspace. Hand-port of
/// `apps/web/src/components/settings/number-identity-dialog.tsx`.
///
/// One row for each setting, and the row says either that it follows the workspace or what
/// this number has of its own, so what is special about a number is read without opening
/// anything. Pressing a row opens that one setting under it. A choice is saved as it is
/// made. Words are saved with their own button, because callers hear them straight away,
/// and a row with unsaved words stays open.
@MainActor
struct NumberIdentitySheet: View {
    let scope: SettingsScope
    let company: CompanyView
    let number: PhoneNumberSummary

    @State private var loaded: LoadState<NumberIdentity> = .loading
    @State private var retryKey = 0
    /// #309: only to put NAMES on the id the identity already carries.
    @State private var recordings: [VoicemailGreeting] = []
    /// The row whose setting shows under it.
    @State var openRow: NumberSetting?
    /// Words typed and not saved, by the setting they are for.
    @State private var drafts: [NumberSetting: String] = [:]
    /// Its own greeting was chosen and no words are saved yet.
    @State private var isWriting = false
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingSheet(
            title: t("settingsMore.numberIdentityTitle"),
            message: number.number_e164.map { plainText(formatPhone($0)) }
        ) {
            switch loaded {
            case .loading:
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 20)
            case .failed(let message):
                LoadError(message: message, variant: .inline) { retryKey += 1 }
            case .ready(let own):
                rows(own)
            }
            InlineError(error)
        }
        .interactiveDismissDisabled(!drafts.isEmpty)
        .task(id: scope.companyId) {
            // A list that doesn't load leaves out that one choice, not the whole window.
            recordings = (try? await scope.repo.voicemailGreetings(scope.companyId)) ?? []
        }
        .task(id: "\(number.id)|\(retryKey)") {
            loaded = .loading
            do {
                loaded = .ready(
                    try await scope.repo.numberIdentity(scope.companyId, numberId: number.id)
                )
            } catch {
                loaded = .failed(error.userMessage)
            }
        }
    }

    // MARK: - The rows

    @ViewBuilder
    private func rows(_ own: NumberIdentity) -> some View {
        nameRow(own)
        RowDivider()
        ringRow(own)
        RowDivider()
        secondsRow(own)
        RowDivider()
        afterHoursRow(own)
        RowDivider()
        greetingRow(own)
        RowDivider()
        awayRow(own)
        RowDivider()
        missedRow(own)
    }

    private func nameRow(_ own: NumberIdentity) -> some View {
        wordsRow(
            WordsSetting(
                setting: .label,
                title: t("settingsMore.lineNameTitle"),
                field: own.label,
                defaultText: company.name,
                hint: t("settingsMore.lineNameHint"),
                isOneLine: true
            )
        ) { EmptyView() }
    }

    private func ringRow(_ own: NumberIdentity) -> some View {
        let field = own.ring_strategy
        return choiceRow(
            .ring_strategy,
            title: t("settingsMore.ringHow"),
            choices: ringStrategyChoices,
            value: field.value,
            inherited: field.inherited,
            workspace: company.ring_strategy,
            label: { t($0 == "in_turn" ? "settingsMore.ringInTurn" : "settingsMore.ringAll") },
            wire: { .string($0) }
        )
    }

    private func secondsRow(_ own: NumberIdentity) -> some View {
        let field = own.ring_seconds
        return choiceRow(
            .ring_seconds,
            title: t("settingsMore.ringHowLong"),
            choices: ringSecondChoices,
            value: field.value,
            inherited: field.inherited,
            workspace: company.ring_seconds,
            label: { t("settingsMore.ringSeconds", ["seconds": String($0)]) },
            wire: { .number(Double($0)) }
        )
    }

    private func afterHoursRow(_ own: NumberIdentity) -> some View {
        let field = own.after_hours_calls
        return choiceRow(
            .after_hours_calls,
            title: t("settingsMore.afterHoursCalls"),
            choices: afterHoursChoices,
            value: field.value,
            inherited: field.inherited,
            workspace: company.after_hours_calls,
            label: afterHoursLabel,
            detail: { $0 == "on_call_only" ? t("settings.afterHoursOnCallOnlyDetail") : nil },
            wire: { .string($0) }
        )
    }

    private func greetingRow(_ own: NumberIdentity) -> some View {
        let recordingId = own.voicemail_greeting_id.inherited ? nil : own.voicemail_greeting_id.value
        let recording = recordings.first { $0.id == recordingId }
        let hasOwnWords = isWriting || (recording == nil && !own.voicemail_greeting.inherited)
        return wordsRow(
            WordsSetting(
                setting: .voicemail_greeting,
                title: t("settingsMore.voicemailGreetingTitle"),
                field: own.voicemail_greeting,
                defaultText: company.voicemail_greeting
                    ?? defaultVoicemailGreeting(companyName: name(own), locale: company.locale),
                // A recording is what plays, whatever the words are.
                value: recording?.name,
                hasWords: recordings.isEmpty || hasOwnWords,
                // The first choice is the way back.
                hasWayBack: recordings.isEmpty,
                replaces: recording == nil ? nil : .voicemail_greeting_id
            )
        ) {
            if !recordings.isEmpty {
                ChoiceCards(
                    options: greetingOptions(chosen: recording?.id),
                    selected: hasOwnWords ? ownWords : recording?.id,
                    enabled: !saving
                ) { chooseGreeting($0, own) }
            }
        }
    }

    /// Whatever the workspace plays, one of the recordings, or words of its own. The words
    /// come last, so their box is right under them.
    private func greetingOptions(chosen: String?) -> [ChoiceOption<String?>] {
        let followed = recordings.first { $0.id == company.voicemail_greeting_id }
        let first = followed.map { inheritLabel($0.name) } ?? t("settingsMore.inheritSame")
        let others = recordings.filter {
            offeredBesideDefault($0.id, default: followed?.id, stored: chosen)
        }
        return [ChoiceOption<String?>(nil, title: first)]
            + others.map { ChoiceOption<String?>($0.id, title: $0.name) }
            + [ChoiceOption<String?>(ownWords, title: t("settingsMore.ownGreeting"))]
    }

    private func chooseGreeting(_ next: String?, _ own: NumberIdentity) {
        isWriting = next == ownWords && own.voicemail_greeting.inherited
        guard !isWriting else { return }
        if let next {
            change([.voicemail_greeting_id: next == ownWords ? .null : .string(next)])
        } else {
            change([.voicemail_greeting: .null, .voicemail_greeting_id: .null])
        }
    }

    private func awayRow(_ own: NumberIdentity) -> some View {
        wordsRow(
            WordsSetting(
                setting: .away_message,
                title: t("settingsMore.afterHoursReplyTitle"),
                field: own.away_message,
                defaultText: company.away_message ?? awayDefaultText(company),
                words: words(awayReplyTokens, own)
            )
        ) { EmptyView() }
    }

    private func missedRow(_ own: NumberIdentity) -> some View {
        let field = own.mctb_enabled
        let isUntouched = field.inherited && own.mctb_message.inherited
        return wordsRow(
            WordsSetting(
                setting: .mctb_message,
                row: .mctb_enabled,
                title: t("settingsMore.missedCallBackTitle"),
                label: t("settingsMore.missedCallTextTitle"),
                field: own.mctb_message,
                defaultText: company.mctb_message ?? missedCallDefaultText(company),
                value: isUntouched ? nil : onOff(field.value),
                words: words(missedCallTokens, own),
                hasWords: field.value
            )
        ) {
            choices(
                .mctb_enabled,
                choices: [true, false],
                value: field.value,
                inherited: field.inherited,
                workspace: company.mctb_enabled,
                label: onOff,
                wire: { .bool($0) }
            )
        }
    }

    // MARK: - Their parts

    private func settingRow<Content: View>(
        title: String,
        value: String,
        isOpen: Bool,
        onPress: (@MainActor () -> Void)?,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ItemRow(
                title: title,
                // Open, the setting itself says it.
                detail: isOpen ? nil : plainText(value),
                detailLines: 1,
                isExpanded: isOpen,
                onOpen: onPress
            )
            if isOpen {
                VStack(alignment: .leading, spacing: 10) { content() }
                    .padding(.bottom, 16)
            }
        }
    }

    private func press(_ row: NumberSetting) {
        openRow = openRow == row ? nil : row
    }

    private func choiceRow<Value: Hashable>(
        _ setting: NumberSetting,
        title: String,
        choices values: [Value],
        value: Value?,
        inherited: Bool,
        workspace: Value,
        label: @escaping (Value) -> String,
        detail: @escaping (Value) -> String? = { _ in nil },
        wire: @escaping (Value) -> JSONValue
    ) -> some View {
        let own = inherited ? nil : value
        return settingRow(
            title: title,
            value: own.map(label) ?? t("settingsMore.inheritSame"),
            isOpen: openRow == setting,
            onPress: { press(setting) }
        ) {
            choices(
                setting, choices: values, value: value, inherited: inherited,
                workspace: workspace, label: label, detail: detail, wire: wire
            )
        }
    }

    /// #717: following the workspace comes first and names its answer, which isn't offered twice.
    private func choices<Value: Hashable>(
        _ setting: NumberSetting,
        choices values: [Value],
        value: Value?,
        inherited: Bool,
        workspace: Value,
        label: (Value) -> String,
        detail: (Value) -> String? = { _ in nil },
        wire: @escaping (Value) -> JSONValue
    ) -> some View {
        // A field that follows the workspace carries the workspace's value, the freshest answer.
        let known = inherited ? (value ?? workspace) : workspace
        let own = inherited ? nil : value
        let others = choicesBesideDefault(values, default: known, stored: own)
        let options = [ChoiceOption<Value?>(nil, title: inheritLabel(label(known)))]
            + others.map { ChoiceOption<Value?>($0, title: label($0), detail: detail($0)) }
        return ChoiceCards(options: options, selected: own, enabled: !saving) {
            change([setting: $0.map(wire) ?? .null])
        }
    }

    private func wordsRow<Before: View>(
        _ row: WordsSetting,
        @ViewBuilder before: () -> Before
    ) -> some View {
        let isChanged = isUnsaved(row)
        let summary = row.field.inherited
            ? t("settingsMore.inheritSame")
            : MergeFields.messageInBox(row.current, words: row.words)
        // Shut, it would take what was typed with it.
        var onPress: (@MainActor () -> Void)?
        if !isChanged { onPress = { press(row.row) } }
        return settingRow(
            title: row.title,
            value: row.value ?? summary,
            isOpen: openRow == row.row || isChanged,
            onPress: onPress
        ) {
            before()
            if row.hasWords { wordsForm(row, isChanged: isChanged) }
        }
    }

    private func isUnsaved(_ row: WordsSetting) -> Bool {
        guard row.hasWords, let draft = drafts[row.setting] else { return false }
        return draft.trimmingCharacters(in: .whitespacesAndNewlines)
            != row.current.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    @ViewBuilder
    private func wordsForm(_ row: WordsSetting, isChanged: Bool) -> some View {
        let text = Binding(
            get: { drafts[row.setting] ?? row.current },
            set: { drafts[row.setting] = $0 == row.current ? nil : $0 }
        )
        if row.isOneLine {
            TextField(row.label, text: text)
                .textFieldStyle(.roundedBorder)
                .disabled(saving)
        } else {
            MessageBox(label: row.label, text: text, words: row.words, enabled: !saving)
        }
        if let hint = row.hint {
            Text(hint).font(.golos(12)).foregroundStyle(.secondary)
        }
        if isChanged {
            // An emptied box goes back to the workspace's words, and so do the workspace's own.
            Button(t(saving ? "common.saving" : "common.save")) {
                let own = customMessage(text.wrappedValue, defaultText: row.defaultText)
                var patch: [NumberSetting: JSONValue] = [row.setting: own.map { .string($0) } ?? .null]
                if let replaced = row.replaces { patch[replaced] = .null }
                change(patch)
            }
            .buttonStyle(.filled)
            .controlSize(.small)
            .disabled(saving)
        } else if row.hasWayBack, !row.field.inherited {
            Button(t("settingsMore.inheritUse")) { change([row.setting: .null]) }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(saving)
        }
    }

    // MARK: - Words

    private func t(_ key: String, _ values: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, values)
    }

    private func name(_ own: NumberIdentity) -> String { own.label.value ?? company.name }

    private func words(_ tokens: [String], _ own: NumberIdentity) -> [String: String] {
        MergeFields.messageWords(tokens, businessName: name(own), locale: appLocale)
    }

    private func inheritLabel(_ value: String) -> String {
        t("settingsMore.inheritSameNamed", ["value": value])
    }

    private func onOff(_ isOn: Bool) -> String { t(isOn ? "account.on" : "account.off") }

    private func afterHoursLabel(_ value: String) -> String {
        switch value {
        case "on_call_only": t("settingsMore.afterHoursOnCallOnly")
        case "voicemail": t("settingsMore.afterHoursVoicemail")
        default: t("settingsMore.afterHoursRingEveryone")
        }
    }

    // MARK: - Saving

    /// Null follows the workspace again. Only what somebody changed is ever sent.
    private func change(_ patch: [NumberSetting: JSONValue]) {
        guard !saving else { return }
        saving = true
        error = nil
        Task { @MainActor in
            defer { saving = false }
            do {
                loaded = .ready(
                    try await scope.repo.setNumberIdentity(
                        scope.companyId,
                        numberId: number.id,
                        body: .object(Dictionary(uniqueKeysWithValues: patch.map { ($0.key.rawValue, $0.value) }))
                    )
                )
                for setting in patch.keys { drafts[setting] = nil }
                if patch.keys.contains(.voicemail_greeting) { isWriting = false }
            } catch {
                self.error = error.userMessage
            }
        }
    }
}

/// The greeting this number has written for itself, beside the ids of the recordings.
private let ownWords = "words"

/// The settings in the window, each by the name the server gives it.
enum NumberSetting: String {
    case label
    case ring_strategy
    case ring_seconds
    case after_hours_calls
    case voicemail_greeting
    case voicemail_greeting_id
    case away_message
    case mctb_enabled
    case mctb_message
}

/// A setting that is words: a name, a greeting or a text.
private struct WordsSetting {
    let setting: NumberSetting
    /// The row it is in, where the row is about more than its words.
    let row: NumberSetting
    let title: String
    let label: String
    let field: ResolvedField
    /// What a customer gets while this number has no words of its own.
    let defaultText: String
    /// What the row says instead of the words.
    let value: String?
    let hint: String?
    let words: [String: String]
    let isOneLine: Bool
    /// Whether the words are used as things are set now.
    let hasWords: Bool
    /// Whether going back to the workspace's words is offered under them.
    let hasWayBack: Bool
    /// What stops counting once these words are saved.
    let replaces: NumberSetting?

    init(
        setting: NumberSetting,
        row: NumberSetting? = nil,
        title: String,
        label: String? = nil,
        field: ResolvedField,
        defaultText: String,
        value: String? = nil,
        hint: String? = nil,
        words: [String: String] = [:],
        isOneLine: Bool = false,
        hasWords: Bool = true,
        hasWayBack: Bool = true,
        replaces: NumberSetting? = nil
    ) {
        self.setting = setting
        self.row = row ?? setting
        self.title = title
        self.label = label ?? title
        self.field = field
        self.defaultText = defaultText
        self.value = value
        self.hint = hint
        self.words = words
        self.isOneLine = isOneLine
        self.hasWords = hasWords
        self.hasWayBack = hasWayBack
        self.replaces = replaces
    }

    var current: String { field.inherited ? defaultText : (field.value ?? defaultText) }
}

/// The same four the workspace card offers, so the two never disagree about
/// what a reasonable ring length is.
let ringSecondChoices = [15, 20, 30, 45]

private let afterHoursChoices = ["ring_everyone", "on_call_only", "voicemail"]

private let ringStrategyChoices = ["all", "in_turn"]
