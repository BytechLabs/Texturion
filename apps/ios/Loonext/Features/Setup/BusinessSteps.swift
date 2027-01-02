import SwiftUI

private let maxNameLength = 200

/// What the business is called.
@MainActor
struct NameStep: View {
    @Binding var name: String
    /// Somebody without a workspace may have meant to join one.
    let canJoinTeam: Bool
    let onContinue: @MainActor () -> Void
    let onBack: (@MainActor () -> Void)?
    let onSignOut: @MainActor () -> Void

    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SetupPage(title: text("setup.nameTitle"), onSignOut: onSignOut, onBack: onBack) {
            TextField(text("setup.name"), text: $name, prompt: Text(verbatim: ""))
                .textContentType(.organizationName)
                .textInputAutocapitalization(.words)
                .submitLabel(.continue)
                .onSubmit(submit)
                .fieldBox(text("setup.name"))
                .onChange(of: name) { _, next in
                    if next.count > maxNameLength { name = String(next.prefix(maxNameLength)) }
                    error = nil
                }
            InlineError(error)
            PrimaryButton(title: text("setup.continue"), enabled: true, action: submit)
                .padding(.top, 16)
            if canJoinTeam { SetupNote(text("setup.joiningTeam")) }
        }
    }

    private func submit() {
        if name.isBlank {
            error = text("setup.nameMissing")
        } else {
            onContinue()
        }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

/// A new number near them, already picked.
@MainActor
struct NumberStep: View {
    let repo: SettingsRepository
    @Binding var pick: NumberPick?
    let onContinue: @MainActor (NumberPick) async throws -> Void
    let onUseOwn: @MainActor () -> Void
    let onBack: @MainActor () -> Void
    let onSignOut: @MainActor () -> Void

    @State private var startAt: String?
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SetupPage(title: text("setup.numberTitle"), onSignOut: onSignOut, onBack: onBack) {
            if let startAt {
                NumberPicker(repo: repo, country: nil, startAt: startAt, selection: $pick, onUseOwn: onUseOwn)
                    .disabled(saving)
                    .onChange(of: pick) { _, next in
                        if next != nil { error = nil }
                    }
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, minHeight: 300)
            }
            ContinueButton(saving: $saving, error: $error) {
                guard let pick else { return text("setup.numberMissing") }
                try await onContinue(pick)
                return nil
            }
            SetupNote(text("setup.emergencyCalls"))
        }
        .task {
            guard startAt == nil else { return }
            if let pick {
                startAt = pick.areaCode
                return
            }
            // Without an answer the search starts empty, and they type where they are.
            let local = try? await repo.areaCodes(locale: appLocale)
            startAt = local?.first?.code ?? ""
        }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

/// The number they already have at another carrier.
@MainActor
struct OwnNumberStep: View {
    let repo: SettingsRepository
    @Binding var number: String
    /// Checks that a number can come over, and goes on when it can.
    let onMove: @MainActor (_ place: NumberPick, _ e164: String) async throws -> PortabilityCheck
    let onBack: @MainActor () -> Void
    let onSignOut: @MainActor () -> Void

    @State private var saving = false
    @State private var error: String?
    /// Why the other carrier won't let this number go.
    @State var refusal: String?
    @FocusState private var isFocused: Bool

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SetupPage(title: text("setup.ownNumberTitle"), onSignOut: onSignOut, onBack: onBack) {
            TextField(text("setup.ownNumber"), text: $number, prompt: Text(verbatim: ""))
                .textContentType(.telephoneNumber)
                .keyboardType(.phonePad)
                .focused($isFocused)
                .disabled(saving)
                .fieldBox(text("setup.ownNumber"))
                .onChange(of: number) {
                    error = nil
                    refusal = nil
                }
                .startsFocused($isFocused, if: number.isEmpty)
            if let refusal {
                Text(refusal)
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 12)
                PrimaryButton(title: text("setup.newNumberInstead"), enabled: true, action: onBack)
                    .padding(.top, 16)
            } else {
                SetupNote(text("setup.ownNumberNote"))
                ContinueButton(saving: $saving, error: $error, action: move)
            }
        }
    }

    /// What stops the number from coming over, or nil once it's on its way.
    private func move() async throws -> String? {
        guard let e164 = normalizeNanpInput(number) else { return text("setup.ownNumberInvalid") }
        let areaCode = areaCodeOf(e164)
        let places = try await repo.areaCodes(search: areaCode, locale: appLocale)
        guard let place = places.first(where: { $0.code == areaCode }) else {
            return text("setup.ownNumberTollFree")
        }
        let check = try await onMove(NumberPick(country: place.country, areaCode: areaCode), e164)
        if !check.portable { refusal = portRefusal(check.reason, appLocale) }
        return nil
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

/// Busy while `action` runs. `action` returns what to fix, or nil when it went through.
@MainActor
struct ContinueButton: View {
    @Binding var saving: Bool
    @Binding var error: String?
    let action: @MainActor () async throws -> String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        InlineError(error)
        PrimaryButton(
            title: AppStrings.translate(appLocale, saving ? "setup.saving" : "setup.continue"),
            enabled: !saving
        ) {
            saving = true
            error = nil
            Task {
                do {
                    error = try await action()
                } catch {
                    self.error = error.userMessage
                }
                saving = false
            }
        }
        .padding(.top, 16)
    }
}
