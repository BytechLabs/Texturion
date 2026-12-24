import SwiftUI

private let maxNameLength = 200

/// The business's name and its number: a new one near here, already picked, or the one it has.
@MainActor
struct BusinessStep: View {
    let repo: SettingsRepository
    /// Set once the workspace is made. It can be changed until it's paid for.
    let company: CompanyView?
    let onContinue: @MainActor (_ name: String, _ number: NumberPick) async throws -> Void
    /// Checks that a number can come over, and goes on when it can.
    let onMoveNumber: @MainActor (_ name: String, _ place: NumberPick, _ e164: String) async throws -> PortabilityCheck
    let onBack: (@MainActor () -> Void)?
    let onSignOut: @MainActor () -> Void

    @State private var name: String
    @State private var nameError: String?
    @State private var startAt: String?
    @State private var pick: NumberPick?
    @State private var bringsNumber = false
    @State private var ownNumber = ""
    @State private var saving = false
    @State private var error: String?
    @FocusState private var ownNumberFocused: Bool

    @Environment(\.appLocale) private var appLocale

    init(
        repo: SettingsRepository,
        company: CompanyView?,
        onContinue: @escaping @MainActor (_ name: String, _ number: NumberPick) async throws -> Void,
        onMoveNumber: @escaping @MainActor (_ name: String, _ place: NumberPick, _ e164: String) async throws
            -> PortabilityCheck,
        onBack: (@MainActor () -> Void)?,
        onSignOut: @escaping @MainActor () -> Void
    ) {
        self.repo = repo
        self.company = company
        self.onContinue = onContinue
        self.onMoveNumber = onMoveNumber
        self.onBack = onBack
        self.onSignOut = onSignOut
        _name = State(initialValue: company?.name ?? "")
        _startAt = State(initialValue: company?.requested_area_code)
        _pick = State(initialValue: company.map {
            NumberPick(country: $0.country, areaCode: $0.requested_area_code, e164: $0.chosen_number_e164)
        })
    }

    var body: some View {
        SetupPage(title: text("setup.title"), onSignOut: onSignOut, onBack: onBack) {
            TextField(text("setup.name"), text: $name, prompt: Text(verbatim: ""))
                .textContentType(.organizationName)
                .textInputAutocapitalization(.words)
                .disabled(saving)
                .fieldBox(text("setup.name"))
                .onChange(of: name) { _, next in
                    if next.count > maxNameLength { name = String(next.prefix(maxNameLength)) }
                    nameError = nil
                }
            InlineError(nameError)
            numberField
                .padding(.top, 16)
            SetupButton(title: text(bringsNumber ? "setup.useNewNumber" : "setup.useOwnNumber")) {
                bringsNumber.toggle()
                error = nil
            }
            .disabled(saving)
            InlineError(error)
            PrimaryButton(title: text(saving ? "setup.saving" : "setup.continue"), enabled: !saving, action: submit)
            SetupNote(text("contactsTasks.emergencyCallsUnavailable"))
            if company == nil { SetupNote(text("setup.joiningTeam")) }
        }
        .task {
            guard startAt == nil else { return }
            // Without an answer the search starts empty, and they type where they are.
            let local = try? await repo.areaCodes(locale: appLocale)
            startAt = local?.first?.code ?? ""
        }
    }

    @ViewBuilder
    private var numberField: some View {
        if bringsNumber {
            VStack(alignment: .leading, spacing: 0) {
                TextField(text("setup.ownNumber"), text: $ownNumber, prompt: Text(verbatim: ""))
                    .textContentType(.telephoneNumber)
                    .keyboardType(.phonePad)
                    .focused($ownNumberFocused)
                    .disabled(saving)
                    .fieldBox(text("setup.ownNumber"))
                    .onChange(of: ownNumber) { error = nil }
                    .onAppear { ownNumberFocused = ownNumber.isEmpty }
                SetupNote(text("setup.ownNumberNote"))
            }
        } else if let startAt {
            NumberPicker(repo: repo, country: nil, startAt: startAt, selection: $pick)
                .disabled(saving)
                .onChange(of: pick) { _, next in
                    if next != nil { error = nil }
                }
        } else {
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 300)
        }
    }

    private func submit() {
        nameError = name.isBlank ? text("setup.nameMissing") : nil
        error = !bringsNumber && pick == nil ? text("setup.numberMissing") : nil
        guard nameError == nil, error == nil else { return }
        saving = true
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do {
                if bringsNumber {
                    error = try await bringNumber(name: trimmedName)
                } else if let pick {
                    try await onContinue(trimmedName, pick)
                }
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }

    /// What stops their own number from coming over, or nil once it's on its way.
    private func bringNumber(name: String) async throws -> String? {
        guard let e164 = normalizeNanpInput(ownNumber) else { return text("setup.ownNumberInvalid") }
        let areaCode = areaCodeOf(e164)
        let places = try await repo.areaCodes(search: areaCode, locale: appLocale)
        guard let place = places.first(where: { $0.code == areaCode }) else {
            return text("setup.ownNumberTollFree")
        }
        let check = try await onMoveNumber(name, NumberPick(country: place.country, areaCode: areaCode), e164)
        return check.portable ? nil : check.reason ?? text("settingsMore.notPortable")
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
