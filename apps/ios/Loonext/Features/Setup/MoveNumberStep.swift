import SwiftUI

/// The other carrier's account details, which it checks before letting the number go.
@MainActor
struct MoveNumberStep: View {
    let repo: SettingsRepository
    let moving: MovingNumber
    let company: CompanyView
    let onBack: @MainActor () -> Void
    let onDone: @MainActor () -> Void
    let onSignOut: @MainActor () -> Void

    @State private var form: PortForm
    @State private var wantsTemporaryNumber = false
    @State private var saving = false
    @State private var error: String?
    @State private var idempotencyKey = UUID().uuidString

    @Environment(\.appLocale) private var appLocale

    init(
        repo: SettingsRepository,
        moving: MovingNumber,
        company: CompanyView,
        authorizedPerson: String,
        onBack: @escaping @MainActor () -> Void,
        onDone: @escaping @MainActor () -> Void,
        onSignOut: @escaping @MainActor () -> Void
    ) {
        self.repo = repo
        self.moving = moving
        self.company = company
        self.onBack = onBack
        self.onDone = onDone
        self.onSignOut = onSignOut
        _form = State(initialValue: PortForm(entityName: company.name, authPersonName: authorizedPerson))
    }

    private var isWireless: Bool { moving.check.is_wireless }

    var body: some View {
        SetupPage(
            title: AppStrings.translate(appLocale, "setup.moveTitle", ["number": formatPhone(moving.e164)]),
            onSignOut: onSignOut,
            onBack: onBack
        ) {
            PortFormFields(
                form: $form,
                asksForPin: isWireless,
                country: moving.check.country ?? company.country,
                enabled: !saving
            )
            if !moving.check.messaging_capable { SetupNote(text("settingsMore.mayNotText")) }
            LabeledToggleRow(
                label: text("settingsMore.wantBridge"),
                supporting: text("settingsMore.wantBridgeSupporting"),
                isOn: wantsTemporaryNumber,
                enabled: !saving
            ) { wantsTemporaryNumber = $0 }
                .padding(.top, 8)
            InlineError(error)
            PrimaryButton(
                title: text(saving ? "setup.saving" : "setup.continue"),
                enabled: !saving && form.isComplete(asksForPin: isWireless),
                action: save
            )
            SetupNote(text("setup.moveNote"))
        }
    }

    private func save() {
        saving = true
        error = nil
        let body = form.createBody(e164: moving.e164, wireless: isWireless, wantsBridgeNumber: wantsTemporaryNumber)
        Task {
            do {
                _ = try await repo.createPort(company.id, idempotencyKey: idempotencyKey, body: body)
                onDone()
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
