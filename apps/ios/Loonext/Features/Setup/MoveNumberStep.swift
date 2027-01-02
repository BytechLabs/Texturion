import SwiftUI

enum MovePage {
    case carrier, address, timing
}

private let addressFields: Set<String> = [
    PortFixField.serviceStreet, "service_extended", PortFixField.serviceLocality,
    PortFixField.serviceAdminArea, PortFixField.servicePostalCode,
]

/// What the other carrier checks before letting the number go, then when it should move.
@MainActor
struct MoveNumberStep: View {
    let repo: SettingsRepository
    let moving: MovingNumber
    let company: CompanyView
    let onBack: @MainActor () -> Void
    let onBeforeSave: @MainActor () async throws -> Void
    let onDone: @MainActor () -> Void
    let onSignOut: @MainActor () -> Void

    @State private var page: MovePage
    @State private var form: PortForm
    @State private var day: Date?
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
        startsAt page: MovePage = .carrier,
        onBack: @escaping @MainActor () -> Void,
        onBeforeSave: @escaping @MainActor () async throws -> Void,
        onDone: @escaping @MainActor () -> Void,
        onSignOut: @escaping @MainActor () -> Void
    ) {
        self.repo = repo
        self.moving = moving
        self.company = company
        self.onBack = onBack
        self.onBeforeSave = onBeforeSave
        self.onDone = onDone
        self.onSignOut = onSignOut
        _page = State(initialValue: page)
        _form = State(initialValue: PortForm(entityName: company.name, authPersonName: authorizedPerson))
    }

    private var isWireless: Bool { moving.check.is_wireless }
    private var country: String { moving.check.country ?? company.country }

    var body: some View {
        Group {
            switch page {
            case .carrier: carrier
            case .address: address
            case .timing: timing
            }
        }
        .onChange(of: form) { error = nil }
    }

    private var carrier: some View {
        SetupPage(
            title: text("setup.moveCarrierTitle"),
            onSignOut: onSignOut,
            onBack: onBack,
            note: text("settingsMore.portFormIntro")
        ) {
            fields { !addressFields.contains($0) }
            if !moving.check.messaging_capable { SetupNote(text("settingsMore.mayNotText")) }
            ContinueButton(saving: $saving, error: $error) {
                if !form.hasAccount() { return text("setup.moveCarrierMissing") }
                if needsTransferPin(country, isWireless: isWireless), !form.hasPin() { return text("setup.movePinMissing") }
                page = .address
                return nil
            }
        }
    }

    private var address: some View {
        SetupPage(
            title: text("setup.moveAddressTitle"),
            onSignOut: onSignOut,
            onBack: { open(.carrier) },
            note: text("setup.moveAddressNote")
        ) {
            fields { addressFields.contains($0) }
            ContinueButton(saving: $saving, error: $error) {
                guard form.hasAddress else { return addressMissing }
                page = .timing
                return nil
            }
        }
    }

    private var timing: some View {
        SetupPage(
            title: text("setup.moveTimingTitle"),
            onSignOut: onSignOut,
            onBack: saving ? nil : backToAddress,
            note: text("setup.moveTimingNote")
        ) {
            switchDay
            LabeledToggleRow(
                label: text("settingsMore.wantBridge"),
                isOn: wantsTemporaryNumber,
                enabled: !saving
            ) { wantsTemporaryNumber = $0 }
                .padding(.top, 12)
            SetupNote(text("setup.moveNote"))
            ContinueButton(saving: $saving, error: $error) {
                try await onBeforeSave()
                let body = form.createBody(
                    e164: moving.e164,
                    wireless: isWireless,
                    wantsBridgeNumber: wantsTemporaryNumber,
                    day: day.map { TaskRepeatDraft.dayString($0) }
                )
                _ = try await repo.createPort(company.id, idempotencyKey: idempotencyKey, body: body)
                onDone()
                return nil
            }
        }
    }

    private func backToAddress() {
        open(.address)
    }

    @ViewBuilder
    private var switchDay: some View {
        if let day {
            DatePicker(
                text("setup.moveDate"),
                selection: Binding(get: { day }, set: { self.day = $0 }),
                in: Calendar.current.startOfDay(for: Date())...,
                displayedComponents: .date
            )
            .font(.golos(14))
            .disabled(saving)
            SetupButton(title: text("contactsTasks.removeDate")) { self.day = nil }
                .disabled(saving)
        } else {
            Text(text("setup.moveDate"))
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted600)
            SetupButton(title: text("thread.pickADate")) { day = Date() }
                .disabled(saving)
        }
    }

    private var addressMissing: String {
        let isUs = country == "US"
        let region = text(isUs ? "settingsMore.stateLabel" : "settingsMore.provinceLabel").lowercased()
        let postal = isUs ? text("settingsMore.zipLabel") : text("settingsMore.postalLabel").lowercased()
        return text("setup.moveAddressMissing", ["region": region, "postal": postal])
    }

    private func fields(_ shows: @escaping (_ key: String) -> Bool) -> some View {
        PortFormFields(
            form: $form,
            asksForPin: isWireless,
            country: country,
            enabled: !saving,
            showsIntro: false,
            asksForExtras: true,
            shows: shows
        )
    }

    private func open(_ next: MovePage) {
        error = nil
        page = next
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
