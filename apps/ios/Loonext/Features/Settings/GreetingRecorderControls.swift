import SwiftUI

/// Five seconds apart for three minutes: a 45-second ring, a two-minute recording, and
/// storing it.
private let capturePollNanos: UInt64 = 5_000_000_000
private let capturePollCount = 36

/// The server keeps this many for a workspace and refuses the next.
private let maxGreetings = 25

/// What a new recording is put to work for. The raw value is what the API reads.
enum GreetingUse: String {
    case voicemail
    case afterHours = "after_hours"

    var recordKey: String {
        self == .voicemail ? "settingsMore.record" : "settingsMore.recordAfterHours"
    }

    var nameKey: String {
        self == .voicemail
            ? "settingsMore.greetingDefaultName"
            : "settingsMore.greetingDefaultNameAfterHours"
    }

    var savedKey: String {
        self == .voicemail
            ? "settingsMore.greetingSaved"
            : "settingsMore.greetingSavedAfterHours"
    }
}

private struct PhoneCall {
    var name: String
    var to = ""
    var isCalling = false
}

/// `base`, numbered once a recording has it: the server refuses a repeated name.
func freeGreetingName(_ base: String, recordings: [VoicemailGreeting]) -> String {
    let taken = Set(recordings.map(\.name))
    var name = base
    var count = 2
    while taken.contains(name) {
        name = "\(base) \(count)"
        count += 1
    }
    return name
}

/**
 #309: record a greeting on this phone, or over a call once recording has started or the
 microphone is blocked. Saving one puts it to work for `use` straight away, and only a take that
 can be played back can be saved.

 The web twin is `apps/web/src/components/settings/greeting-recorder.tsx`.
 */
struct GreetingRecorderControls: View {
    let scope: SettingsScope
    let use: GreetingUse
    let recordings: [VoicemailGreeting]
    /// Reads the recordings and the workspace again.
    let onRecorded: @MainActor () async throws -> Void

    @StateObject private var recorder = GreetingRecorder()
    @State private var take: GreetingTake?
    @State private var typedName: String?
    @State private var recording = false
    @State private var pending = false
    @State private var error: String?
    @State private var micFailed = false
    @State private var phoneCall: PhoneCall?
    @State private var callError: String?
    @State private var isDeletingOne = false

    @Environment(\.appLocale) private var appLocale

    private var multipart: MultipartClient {
        MultipartClient(api: scope.graph.api, sessionStore: scope.graph.sessionStore)
    }

    private var suggestedName: String {
        freeGreetingName(t(use.nameKey), recordings: recordings)
    }

    private var name: String { typedName ?? suggestedName }

    /// One recording needs no name; a second one has to be told apart from it.
    private var hasEarlier: Bool { !recordings.isEmpty }

    private var isFull: Bool { recordings.count >= maxGreetings }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if recording {
                HStack(spacing: 12) {
                    Button(t("settingsMore.stop")) { stop() }
                        .buttonStyle(.filled)
                    Text(t("settingsMore.recordingNow")).font(.golos(15))
                }
            } else if let current = take {
                takeControls(current)
            } else if isFull {
                Text(t("settingsMore.greetingsFull", ["count": String(recordings.count)]))
                    .font(.golos(15))
                Button(t("settingsMore.greetingDeleteOne")) { isDeletingOne = true }
                    .buttonStyle(.secondary)
            } else {
                Button(t(hasEarlier ? "settingsMore.recordAnother" : use.recordKey)) { record() }
                    .buttonStyle(.secondary)
            }
            InlineError(error)
            if (recording || micFailed) && !isFull {
                LinkButton(t("settingsMore.recordOnPhone")) { recordByPhone() }
            }
        }
        .padding(.top, 12)
        .onDisappear { recorder.discard() }
        .sheet(
            isPresented: Binding(
                get: { phoneCall != nil },
                set: { if !$0 { phoneCall = nil } }
            )
        ) {
            phoneCallSheet
        }
        .sheet(isPresented: $isDeletingOne) {
            DeleteGreetingSheet(
                scope: scope,
                recordings: recordings,
                onDeleted: onRecorded,
                onDismiss: { isDeletingOne = false }
            )
        }
    }

    @ViewBuilder
    private func takeControls(_ current: GreetingTake) -> some View {
        HStack(spacing: 12) {
            Text(
                t(
                    "settingsMore.recordedLength",
                    ["length": formatGreetingDuration(current.durationMs)]
                )
            )
            .font(.golos(15))
            Button(t("settingsMore.hearItBack")) {
                if !recorder.play(current) { error = t("settingsMore.takeWontPlay") }
            }
            .buttonStyle(.secondary)
            .controlSize(.small)
            .disabled(pending)
        }
        if hasEarlier {
            TextField(
                t("settingsMore.nameIt"),
                text: Binding(get: { name }, set: { typedName = $0 })
            )
            .textFieldStyle(.roundedBorder)
            .disabled(pending)
        }
        HStack(spacing: 8) {
            Button(t(pending ? "common.saving" : "settingsMore.saveGreeting")) { save(current) }
                .buttonStyle(.filled)
                .disabled(pending || name.trimmingCharacters(in: .whitespaces).isEmpty)
            Button(t("settingsMore.recordAgain")) { discard() }
                .buttonStyle(.secondary)
                .disabled(pending)
        }
    }

    @ViewBuilder
    private var phoneCallSheet: some View {
        let isCalling = phoneCall?.isCalling == true
        NavigationStack {
            Form {
                if isCalling {
                    Text(t("settingsMore.captureSteps"))
                } else {
                    Section {
                        TextField(
                            t("settingsMore.yourNumber"),
                            text: Binding(
                                get: { phoneCall?.to ?? "" },
                                set: { phoneCall?.to = $0 }
                            )
                        )
                        .keyboardType(.phonePad)
                        .textContentType(.telephoneNumber)
                        if hasEarlier {
                            TextField(
                                t("settingsMore.nameIt"),
                                text: Binding(
                                    get: { phoneCall?.name ?? "" },
                                    set: { phoneCall?.name = $0 }
                                )
                            )
                        }
                    } footer: {
                        Text(t("settingsMore.recordOnPhoneBody"))
                    }
                }
                InlineError(callError)
            }
            .navigationTitle(
                isCalling
                    ? t("settingsMore.callingNow", ["number": phoneCall?.to ?? ""])
                    : t("settingsMore.recordOnPhone")
            )
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(t(isCalling ? "common.close" : "common.cancel")) { phoneCall = nil }
                }
                if !isCalling {
                    SheetMainAction {
                        Button(t(pending ? "settingsMore.calling" : "settingsMore.callMe")) {
                            callMe()
                        }
                        .disabled(!canCall)
                    }
                }
            }
        }
    }

    private var canCall: Bool {
        guard let phoneCall, !pending else { return false }
        return ![phoneCall.to, phoneCall.name].contains {
            $0.trimmingCharacters(in: .whitespaces).isEmpty
        }
    }

    private func record() {
        // A call that holds the audio session comes back as `.couldNotStart`.
        let refusal = recorder.start(callInProgress: false)
        error = refusal?.message(appLocale)
        recording = refusal == nil
        micFailed = refusal != nil
    }

    private func recordByPhone() {
        recorder.discard()
        recording = false
        micFailed = false
        error = nil
        callError = nil
        phoneCall = PhoneCall(name: suggestedName)
    }

    private func stop() {
        recording = false
        take = recorder.finish()
        if take == nil { error = t("settingsMore.nothingRecorded") }
    }

    private func discard() {
        recorder.discard()
        take = nil
        typedName = nil
    }

    private func save(_ current: GreetingTake) {
        let wantedName = name.trimmingCharacters(in: .whitespaces)
        let saved = t(use.savedKey)
        Task { @MainActor in
            pending = true
            error = nil
            defer { pending = false }
            do {
                _ = try await multipart.postFile(
                    path: "/v1/voicemail-greetings",
                    companyId: scope.companyId,
                    fields: [
                        ("name", wantedName),
                        ("duration_ms", String(current.durationMs)),
                        ("use_for", use.rawValue),
                    ],
                    fileField: "file",
                    fileName: "greeting.m4a",
                    contentType: "audio/mp4",
                    bytes: current.audio
                )
                discard()
                try await onRecorded()
                scope.showMessage(saved)
            } catch {
                self.error = error.userMessage
            }
        }
    }

    private func callMe() {
        guard let call = phoneCall else { return }
        let wantedName = call.name.trimmingCharacters(in: .whitespaces)
        Task { @MainActor in
            pending = true
            callError = nil
            do {
                try await scope.repo.greetingCaptureCall(
                    scope.companyId,
                    name: wantedName,
                    to: call.to.trimmingCharacters(in: .whitespaces),
                    use: use
                )
                pending = false
                phoneCall?.isCalling = true
                await awaitRecording(named: wantedName)
            } catch {
                pending = false
                callError = error.userMessage
            }
        }
    }

    /// Goes on after the sheet is closed: closing it does not end the call.
    private func awaitRecording(named wantedName: String) async {
        let saved = t(use.savedKey)
        for _ in 0..<capturePollCount {
            try? await Task.sleep(nanoseconds: capturePollNanos)
            let latest = (try? await scope.repo.voicemailGreetings(scope.companyId)) ?? []
            let isListed = latest.contains { $0.name == wantedName }
            if isListed, (try? await onRecorded()) != nil {
                phoneCall = nil
                scope.showMessage(saved)
                return
            }
        }
    }
}

/// The greetings, any of which can go without being put to use first, and then the
/// question about the picked one. Keeping it goes back to the list.
private struct DeleteGreetingSheet: View {
    let scope: SettingsScope
    let recordings: [VoicemailGreeting]
    let onDeleted: @MainActor () async throws -> Void
    let onDismiss: @MainActor () -> Void

    @State private var deleting: VoicemailGreeting?
    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    /// The ones that can go without a caller noticing come first.
    private var rows: [VoicemailGreeting] {
        recordings.filter { $0.in_use != true } + recordings.filter { $0.in_use == true }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        if let deleting {
            ConfirmSheet(
                title: t("settingsMore.deleteGreetingTitle", ["name": deleting.name]),
                message: deleting.in_use == false ? nil : t("settingsMore.deleteGreetingBody"),
                confirmLabel: t("common.delete"),
                destructive: true,
                pending: pending,
                error: error,
                dismissLabel: t("settingsMore.keepIt"),
                onConfirm: { delete(deleting) },
                onDismiss: {
                    self.deleting = nil
                    error = nil
                }
            )
        } else {
            SettingSheet(title: t("settingsMore.greetingDeleteOne")) {
                ForEach(rows) { recording in
                    if recording.id != rows.first?.id { RowDivider() }
                    ItemRow(
                        title: recording.name,
                        value: formatGreetingDuration(recording.duration_ms),
                        onOpen: { deleting = recording }
                    ) {
                        if recording.in_use == true {
                            StatusPill(label: t("settingsMore.greetingInUse"), tone: .neutral)
                        }
                    }
                }
            }
        }
    }

    private func delete(_ recording: VoicemailGreeting) {
        let deleted = t("settingsMore.greetingDeleted")
        Task { @MainActor in
            pending = true
            error = nil
            defer { pending = false }
            do {
                try await scope.repo.deleteGreeting(scope.companyId, id: recording.id)
                try await onDeleted()
                scope.showMessage(deleted)
                onDismiss()
            } catch {
                self.error = error.userMessage
            }
        }
    }
}
