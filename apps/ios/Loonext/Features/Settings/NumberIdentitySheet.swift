import SwiftUI

/// #307 — "How this line answers".
///
/// Hand-port of `apps/web/src/components/settings/number-identity-dialog.tsx`
/// and `NumberIdentityDialog.kt`. A workspace running a service line and a
/// sales line had ONE identity across both, so somebody who bought a second
/// number BECAUSE it is a different business found the product quietly making
/// it the same one.
///
/// The three rules the web version establishes, kept identical here — three
/// clients describing one model three different ways is the #437 failure:
///
/// - **Every box starts at what a caller ACTUALLY gets**, never blank. An empty
///   field cannot tell an owner what the line does today, and showing that
///   before it changes is this screen's whole job. *Applying: Smart Defaults.*
/// - **Inherited is stated per field.** Without it, somebody editing a box
///   cannot tell whether they are fixing a sales greeting or rewriting the one
///   every customer already knows.
/// - **The way back is worded as its outcome** — "Use the workspace's", not
///   "Clear". Clear implies empty, and empty is the one thing this cannot mean:
///   a cleared greeting restores the workspace's rather than silencing the
///   line. *Applying: Ethical Friction.*
struct NumberIdentitySheet: View {
    let scope: SettingsScope
    let number: PhoneNumberSummary
    let onDismiss: @MainActor () -> Void

    @State private var loaded: LoadState<NumberIdentity> = .loading
    @State private var retryKey = 0
    @State private var label = ""
    @State private var greeting = ""
    @State private var away = ""
    @State private var mctbMessage = ""
    @State private var mctbEnabled = false
    @State private var pending = false
    /// #309: only to put NAMES on the id the identity already carries. An empty
    /// list is every workspace until somebody records something, and it hides
    /// the picker entirely.
    @State private var greetings: [VoicemailGreeting] = []
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text(AppStrings.translate(appLocale, "settingsMore.numberIdentityIntro"))
                    .font(.golos(13))
                    .foregroundStyle(.secondary)

                    switch loaded {
                    case .loading:
                        ProgressView()
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 20)
                    case .failed(let message):
                        LoadError(message: message, variant: .inline) { retryKey += 1 }
                            .padding(.top, 12)
                    case .ready(let identity):
                        if !greetings.isEmpty {
                            greetingPicker(identity)
                        }
                        // #278: what THIS line does after hours. Per number
                        // because a service line and a sales line are two
                        // businesses, and the one that must reach somebody at
                        // 3am is rarely the one taking invoice questions.
                        afterHoursPicker(identity)
                        // #278: how THIS line rings, and for how long.
                        ringPicker(identity)
                        field(
                            title: AppStrings.translate(
                                appLocale, "settingsMore.lineNameTitle"
                            ),
                            hint: AppStrings.translate(
                                appLocale, "settingsMore.lineNameHint"
                            ),
                            text: $label,
                            multiline: false,
                            inherited: identity.label.inherited,
                            restore: { restore("label") }
                        )
                        field(
                            title: AppStrings.translate(
                                appLocale, "settingsMore.voicemailGreetingTitle"
                            ),
                            hint: AppStrings.translate(
                                appLocale, "settingsMore.voicemailGreetingHint"
                            ),
                            text: $greeting,
                            multiline: true,
                            inherited: identity.voicemail_greeting.inherited,
                            restore: { restore("voicemail_greeting") }
                        )
                        field(
                            title: AppStrings.translate(
                                appLocale, "settingsMore.afterHoursReplyTitle"
                            ),
                            hint: AppStrings.translate(
                                appLocale, "settingsMore.afterHoursReplyHint"
                            ),
                            text: $away,
                            multiline: true,
                            inherited: identity.away_message.inherited,
                            restore: { restore("away_message") }
                        )
                        toggleRow(
                            title: AppStrings.translate(
                                appLocale, "settingsMore.missedCallBackTitle"
                            ),
                            hint: AppStrings.translate(
                                appLocale, "settingsMore.missedCallBackHint"
                            ),
                            inherited: identity.mctb_enabled.inherited,
                            restore: { restore("mctb_enabled") }
                        )
                        field(
                            title: AppStrings.translate(
                                appLocale, "settingsMore.missedCallTextTitle"
                            ),
                            hint: AppStrings.translate(
                                appLocale, "settingsMore.missedCallTextHint"
                            ),
                            text: $mctbMessage,
                            multiline: true,
                            inherited: identity.mctb_message.inherited,
                            restore: { restore("mctb_message") }
                        )
                    }
                    InlineError(error)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
            }
            .navigationTitle(
                AppStrings.translate(appLocale, "settingsMore.numberIdentityTitle")
            )
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(AppStrings.translate(appLocale, "common.cancel")) { onDismiss() }
                        .disabled(pending)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(
                        AppStrings.translate(
                            appLocale,
                            pending ? "common.saving" : "common.save"
                        )
                    ) { save() }
                        .disabled(!isReady || pending)
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(pending)
        .task(id: scope.companyId) {
            // A greeting list that will not load hides the picker rather than
            // failing the sheet: the other five fields are still editable, and
            // this one has a safe default already in force.
            greetings = (try? await scope.repo.voicemailGreetings(scope.companyId)) ?? []
        }
        .task(id: "\(number.id)|\(retryKey)") {
            loaded = .loading
            do {
                let identity = try await scope.repo.numberIdentity(
                    scope.companyId,
                    numberId: number.id
                )
                seed(identity)
                loaded = .ready(identity)
            } catch {
                loaded = .failed(error.userMessage)
            }
        }
    }

    /// One field, saying whether it is this line's own or the workspace's.
    @ViewBuilder
    private func field(
        title: String,
        hint: String,
        text: Binding<String>,
        multiline: Bool,
        inherited: Bool,
        restore: @escaping @MainActor () -> Void
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(.golos(14, weight: .medium))
                Spacer()
                if inherited {
                    Text(AppStrings.translate(appLocale, "settingsMore.inheritSame"))
                        .font(.golos(12))
                        .foregroundStyle(.secondary)
                } else {
                    Button(AppStrings.translate(appLocale, "settingsMore.inheritUse")) { restore() }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .disabled(pending)
                }
            }
            if multiline {
                TextField(title, text: text, axis: .vertical)
                    .lineLimit(3...6)
                    .textFieldStyle(.roundedBorder)
                    .disabled(pending)
            } else {
                TextField(title, text: text)
                    .textFieldStyle(.roundedBorder)
                    .disabled(pending)
            }
            Text(hint).font(.golos(12)).foregroundStyle(.secondary)
        }
        .padding(.top, 14)
    }

    /// The one control here that is not a box.
    ///
    /// A switch is two-state and the setting is three — on, off, and follow the
    /// workspace. Rather than invent a third position nobody would recognise,
    /// the third state is carried by the same per-field affordance every other
    /// row already uses. One model across the sheet beats a second one learned
    /// for a single line.
    @ViewBuilder
    private func toggleRow(
        title: String,
        hint: String,
        inherited: Bool,
        restore: @escaping @MainActor () -> Void
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(.golos(14, weight: .medium))
                Spacer()
                if inherited {
                    Text(AppStrings.translate(appLocale, "settingsMore.inheritSame"))
                        .font(.golos(12))
                        .foregroundStyle(.secondary)
                } else {
                    Button(AppStrings.translate(appLocale, "settingsMore.inheritUse")) { restore() }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .disabled(pending)
                }
                Toggle("", isOn: $mctbEnabled)
                    .labelsHidden()
                    .disabled(pending)
            }
            Text(hint).font(.golos(12)).foregroundStyle(.secondary)
        }
        .padding(.top, 14)
    }

    /// #309 — which voice, before which words.
    ///
    /// The first row is what this line plays until somebody chooses otherwise: the
    /// workspace's recording, or the written words when there is none.
    @ViewBuilder
    private func greetingPicker(_ identity: NumberIdentity) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(AppStrings.translate(appLocale, "settingsMore.voicemailVoice"))
                    .font(.golos(14, weight: .medium))
                Spacer()
                if identity.voicemail_greeting_id.inherited {
                    Text(AppStrings.translate(appLocale, "settingsMore.inheritSame"))
                        .font(.golos(12))
                        .foregroundStyle(.secondary)
                } else {
                    Button(AppStrings.translate(appLocale, "settingsMore.inheritUse")) { restore("voicemail_greeting_id") }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .disabled(pending)
                }
            }
            SelectField(
                options: greetingOptions(identity),
                selected: chosenGreetingId(identity) ?? inheritTag,
                label: AppStrings.translate(appLocale, "settingsMore.voicemailVoice"),
                enabled: !pending,
                onSelect: { selectGreeting($0 == inheritTag ? nil : $0) }
            )
            Text(AppStrings.translate(appLocale, "settingsMore.recordingFallbackHint"))
            .font(.golos(12))
            .foregroundStyle(.secondary)
        }
        .padding(.top, 14)
    }

    private func chosenGreetingId(_ identity: NumberIdentity) -> String? {
        identity.voicemail_greeting_id.inherited ? nil : identity.voicemail_greeting_id.value
    }

    private func greetingOptions(_ identity: NumberIdentity) -> [SelectOption<String>] {
        // Its own written words win over the workspace's recording.
        let followedId = identity.voicemail_greeting.inherited
            ? knownWorkspaceValue(
                inherited: identity.voicemail_greeting_id.inherited,
                value: identity.voicemail_greeting_id.value,
                workspace: scope.me.company?.voicemail_greeting_id
            )
            : nil
        let followed = greetings.first { $0.id == followedId }
        let first = followed.map { inheritChoiceLabel($0.name) }
            ?? AppStrings.translate(appLocale, "settingsMore.writtenGreeting")
        let others = greetings.filter {
            offeredBesideDefault($0.id, default: followedId, stored: chosenGreetingId(identity))
        }
        return [SelectOption(inheritTag, title: first)]
            + others.map { SelectOption($0.id, title: $0.name) }
    }

    private func afterHoursPicker(_ identity: NumberIdentity) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(AppStrings.translate(appLocale, "settingsMore.afterHoursCalls"))
                    .font(.golos(14, weight: .medium))
                Spacer()
                if identity.after_hours_calls.inherited {
                    Text(AppStrings.translate(appLocale, "settingsMore.inheritSame"))
                        .font(.golos(12))
                        .foregroundStyle(.secondary)
                } else {
                    Button(AppStrings.translate(appLocale, "settingsMore.inheritUse")) { restore("after_hours_calls") }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .disabled(pending)
                }
            }
            // Inherit FIRST: it is what every line does until somebody says otherwise,
            // and the option that is always correct is the one that needs no thought.
            //
            // #717: it names what it inherits, and that value is not offered a second
            // time beside it.
            SelectField(
                options: [SelectOption(inheritTag, title: inheritChoiceLabel(afterHoursKnown(identity).map(afterHoursLabel)))]
                    + choicesBesideDefault(
                        afterHoursChoices,
                        default: afterHoursKnown(identity),
                        stored: identity.after_hours_calls.inherited
                            ? nil : identity.after_hours_calls.value
                    ).map { SelectOption($0, title: afterHoursLabel($0)) },
                selected: identity.after_hours_calls.inherited
                    ? inheritTag
                    : (identity.after_hours_calls.value ?? inheritTag),
                label: AppStrings.translate(appLocale, "settingsMore.afterHoursCalls"),
                enabled: !pending,
                onSelect: { selectAfterHours($0 == inheritTag ? nil : $0) }
            )
            Text(AppStrings.translate(appLocale, "settingsMore.afterHoursHint"))
            .font(.golos(12))
            .foregroundStyle(.secondary)
        }
        .padding(.top, 14)
    }

    private func ringPicker(_ identity: NumberIdentity) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(AppStrings.translate(appLocale, "settingsMore.ringHow"))
                    .font(.golos(14, weight: .medium))
                Spacer()
                if identity.ring_strategy.inherited {
                    Text(AppStrings.translate(appLocale, "settingsMore.inheritSame"))
                        .font(.golos(12))
                        .foregroundStyle(.secondary)
                } else {
                    Button(AppStrings.translate(appLocale, "settingsMore.inheritUse")) { restore("ring_strategy") }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .disabled(pending)
                }
            }
            SelectField(
                options: [SelectOption(inheritTag, title: inheritChoiceLabel(ringStrategyKnown(identity).map(ringStrategyLabel)))]
                    + choicesBesideDefault(
                        ringStrategyChoices,
                        default: ringStrategyKnown(identity),
                        stored: identity.ring_strategy.inherited
                            ? nil : identity.ring_strategy.value
                    ).map { SelectOption($0, title: ringStrategyLabel($0)) },
                selected: identity.ring_strategy.inherited
                    ? inheritTag
                    : (identity.ring_strategy.value ?? inheritTag),
                label: AppStrings.translate(appLocale, "settingsMore.ringHow"),
                enabled: !pending,
                onSelect: { setRingStrategy($0 == inheritTag ? nil : $0) }
            )
            HStack(alignment: .firstTextBaseline) {
                Text(AppStrings.translate(appLocale, "settingsMore.ringHowLong"))
                    .font(.golos(14, weight: .medium))
                Spacer()
                if identity.ring_seconds.inherited {
                    Text(AppStrings.translate(appLocale, "settingsMore.inheritSame"))
                        .font(.golos(12))
                        .foregroundStyle(.secondary)
                } else {
                    Button(AppStrings.translate(appLocale, "settingsMore.inheritUse")) { restore("ring_seconds") }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .disabled(pending)
                }
            }
            // -1 is the inherit value here rather than a string, because the value this
            // select holds is a number.
            SelectField(
                options: [SelectOption(-1, title: inheritChoiceLabel(ringSecondsKnown(identity).map(ringSecondsLabel)))]
                    + choicesBesideDefault(
                        ringSecondChoices,
                        default: ringSecondsKnown(identity),
                        stored: identity.ring_seconds.inherited
                            ? nil : identity.ring_seconds.value
                    ).map { SelectOption($0, title: ringSecondsLabel($0)) },
                selected: identity.ring_seconds.inherited
                    ? -1
                    : (identity.ring_seconds.value ?? -1),
                label: AppStrings.translate(appLocale, "settingsMore.ringHowLong"),
                enabled: !pending,
                onSelect: { setRingSeconds($0 == -1 ? nil : $0) }
            )
        }
        .padding(.top, 14)
    }

    // MARK: #717 — the inherit choice names what it inherits

    /// What the workspace sets, for the inherit choice to name. A field that
    /// follows the workspace carries the workspace's value itself, which is the
    /// freshest answer; otherwise the company's. Nil is "unknown", and an
    /// unknown default names nothing and hides nothing.
    private func knownWorkspaceValue<T>(inherited: Bool, value: T?, workspace: T?) -> T? {
        if inherited, let value { return value }
        return workspace
    }

    private func afterHoursKnown(_ identity: NumberIdentity) -> String? {
        knownWorkspaceValue(
            inherited: identity.after_hours_calls.inherited,
            value: identity.after_hours_calls.value,
            workspace: scope.me.company?.after_hours_calls
        )
    }

    private func ringStrategyKnown(_ identity: NumberIdentity) -> String? {
        knownWorkspaceValue(
            inherited: identity.ring_strategy.inherited,
            value: identity.ring_strategy.value,
            workspace: scope.me.company?.ring_strategy
        )
    }

    private func ringSecondsKnown(_ identity: NumberIdentity) -> Int? {
        knownWorkspaceValue(
            inherited: identity.ring_seconds.inherited,
            value: identity.ring_seconds.value,
            workspace: scope.me.company?.ring_seconds
        )
    }

    /// "Same as your workspace", naming the value when it is known.
    private func inheritChoiceLabel(_ valueLabel: String?) -> String {
        guard let valueLabel else {
            return AppStrings.translate(appLocale, "settingsMore.inheritSame")
        }
        return AppStrings.translate(
            appLocale, "settingsMore.inheritSameNamed", ["value": valueLabel]
        )
    }

    private func afterHoursLabel(_ value: String) -> String {
        switch value {
        case "on_call_only":
            return AppStrings.translate(appLocale, "settingsMore.afterHoursOnCallOnly")
        case "voicemail":
            return AppStrings.translate(appLocale, "settingsMore.afterHoursVoicemail")
        default:
            return AppStrings.translate(appLocale, "settingsMore.afterHoursRingEveryone")
        }
    }

    private func ringStrategyLabel(_ value: String) -> String {
        AppStrings.translate(
            appLocale,
            value == "in_turn" ? "settingsMore.ringInTurn" : "settingsMore.ringAll"
        )
    }

    private func ringSecondsLabel(_ value: Int) -> String {
        AppStrings.translate(
            appLocale, "settingsMore.ringSeconds", ["seconds": String(value)]
        )
    }

    private func setRingStrategy(_ value: String?) {
        saveIdentity(.object([
            "ring_strategy": value.map { JSONValue.string($0) } ?? .null
        ]))
    }

    private func setRingSeconds(_ value: Int?) {
        saveIdentity(.object([
            "ring_seconds": value.map { JSONValue.number(Double($0)) } ?? .null
        ]))
    }

    /// One field, saved and re-seeded. #278 added three call sites that
    /// differed only in the body, and a third hand-rolled Task block is how
    /// one of them ends up forgetting to re-seed.
    private func saveIdentity(_ body: JSONValue) {
        Task { @MainActor in
            pending = true
            error = nil
            defer { pending = false }
            do {
                let next = try await scope.repo.setNumberIdentity(
                    scope.companyId,
                    numberId: number.id,
                    body: body
                )
                seed(next)
                loaded = .ready(next)
            } catch {
                self.error = error.userMessage
            }
        }
    }

    /// Route this line's after-hours calls, or nil to follow the workspace.
    private func selectAfterHours(_ value: String?) {
        Task { @MainActor in
            pending = true
            error = nil
            defer { pending = false }
            do {
                let next = try await scope.repo.setNumberIdentity(
                    scope.companyId,
                    numberId: number.id,
                    body: .object([
                        "after_hours_calls": value.map { JSONValue.string($0) } ?? .null
                    ])
                )
                seed(next)
                loaded = .ready(next)
            } catch {
                self.error = error.userMessage
            }
        }
    }

    /// Choose a recording, or null to go back to what the workspace plays.
    private func selectGreeting(_ id: String?) {
        Task { @MainActor in
            pending = true
            error = nil
            defer { pending = false }
            do {
                let next = try await scope.repo.setNumberIdentity(
                    scope.companyId,
                    numberId: number.id,
                    body: .object([
                        "voicemail_greeting_id": id.map { JSONValue.string($0) } ?? .null
                    ])
                )
                seed(next)
                loaded = .ready(next)
            } catch {
                self.error = error.userMessage
            }
        }
    }

    private var isReady: Bool {
        if case .ready = loaded { return true }
        return false
    }

    /// The boxes start at what a caller GETS, inherited or not.
    private func seed(_ identity: NumberIdentity) {
        label = identity.label.value ?? ""
        greeting = identity.voicemail_greeting.value ?? ""
        away = identity.away_message.value ?? ""
        mctbMessage = identity.mctb_message.value ?? ""
        // Starts at what a missed caller gets TODAY, never off — an owner who
        // flipped a wrongly-off switch ON would change nothing visible and
        // silently stop this line following the workspace from then on.
        mctbEnabled = identity.mctb_enabled.value
    }

    /// Send null for ONE field: that is what "use the workspace's" means.
    private func restore(_ field: String) {
        Task { @MainActor in
            pending = true
            error = nil
            defer { pending = false }
            do {
                let next = try await scope.repo.setNumberIdentity(
                    scope.companyId,
                    numberId: number.id,
                    body: .object([field: .null])
                )
                seed(next)
                loaded = .ready(next)
            } catch {
                self.error = error.userMessage
            }
        }
    }

    /// Only what CHANGED.
    ///
    /// A field left alone must not be sent: posting the resolved value back
    /// would turn an inherited field into an override just by opening this
    /// sheet, and the line would stop following the workspace with nothing
    /// looking wrong until somebody edited the workspace greeting and one line
    /// ignored it.
    private func patchBody(_ current: NumberIdentity) -> JSONValue {
        var body: [String: JSONValue] = [:]
        if label != (current.label.value ?? "") { body["label"] = .string(label) }
        if greeting != (current.voicemail_greeting.value ?? "") {
            body["voicemail_greeting"] = .string(greeting)
        }
        if away != (current.away_message.value ?? "") {
            body["away_message"] = .string(away)
        }
        if mctbMessage != (current.mctb_message.value ?? "") {
            body["mctb_message"] = .string(mctbMessage)
        }
        // The switch, by the same rule: flipping it to the value it already
        // shows is not a change, and sending it anyway would turn an inherited
        // toggle into an override just by opening this sheet.
        if mctbEnabled != current.mctb_enabled.value {
            body["mctb_enabled"] = .bool(mctbEnabled)
        }
        return .object(body)
    }

    private func save() {
        guard case .ready(let current) = loaded else { return }
        Task { @MainActor in
            pending = true
            error = nil
            defer { pending = false }
            do {
                _ = try await scope.repo.setNumberIdentity(
                    scope.companyId,
                    numberId: number.id,
                    body: patchBody(current)
                )
                onDismiss()
            } catch {
                self.error = error.userMessage
            }
        }
    }
}

/// #278: "follow the workspace" is a real choice here, not an absence, so the
/// picker needs a tag for it — SwiftUI cannot select nil.
private let inheritTag = "__inherit__"

/// The same four the workspace card offers, so the two never disagree about
/// what a reasonable ring length is.
let ringSecondChoices = [15, 20, 30, 45]

private let afterHoursChoices = ["ring_everyone", "on_call_only", "voicemail"]

private let ringStrategyChoices = ["all", "in_turn"]
