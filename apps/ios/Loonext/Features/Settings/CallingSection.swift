import SwiftUI

/// #228: the key holding the default missed-call text-back, in both languages.
///
/// THE CATALOGUE ENTRY IS THE SENT MESSAGE, not a description of it. Both
/// languages are Android's `settings.textBackDefault` character for character,
/// which took them from `packages/shared/src/locale.ts` — what the SERVER
/// actually puts on the wire. So the French reads without accents and inside
/// GSM-7, exactly as the text a customer receives does. A prettier French here
/// would preview a message this product never sends, which is worse than no
/// preview at all.
///
/// `{business_name}` is a merge field the send path fills in rather than a
/// catalogue token: `AppStrings.translate` leaves an unknown token untouched,
/// which is why the box can show it and the preview can substitute it.
private let mctbDefaultKey = "settings.textBackDefault"

/// Call-screening values PATCH /v1/company accepts.
private enum CallScreening {
    static let off = "off"
    static let flag = "flag"
    static let divert = "divert"
}

/// All live numbers are text-enabled landlines — in-app calling won't apply.
private func onlyHostedNumbers(_ company: CompanyView) -> Bool {
    let live = company.numbers.filter { $0.status != NumberStatus.released }
    return !live.isEmpty && live.allSatisfy { $0.source == "hosted" }
}

/// Calling (#163): missed-call text-back, voicemail greeting, carrier call
/// screening, and caller ID — the D36..D43 voice surface, role-gated to O/A.
@MainActor
struct CallingSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var recordings: [VoicemailGreeting] = []

    @Environment(\.appLocale) private var appLocale

    /// Recording or deleting one also changes which greeting the workspace plays.
    private func reloadGreetings() async throws {
        recordings = try await scope.repo.voicemailGreetings(scope.companyId)
        onCompanyUpdated(try await scope.repo.company(scope.companyId))
    }

    var body: some View {
        Text(AppStrings.translate(appLocale, "settings.emergencyCallingDisclosure"))
            .font(.footnote)
            .foregroundStyle(.secondary)
            .padding(.horizontal, 20)
            .padding(.vertical, 6)
            .task(id: scope.companyId) {
                // Both cards still work without the list: they offer to record.
                recordings = (try? await scope.repo.voicemailGreetings(scope.companyId)) ?? []
            }
        if onlyHostedNumbers(company) {
            Text(AppStrings.translate(appLocale, "settings.callingHostedOnly"))
                .font(.footnote)
                .foregroundStyle(.secondary)
                .padding(.horizontal, 20)
                .padding(.vertical, 6)
        }
        TextBackCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        VoicemailCard(
            scope: scope,
            company: company,
            recordings: recordings,
            reloadGreetings: reloadGreetings,
            onCompanyUpdated: onCompanyUpdated
        )
        // #278: after the voicemail cards, before screening — it is a routing
        // decision about the SAME calls those describe, so it reads as a
        // qualifier on them rather than a new subject.
        AfterHoursCard(
            scope: scope,
            company: company,
            recordings: recordings,
            reloadGreetings: reloadGreetings,
            onCompanyUpdated: onCompanyUpdated
        )
        ScreeningCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        CallerIdCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        MinutesFooter(scope: scope)
    }
}

// MARK: - Missed-call text-back

/// #192 autosave state: mirrors the Android savedState (idle/saving/saved).
private enum TextBackSaveState {
    case idle
    case saving
    case saved
}

private struct TextBackCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var enabled: Bool
    @State private var message: String
    @State private var autosave: DebouncedTextSave
    @State private var saveState: TextBackSaveState = .idle
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    init(scope: SettingsScope, company: CompanyView, onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void) {
        self.scope = scope
        self.company = company
        self.onCompanyUpdated = onCompanyUpdated
        _enabled = State(initialValue: company.mctb_enabled)
        _message = State(initialValue: company.mctb_message ?? Self.defaultText(company))
        _autosave = State(initialValue: DebouncedTextSave(company.mctb_message ?? ""))
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }

    /// In the workspace's language, which is what the caller is sent.
    private static func defaultText(_ company: CompanyView) -> String {
        defaultMessage(
            locale: company.locale,
            key: mctbDefaultKey,
            custom: company.mctb_message,
            effective: company.mctb_effective_message
        )
    }

    private var defaultText: String { Self.defaultText(company) }

    /// The server sends this with NO contact name (a missed call is usually a
    /// brand-new caller) — the preview drops {first_name} exactly as the wire
    /// does.
    private var preview: String {
        applyMergeFields(
            customMessage(message, defaultText: defaultText) ?? defaultText,
            contactName: nil,
            businessName: company.name
        )
    }

    private var savingStatus: String? {
        switch saveState {
        case .saving: t("common.saving")
        case .saved: t("common.saved")
        case .idle: nil
        }
    }

    var body: some View {
        SettingsCard(
            title: t("settings.textBackTitle"), anchor: "missed-call-text-back",
            description: t("settings.textBackIntro")
        ) {
            // The toggle alone decides WHETHER the text-back fires; a blank
            // message means the default ships. The flip is optimistic, reverted
            // with the cause if the PATCH fails.
            LabeledToggleRow(
                label: t("settings.textBackSwitch"),
                supporting: t("settings.textBackSwitchHelp"),
                isOn: enabled,
                enabled: canEdit
            ) { next in
                if !next { autosave.flush() }
                enabled = next
                error = nil
                Task {
                    do {
                        let updated = try await scope.repo.updateCompany(
                            scope.companyId,
                            patch: .object(["mctb_enabled": .bool(next)])
                        )
                        onCompanyUpdated(updated)
                    } catch {
                        enabled = !next
                        self.error = error.userMessage
                    }
                }
            }
            // The send gates refuse a US destination until the campaign is
            // approved, and the text-back is skipped without a trace when they
            // do. A caller who is never texted back is the whole point of the
            // feature.
            if enabled, !usSendApproved(company) {
                ReachNote(
                    text: t(
                        usTextingOff(company)
                            ? "settings.textBackUsTextingOff"
                            : "settings.textBackUsPending"
                    )
                )
            }
            if enabled {
                if canEdit {
                    AutoMessageField(
                        label: t("settings.textBackTitle"),
                        text: Binding(
                            get: { message },
                            set: { next in
                                message = next
                                // Saved as "" while the default is in effect,
                                // whatever the box shows.
                                autosave.schedule(
                                    customMessage(next, defaultText: defaultText) ?? "",
                                    save: persistMessage
                                )
                            }
                        ),
                        defaultText: defaultText,
                        maxLength: 1000,
                        enabled: true,
                        hint: t("settings.textBackHint"),
                        status: savingStatus
                    )
                }
                if !canEdit || preview != message.trimmingCharacters(in: .whitespacesAndNewlines) {
                    PreviewBubble(label: t("settings.textBackPreviewLabel"), text: preview)
                }
            }
            InlineError(error)
            if !canEdit {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.textBackReadOnly"))
            }
        }
        .onDisappear { autosave.flush() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { autosave.flush() }
        }
    }

    private func persistMessage(_ value: String) async -> Bool {
        saveState = .saving
        do {
            let updated = try await scope.repo.updateCompany(
                scope.companyId,
                patch: .object(["mctb_message": value.isEmpty ? .null : .string(value)])
            )
            error = nil
            saveState = .saved
            onCompanyUpdated(updated)
            return true
        } catch {
            saveState = .idle
            self.error = error.userMessage
            return false
        }
    }
}

// MARK: - Voicemail

private struct VoicemailCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let recordings: [VoicemailGreeting]
    let reloadGreetings: @MainActor () async throws -> Void
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var greeting: String
    @State private var saving = false
    @State private var deleting: VoicemailGreeting?
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        company: CompanyView,
        recordings: [VoicemailGreeting],
        reloadGreetings: @escaping @MainActor () async throws -> Void,
        onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void
    ) {
        self.scope = scope
        self.company = company
        self.recordings = recordings
        self.reloadGreetings = reloadGreetings
        self.onCompanyUpdated = onCompanyUpdated
        _greeting = State(initialValue: company.voicemail_greeting ?? Self.spokenDefault(company))
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var readsAloud: Bool { company.voicemail_greeting_id == nil }
    private var playing: VoicemailGreeting? {
        recordings.first { $0.id == company.voicemail_greeting_id }
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var saved: String { company.voicemail_greeting ?? defaultText }
    private var custom: String? { customMessage(greeting, defaultText: defaultText) }
    private var dirty: Bool { custom != customMessage(saved, defaultText: defaultText) }

    /// The spoken default, in the WORKSPACE's language (#228).
    ///
    /// `apps/api/src/messaging/inbound-ring.ts` speaks `defaultGreeting()` to
    /// the caller, and since `8b4e052a` it picks the words from
    /// `companies.locale`. So the preview follows the workspace rather than the
    /// member reading it: an English-reading owner of a French workspace is
    /// shown the French their callers actually hear.
    ///
    /// This docblock previously argued the opposite, correctly, for as long as
    /// the server took no locale.
    private static func spokenDefault(_ company: CompanyView) -> String {
        defaultVoicemailGreeting(companyName: company.name, locale: company.locale)
    }

    private var defaultText: String { Self.spokenDefault(company) }

    var body: some View {
        SettingsCard(
            title: t("settings.voicemailTitle"), anchor: "voicemail",
            description: t("settings.voicemailIntro")
        ) {
            if !recordings.isEmpty { greetingChoice }
            if readsAloud {
                if canEdit {
                    AutoMessageField(
                        label: t("settings.voicemailTitle"),
                        text: $greeting,
                        defaultText: defaultText,
                        maxLength: 500,
                        enabled: !saving,
                        hint: recordings.isEmpty ? t("settings.voicemailReadAloud") : nil
                    )
                } else {
                    PreviewBubble(label: t("settings.voicemailPreviewLabel"), text: saved)
                }
            }
            InlineError(error)
            if canEdit {
                if dirty && readsAloud {
                    Button(saving ? t("common.saving") : t("settings.voicemailSaveAction")) {
                        save("voicemail_greeting", custom)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(BrandColor.olive)
                    .disabled(saving)
                    .padding(.top, 10)
                }
                GreetingRecorderControls(
                    scope: scope,
                    use: .voicemail,
                    recordings: recordings,
                    onRecorded: reloadGreetings
                )
            } else {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.voicemailReadOnly"))
            }
        }
        .confirmDialog(
            t("settingsMore.deleteGreetingTitle", ["name": deleting?.name ?? ""]),
            isPresented: Binding(
                get: { deleting != nil },
                set: { if !$0 { deleting = nil } }
            ),
            message: t("settingsMore.deleteGreetingBody"),
            confirmLabel: t("common.delete"),
            cancelLabel: t("settingsMore.keepIt")
        ) {
            if let deleting { delete(deleting) }
            deleting = nil
        }
    }

    private var greetingOptions: [SelectOption<String?>] {
        [SelectOption<String?>(nil, title: t("settingsMore.writtenGreeting"))]
            + recordings.map {
                let length = formatGreetingDuration($0.duration_ms)
                return SelectOption<String?>($0.id, title: "\($0.name) (\(length))")
            }
    }

    @ViewBuilder
    private var greetingChoice: some View {
        Text(t("settings.voicemailPreviewLabel")).font(.subheadline.weight(.medium))
        HStack {
            SelectField(
                options: greetingOptions,
                selected: company.voicemail_greeting_id,
                label: t("settings.voicemailPreviewLabel"),
                enabled: canEdit && !saving,
                onSelect: { save("voicemail_greeting_id", $0) }
            )
            if let playing, canEdit {
                Button { deleting = playing } label: { Image(systemName: "trash") }
                    .accessibilityLabel(t("settingsMore.deleteGreeting", ["name": playing.name]))
                    .disabled(saving)
            }
        }
    }

    private func save(_ field: String, _ value: String?) {
        let body = JSONValue.object([field: value.map(JSONValue.string) ?? .null])
        attempt(t("settings.voicemailSaved")) {
            onCompanyUpdated(
                try await scope.repo.updateCompany(scope.companyId, patch: body)
            )
        }
    }

    private func delete(_ recording: VoicemailGreeting) {
        attempt(t("settingsMore.greetingDeleted")) {
            try await scope.repo.deleteGreeting(scope.companyId, id: recording.id)
            try await reloadGreetings()
        }
    }

    private func attempt(_ done: String, _ action: @escaping @MainActor () async throws -> Void) {
        error = nil
        saving = true
        Task { @MainActor in
            do {
                try await action()
                scope.showMessage(done)
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

// MARK: - Call screening

/**
 #278 — what an inbound call does after hours.

 Hand-port of `apps/web/src/components/settings/after-hours-calls-card.tsx`
 and `CallingSection.kt`, keeping the three rules that shape it:

 - **The default is the product as it was.** #278's own devil's-advocate
   section is right that a badly-built phone tree makes a small business sound
   like a call centre, so ring-all stays the recommended shape and is first.
 - **Each option states its CONSEQUENCE.** "On-call only" is a label;
   "everyone else's phone stays quiet" is the decision being made.
 - **A setting that cannot fire says so.** With no business hours there is no
   after-hours, and an owner who picks "take a message" and watches nothing
   happen has been failed silently — the worst way to fail somebody.
 */
private struct AfterHoursCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let recordings: [VoicemailGreeting]
    let reloadGreetings: @MainActor () async throws -> Void
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var hoursSet: Bool { hasBusinessHours(company.business_hours) }

    var body: some View {
        SettingsCard(
            title: t("settings.afterHoursTitle"), anchor: "after-hours-calls",
            description: t("settings.afterHoursIntro")
        ) {
            if !hoursSet {
                Text(t("settings.afterHoursNoHours"))
                    .font(.footnote)
                    .padding(.bottom, 8)
            }
            ChoiceCards(
                options: afterHoursChoices.map {
                    ChoiceOption($0.value, title: t($0.labelKey), detail: t($0.detailKey))
                },
                selected: company.after_hours_calls,
                enabled: canEdit && !saving,
                onSelect: { save("after_hours_calls", $0) }
            )
            if company.after_hours_calls != "ring_everyone" { greetingChoice }
            SettingChoiceNote(
                scope: scope,
                settingKey: "after_hours_calls",
                current: .string(company.after_hours_calls),
                defaultLabel: t("settings.afterHoursRingEveryone")
            )
            InlineError(error)
            if !canEdit {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.afterHoursReadOnly"))
            }
            CallEffectNote(scope: scope, reason: "after_hours")
        }
    }

    private var greetingOptions: [SelectOption<String?>] {
        [SelectOption<String?>(nil, title: t("settings.afterHoursUsualGreeting"))]
            + recordings.map { SelectOption<String?>($0.id, title: $0.name) }
    }

    @ViewBuilder
    private var greetingChoice: some View {
        if !recordings.isEmpty {
            Text(t("settings.voicemailPreviewLabel"))
                .font(.subheadline.weight(.medium))
                .padding(.top, 12)
            SelectField(
                options: greetingOptions,
                selected: company.after_hours_greeting_id,
                label: t("settings.voicemailPreviewLabel"),
                enabled: canEdit && !saving,
                onSelect: { save("after_hours_greeting_id", $0) }
            )
        }
        if canEdit {
            GreetingRecorderControls(
                scope: scope,
                use: .afterHours,
                recordings: recordings,
                onRecorded: reloadGreetings
            )
        }
    }

    private func save(_ field: String, _ value: String?) {
        error = nil
        saving = true
        let locale = appLocale
        Task {
            do {
                let updated = try await scope.repo.updateCompany(
                    scope.companyId,
                    patch: .object([field: value.map(JSONValue.string) ?? .null])
                )
                onCompanyUpdated(updated)
                scope.showMessage(
                    AppStrings.translate(locale, "settings.afterHoursUpdated")
                )
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

/// #228: a choice is now a wire value and two catalogue KEYS.
///
/// The words moved out but the list stayed a list, deliberately: the order of
/// these three is the design (the recommended shape first), and a `ForEach` over
/// a table keeps that order in one readable place instead of spreading it down
/// the body of the card.
private struct AfterHoursChoice: Identifiable {
    let value: String
    let labelKey: String
    let detailKey: String
    var id: String { value }
}

/**
 The three shapes, in the order an owner grows through them.

 The middle option's second sentence is the one that stops somebody choosing it
 by mistake: with nobody on call it behaves like the first, because every
 uncertainty widens.
 */
private let afterHoursChoices = [
    AfterHoursChoice(
        value: "ring_everyone",
        labelKey: "settings.afterHoursRingEveryone",
        detailKey: "settings.afterHoursRingEveryoneDetail"
    ),
    AfterHoursChoice(
        value: "on_call_only",
        labelKey: "settings.afterHoursOnCallOnly",
        detailKey: "settings.afterHoursOnCallOnlyDetail"
    ),
    AfterHoursChoice(
        value: "voicemail",
        labelKey: "settings.afterHoursVoicemail",
        detailKey: "settings.afterHoursVoicemailDetail"
    ),
]

private struct ScreeningChoice: Identifiable {
    let value: String
    let labelKey: String
    let detailKey: String
    var id: String { value }
}

private let screeningChoices = [
    ScreeningChoice(
        value: CallScreening.off,
        labelKey: "settings.screeningOff",
        detailKey: "settings.screeningOffDetail"
    ),
    ScreeningChoice(
        value: CallScreening.flag,
        labelKey: "settings.screeningFlag",
        detailKey: "settings.screeningFlagDetail"
    ),
    ScreeningChoice(
        value: CallScreening.divert,
        labelKey: "settings.screeningDivert",
        detailKey: "settings.screeningDivertDetail"
    ),
]

private struct ScreeningCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }

    var body: some View {
        SettingsCard(
            title: t("settings.screeningTitle"), anchor: "call-screening",
            description: t("settings.screeningIntro")
        ) {
            ChoiceCards(
                options: screeningChoices.map {
                    ChoiceOption($0.value, title: t($0.labelKey), detail: t($0.detailKey))
                },
                selected: company.call_screening,
                enabled: canEdit && !saving,
                onSelect: { save($0) }
            )
            SettingChoiceNote(
                scope: scope,
                settingKey: "call_screening",
                current: .string(company.call_screening),
                defaultLabel: t("settings.screeningFlag")
            )
            InlineError(error)
            if !canEdit {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.screeningReadOnly"))
            }
            CallEffectNote(scope: scope, reason: "screened")
        }
    }

    private func save(_ value: String) {
        error = nil
        saving = true
        let locale = appLocale
        Task {
            do {
                let updated = try await scope.repo.updateCompany(
                    scope.companyId,
                    patch: .object(["call_screening": .string(value)])
                )
                onCompanyUpdated(updated)
                scope.showMessage(
                    AppStrings.translate(locale, "settings.screeningUpdated")
                )
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

// MARK: - Caller ID

/// #193: the change awaiting confirmation — value nil = back to the
/// company-name default.
private struct CallerIdChange {
    let value: String?
}

/// #193 mirror of the server's sanitizer (telnyx/voice.ts): the company name
/// reduced to the carrier CNAM alphabet — punctuation drops, whitespace
/// collapses, 15-char cut, no trailing space. Empty when nothing survives.
func cnamFromCompanyName(_ name: String) -> String {
    let alnum = name.replacingOccurrences(
        of: "[^A-Za-z0-9 ]+", with: " ", options: .regularExpression
    )
    let collapsed = alnum
        .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
        .trimmingCharacters(in: .whitespaces)
    return String(collapsed.prefix(15)).trimmingCharacters(in: .whitespaces)
}

/// #193: how long a submitted CNAM change reads as "on its way" (carriers take
/// 1 to 3 days and report no completion, so this mirrors that window).
private let cnamPropagationSeconds: TimeInterval = 3 * 24 * 60 * 60

func cnamChangePending(submittedAt: String?, now: Date = Date()) -> Bool {
    guard let submittedAt, let submitted = parseWireTimestamp(submittedAt) else { return false }
    return now.timeIntervalSince(submitted) < cnamPropagationSeconds
}

/// #193: caller ID defaults to the company name platform-wide. The card shows
/// the server-resolved EFFECTIVE name; changing it is an explicit Change flow
/// with a confirmation step, because CNAM changes crawl through carrier
/// databases for days with no completion signal. The inbound name dip stays a
/// switch that saves on flip.
private struct CallerIdCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var editing = false
    @State private var draft = ""
    @State private var confirming: CallerIdChange?
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var usingCompanyName: Bool { company.caller_id_source == "company_name" }
    private var trimmedDraft: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var draftInvalid: Bool { !trimmedDraft.isEmpty && !isValidCnam(trimmedDraft) }

    var body: some View {
        SettingsCard(
            title: t("settings.callerIdTitle"), anchor: "caller-id",
            description: t("settings.callerIdIntro")
        ) {
            Text(t("settings.callerIdOutboundHeading"))
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Color.primary)
            HStack(alignment: .center, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(company.caller_id_effective ?? t("settings.callerIdNone"))
                        .font(.body)
                    Text(
                        t(
                            usingCompanyName
                                ? "settings.callerIdUsingCompanyName"
                                : "settings.callerIdCustom"
                        )
                    )
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                if canEdit && !editing {
                    Button(t("settings.callerIdChange")) {
                        draft = company.cnam_display_name ?? ""
                        error = nil
                        confirming = nil
                        editing = true
                    }
                    .buttonStyle(.bordered)
                    .tint(BrandColor.olive)
                    .disabled(saving)
                }
            }
            .padding(.top, 4)
            if cnamChangePending(submittedAt: company.cnam_submitted_at) {
                Text(t("settings.callerIdPending"))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .padding(.top, 4)
            }

            if editing && confirming == nil {
                TextField(cnamFromCompanyName(company.name), text: Binding(
                    get: { draft },
                    set: { next in
                        if next.count <= 15 { draft = next }
                    }
                ))
                .textFieldStyle(.roundedBorder)
                .disabled(saving)
                .padding(.top, 10)
                Text(
                    t(
                        draftInvalid
                            ? "settings.callerIdInvalid"
                            : "settings.callerIdNewNameHelp"
                    )
                )
                .font(.caption)
                .foregroundStyle(draftInvalid ? AnyShapeStyle(BrandColor.destructive) : AnyShapeStyle(.secondary))
                .padding(.top, 2)
                if !usingCompanyName {
                    Button(t("settings.callerIdUseCompanyName")) {
                        confirming = CallerIdChange(value: nil)
                    }
                    .buttonStyle(.borderless)
                    .tint(BrandColor.olive)
                    .disabled(saving)
                }
                HStack(spacing: 8) {
                    Button(t("settings.callerIdReview")) {
                        if draftInvalid || trimmedDraft.isEmpty {
                            error = t("settings.callerIdInvalidError")
                            return
                        }
                        if trimmedDraft == company.cnam_display_name {
                            editing = false
                            return
                        }
                        error = nil
                        confirming = CallerIdChange(value: trimmedDraft)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(BrandColor.olive)
                    .disabled(saving)
                    Button(t("common.cancel")) { editing = false }
                        .buttonStyle(.bordered)
                        .disabled(saving)
                }
                .padding(.top, 4)
            }

            if let change = confirming {
                let target = change.value ?? cnamFromCompanyName(company.name)
                VStack(alignment: .leading, spacing: 2) {
                    // Two whole questions rather than a stem plus a suffix: the
                    // parenthetical lands in a different place in French, and a
                    // concatenation would nail it to where English puts it.
                    Text(
                        AppStrings.translate(
                            appLocale,
                            change.value == nil
                                ? "settings.callerIdConfirmCompanyName"
                                : "settings.callerIdConfirm",
                            ["name": target]
                        )
                    )
                    .font(.body)
                    Text(t("settings.callerIdConfirmNote"))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .padding(.top, 2)
                    HStack(spacing: 8) {
                        Button(
                            saving
                                ? t("settings.callerIdSubmitting")
                                : t("settings.callerIdSubmit")
                        ) { submit(change) }
                            .buttonStyle(.borderedProminent)
                            .tint(BrandColor.olive)
                            .disabled(saving)
                        Button(t("settings.callerIdGoBack")) { confirming = nil }
                            .buttonStyle(.bordered)
                            .disabled(saving)
                    }
                    .padding(.top, 8)
                }
                .padding(.top, 10)
            }

            LabeledToggleRow(
                label: t("settings.callerIdLookup"),
                supporting: t("settings.callerIdLookupHelp"),
                isOn: company.caller_id_lookup,
                enabled: canEdit && !saving
            ) { saveLookup($0) }
            InlineError(error)
            if !canEdit {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.callerIdReadOnly"))
            }
        }
    }

    private func submit(_ change: CallerIdChange) {
        error = nil
        saving = true
        let locale = appLocale
        let body = JSONValue.object([
            "cnam_display_name": change.value.map { JSONValue.string($0) } ?? .null,
        ])
        Task {
            do {
                let updated = try await scope.repo.updateCompany(scope.companyId, patch: body)
                onCompanyUpdated(updated)
                editing = false
                confirming = nil
                scope.showMessage(
                    AppStrings.translate(locale, "settings.callerIdSubmitted")
                )
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }

    private func saveLookup(_ next: Bool) {
        error = nil
        saving = true
        Task {
            do {
                let updated = try await scope.repo.updateCompany(
                    scope.companyId,
                    patch: .object(["caller_id_lookup": .bool(next)])
                )
                onCompanyUpdated(updated)
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

// MARK: - Minutes footer

/// The quiet fair-use line — live figures from GET /v1/usage, hidden if it fails.
private struct MinutesFooter: View {
    let scope: SettingsScope

    @State private var usage: Usage?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Group {
            if let voice = usage?.voice, voice.included_minutes > 0 {
                // Two whole sentences rather than one with a clause spliced into
                // the middle: French does not put "Past that…" where English
                // does, and gluing it between two halves would fix the word
                // order of the translation to the word order of the original.
                Text(
                    AppStrings.translate(
                        appLocale,
                        voice.overage_billed
                            ? "settings.minutesFooterOverage"
                            : "settings.minutesFooter",
                        ["minutes": groupDigits(voice.included_minutes)]
                    )
                )
                .font(.footnote)
                .foregroundStyle(.secondary)
                .padding(.horizontal, 20)
                .padding(.vertical, 8)
            }
        }
        .task(id: scope.companyId) {
            usage = try? await scope.repo.usage(scope.companyId)
        }
    }
}
