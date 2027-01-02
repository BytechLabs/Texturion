import SwiftUI

/// CANADIAN_LOA_TEMPLATE_URL in apps/web/src/components/porting/copy.ts.
private let canadianLoaTemplate =
    URL(string: "https://support.telnyx.com/en/articles/6205951-porting-a-canadian-number")!

// MARK: - Port form (create phase 2 + fix-and-resubmit share it)

struct PortForm: Equatable, Sendable {
    var entityName = ""
    var authPersonName = ""
    var accountNumber = ""
    var pinPasscode = ""
    var street = ""
    var locality = ""
    var adminArea = ""
    var postalCode = ""
    var billingPhone = ""
    var suite = ""

    func hasAccount(onFile: Set<String> = []) -> Bool {
        !entityName.isBlank && !authPersonName.isBlank
            && (!accountNumber.isBlank || onFile.contains(PortFixField.accountNumber))
    }

    func hasPin(onFile: Set<String> = []) -> Bool {
        !pinPasscode.isBlank || onFile.contains(PortFixField.pinPasscode)
    }

    var hasAddress: Bool {
        !street.isBlank && !locality.isBlank && !adminArea.isBlank && !postalCode.isBlank
    }

    /// `onFile` is what we already have and never show back, so it may stay blank.
    func isComplete(needsPin: Bool, onFile: Set<String> = []) -> Bool {
        hasAccount(onFile: onFile) && hasAddress && (!needsPin || hasPin(onFile: onFile))
    }

    /// The shared fields of POST and PUT /v1/port-requests bodies. One left out stays as it is.
    func fieldsJson(asksForPin: Bool) -> [String: JSONValue] {
        var fields: [String: JSONValue] = [
            "entity_name": .string(entityName.trimmingCharacters(in: .whitespaces)),
            "auth_person_name": .string(authPersonName.trimmingCharacters(in: .whitespaces)),
            "service_street": .string(street.trimmingCharacters(in: .whitespaces)),
            "service_locality": .string(locality.trimmingCharacters(in: .whitespaces)),
            "service_admin_area": .string(adminArea.trimmingCharacters(in: .whitespaces)),
            "service_postal_code": .string(postalCode.trimmingCharacters(in: .whitespaces)),
        ]
        if !accountNumber.isBlank {
            fields["account_number"] = .string(accountNumber.trimmingCharacters(in: .whitespaces))
        }
        if asksForPin && !pinPasscode.isBlank {
            fields["pin_passcode"] = .string(pinPasscode.trimmingCharacters(in: .whitespaces))
        }
        if !billingPhone.isBlank {
            fields["billing_phone_number"] = .string(billingPhone.trimmingCharacters(in: .whitespaces))
        }
        if !suite.isBlank {
            fields["service_extended"] = .string(suite.trimmingCharacters(in: .whitespaces))
        }
        return fields
    }

    /// The body of POST /v1/port-requests. `day` is when they'd like it to move, as "2026-12-25".
    func createBody(e164: String, wireless: Bool, wantsBridgeNumber: Bool, day: String? = nil) -> JSONValue {
        var body = fieldsJson(asksForPin: wireless)
        body["phone_e164"] = .string(e164)
        body["wants_bridge_number"] = .bool(wantsBridgeNumber)
        if let day { body["foc_datetime_requested"] = .string("\(day)T12:00:00.000Z") }
        return .object(body)
    }
}

/// What a refusal can be about, by the names the shared catalogue uses, which are also the
/// keys `fieldsJson` sends. PortRejectionRoutingTests holds the three together.
enum PortFixField {
    static let entityName = "entity_name"
    static let authPersonName = "auth_person_name"
    static let accountNumber = "account_number"
    static let pinPasscode = "pin_passcode"
    static let serviceStreet = "service_street"
    static let serviceLocality = "service_locality"
    static let serviceAdminArea = "service_admin_area"
    static let servicePostalCode = "service_postal_code"
    static let loa = "loa"
    static let invoice = "invoice"

    static let inputs: Set<String> = [
        entityName, authPersonName, accountNumber, pinPasscode,
        serviceStreet, serviceLocality, serviceAdminArea, servicePostalCode,
    ]
    static let files: Set<String> = [loa, invoice]
}

/// What the form opens on: everything refused or still missing. The rest is right, and waits behind
/// one line. Nil when the refusal names nothing in the form, which then shows it all.
func whatToFix(_ port: PortRequest) -> Set<String>? {
    var keys = Set(readRejection(.port, port.rejection_reason).known.compactMap(\.field))
    if keys.isEmpty { return nil }
    if keys.contains(PortFixField.serviceStreet) {
        // A carrier turns down an address as a whole, and we only know to point at its first line.
        keys.formUnion([
            PortFixField.serviceLocality, PortFixField.serviceAdminArea, PortFixField.servicePostalCode,
        ])
    }
    if !port.has_account_number { keys.insert(PortFixField.accountNumber) }
    if needsTransferPin(port.country, isWireless: port.is_wireless) && !port.has_pin { keys.insert(PortFixField.pinPasscode) }
    if !port.has_loa { keys.insert(PortFixField.loa) }
    if !port.has_invoice { keys.insert(PortFixField.invoice) }
    return keys
}

struct PortFormFields: View {
    @Binding var form: PortForm
    let asksForPin: Bool
    let country: String
    let enabled: Bool
    /// What to do about a field, by its name in ``PortFixField``.
    var fixes: [String: String] = [:]
    var onFile: Set<String> = []
    /// Where the cursor starts.
    var focusField: String?
    /// Off where the page already says to copy these from a bill.
    var showsIntro = true
    /// Setting up asks for the two that most people leave empty.
    var asksForExtras = false
    var shows: (_ key: String) -> Bool = { _ in true }

    @FocusState private var focused: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // General advice, for whoever has nothing more exact to go on.
            if showsIntro, fixes.isEmpty { ReadOnlyLine(t("settingsMore.portFormIntro")) }
            field(t("settingsMore.accountHolder"), text: $form.entityName, key: PortFixField.entityName)
            field(t("settingsMore.authorizedPerson"), text: $form.authPersonName, key: PortFixField.authPersonName)
            field(t("settingsMore.accountNumber"), text: $form.accountNumber, key: PortFixField.accountNumber)
            if asksForExtras {
                field(t("setup.moveBillingPhone"), text: $form.billingPhone, key: "billing_phone_number")
            }
            if asksForPin, shows(PortFixField.pinPasscode) {
                let isNeeded = country == "US" || fixes[PortFixField.pinPasscode] != nil
                field(
                    t(isNeeded ? "settingsMore.transferPin" : "settingsMore.transferPinIfAny"),
                    text: $form.pinPasscode,
                    key: PortFixField.pinPasscode
                )
                if fixes.isEmpty, isNeeded { ReadOnlyLine(t("settingsMore.portWirelessNote")) }
            }
            field(t("settingsMore.streetAddress"), text: $form.street, key: PortFixField.serviceStreet)
            if asksForExtras {
                field(t("setup.moveSuite"), text: $form.suite, key: "service_extended")
            }
            field(t("settingsMore.city"), text: $form.locality, key: PortFixField.serviceLocality)
            field(
                t(country == "US" ? "settingsMore.stateLabel" : "settingsMore.provinceLabel"),
                text: $form.adminArea,
                key: PortFixField.serviceAdminArea
            )
            field(
                t(country == "US" ? "settingsMore.zipLabel" : "settingsMore.postalLabel"),
                text: $form.postalCode,
                key: PortFixField.servicePostalCode
            )
        }
        .task {
            guard let focusField else { return }
            // A field can't take the cursor until it is on the page.
            try? await Task.sleep(nanoseconds: 50_000_000)
            focused = focusField
        }
    }

    @ViewBuilder
    private func field(_ label: String, text: Binding<String>, key: String) -> some View {
        if shows(key) {
            let fix = fixes[key]
            let keeps = onFile.contains(key) ? t("settingsMore.portFixAccountOnFile") : nil
            VStack(alignment: .leading, spacing: 4) {
                TextField(label, text: text, prompt: Text(verbatim: ""))
                    .focused($focused, equals: key)
                    .disabled(!enabled)
                    .accessibilityHint(fix ?? keeps ?? "")
                    .fieldBox(label, isRefused: fix != nil)
                if let fix {
                    RefusedHelp(fix).accessibilityHidden(true)
                } else if let keeps {
                    ReadOnlyLine(keeps)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityHidden(true)
                }
            }
            .padding(.vertical, 6)
        }
    }
}

// MARK: - One number on its way from another carrier

/// PORT_DATED_STATUSES in packages/shared/src/porting.ts: a date is set and the number hasn't moved.
let portDatedStatuses: Set<String> = [PortStatus.focDateConfirmed, PortStatus.activationInProgress]

/// PORT_DATED_ADVICE in packages/shared/src/porting.ts. What can lose the number goes first.
private let portDatedAdvice = ["settingsMore.cutoverKeepOld", "settingsMore.cutoverTextsTrail"]

/// What pressing a transfer opened. One at a time, as for a number.
private enum PortPanel: String, Identifiable {
    case details, fix, cancel, help

    var id: String { rawValue }
}

/// A number on its way here. Pressing it opens where it stands.
struct PortRow: View {
    let scope: SettingsScope
    let port: PortRequest
    /// The app's banner is about this one, so its button opens it.
    let isNamedByBanner: Bool
    let onChanged: @MainActor () -> Void

    @State private var panel: PortPanel?
    @State private var hasOpenedItself = false
    /// Kept here, so closing the form to look for something doesn't ask for a file twice.
    @State private var sent: [String: String] = [:]

    @Environment(\.appLocale) private var appLocale
    @Environment(\.settingsAnchor) private var settingsAnchor

    private var opensItself: Bool { isNamedByBanner && settingsAnchor == needsYouAnchor }

    var body: some View {
        let line = portRowLine(port, locale: appLocale)
        ItemRow(
            title: formatPhone(port.phone_e164),
            copyValue: port.phone_e164,
            detail: TimedText(visible: line, spoken: line),
            detailLines: 6,
            onOpen: { panel = .details },
            sign: {
                if portNeedsSomebody(port) {
                    ActionNeededPill()
                } else {
                    StatusPill(label: AppStrings.translate(appLocale, "settingsMore.portMoving"), tone: .neutral)
                }
            }
        )
        .sheet(item: $panel) { opened in
            sheet(opened)
        }
        .onChange(of: port.submission_count) { sent = [:] }
        .task(id: opensItself) {
            guard opensItself, !hasOpenedItself else { return }
            hasOpenedItself = true
            panel = .details
        }
    }

    @ViewBuilder
    private func sheet(_ opened: PortPanel) -> some View {
        let close: @MainActor () -> Void = { panel = nil }
        switch opened {
        case .details:
            PortSheet(scope: scope, port: port, onOpen: { panel = $0 }, onDismiss: close, onChanged: onChanged)
        case .fix:
            FixPortSheet(scope: scope, port: port, sent: $sent, onDismiss: close, onChanged: onChanged)
        case .cancel:
            CancelPortSheet(scope: scope, port: port, onDismiss: close, onChanged: onChanged)
        case .help:
            SupportMessageSheet(
                repo: scope.repo,
                companyId: scope.companyId,
                title: AppStrings.translate(appLocale, "settingsMore.getHelp"),
                about: "port_rejected",
                showMessage: scope.showMessage
            )
        }
    }
}

/// Where a transfer stands, what is wrong with it, and what can be done about it.
private struct PortSheet: View {
    let scope: SettingsScope
    let port: PortRequest
    let onOpen: @MainActor (PortPanel) -> Void
    let onDismiss: @MainActor () -> Void
    let onChanged: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var isRejected: Bool { port.status == PortStatus.exception }
    private var isDraft: Bool { port.status == PortStatus.draft }

    /// #722: each action also needs the server's list to offer it.
    private var canManage: Bool { SettingsRoleGate.canManageNumbers(scope.role) }
    private var canFix: Bool {
        isRejected && canManage && port.allowed_actions.allows("fix_and_resubmit")
    }
    private var canSubmit: Bool {
        isDraft && canManage && port.allowed_actions.allows("submit")
    }
    private var canCancel: Bool {
        SettingsRoleGate.canCancelPort(scope.role) && port.status != PortStatus.ported
            && port.allowed_actions.allows("cancel")
    }
    /// By the second refusal they can't tell what is wrong from what we have shown them.
    private var offersHelp: Bool { isRejected && needsHumanHelp(port.submission_count) }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    CopyablePhoneNumber(number: port.phone_e164)
                        .font(.golos(20, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                    PortStepper(steps: portSteps(port))
                    status
                    if canSubmit {
                        SubmitPort(scope: scope, port: port, onChanged: onChanged)
                    }
                    if isDraft && !canManage { ReadOnlyLine(t("settingsMore.portOwnerSubmits")) }
                    if isRejected && !canManage { ReadOnlyLine(t("settingsMore.portAskOwnerToFix")) }
                    if canFix {
                        Button(t("settingsMore.fixResubmit")) { onOpen(.fix) }
                            .buttonStyle(.filled)
                    }
                    if offersHelp || canCancel {
                        VStack(spacing: 0) { otherWays }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
            }
            .toolbar {
                SheetDismissAction(placement: .confirmationAction) {
                    Button(t("common.close")) { onDismiss() }
                }
            }
        }
        .presentationDetents([.large])
    }

    @ViewBuilder
    private var status: some View {
        if isRejected { SignedReason(domain: .port, reason: port.rejection_reason) }
        if let line = portStateLine(port, locale: appLocale) {
            if port.assignment_blocked {
                WithWarningSign { sentence(line) }
            } else {
                sentence(line)
            }
        }
        if portDatedStatuses.contains(port.status) {
            ForEach(portDatedAdvice, id: \.self) { sentence(t($0)) }
        }
        if let bridge = port.bridge_number_e164, port.messaging_port_status != "ported" {
            CopyablePhoneNumber(
                number: bridge,
                label: t("settingsMore.bridgeNumber", ["number": formatPhone(bridge)])
            )
            .font(.golos(13))
            .foregroundStyle(.secondary)
        }
    }

    @ViewBuilder
    private var otherWays: some View {
        if offersHelp {
            RowDivider()
            ItemRow(title: t("settingsMore.getHelp"), onOpen: { onOpen(.help) })
        }
        if canCancel {
            RowDivider()
            ItemRow(title: t("settingsMore.cancelTransfer"), onOpen: { onOpen(.cancel) })
        }
    }

    private func sentence(_ words: String) -> some View {
        Text(words)
            .font(.golos(14))
            .foregroundStyle(BrandColor.ink)
            .fixedSize(horizontal: false, vertical: true)
    }
}

private struct CancelPortSheet: View {
    let scope: SettingsScope
    let port: PortRequest
    let onDismiss: @MainActor () -> Void
    let onChanged: @MainActor () -> Void

    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ConfirmSheet(
            title: AppStrings.translate(appLocale, "settingsMore.cancelTransferTitle"),
            message: AppStrings.translate(appLocale, "settingsMore.cancelTransferBody"),
            confirmLabel: AppStrings.translate(appLocale, "settingsMore.cancelTransfer"),
            destructive: true,
            pending: pending,
            error: error,
            dismissLabel: AppStrings.translate(appLocale, "settingsMore.keepItGoing"),
            onConfirm: { cancel() },
            onDismiss: { onDismiss() }
        )
    }

    private func cancel() {
        pending = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.cancelPort(scope.companyId, portId: port.id)
                scope.showMessage(AppStrings.translate(appLocale, "settingsMore.transferCancelled"))
                onDismiss()
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}

private struct PortStepper: View {
    let steps: [PortStep]

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(steps, id: \.labelKey) { step in
                let label = AppStrings.translate(appLocale, step.labelKey)
                HStack(spacing: 10) {
                    Image(systemName: icon(step.state))
                        .font(.scaled(IconSize.standard))
                        .foregroundStyle(iconInk(step.state))
                    Text(label)
                        .font(.golos(14))
                        .foregroundStyle(step.state == .done ? BrandColor.ink : BrandColor.muted600)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(label + AppStrings.translate(appLocale, step.state.spokenKey))
            }
        }
    }

    private func iconInk(_ state: PortStepState) -> Color {
        switch state {
        case .done: BrandColor.ink
        case .active: BrandColor.muted600
        case .todo: BrandColor.muted400
        }
    }

    private func icon(_ state: PortStepState) -> String {
        switch state {
        case .done: "checkmark.circle"
        case .active: "clock"
        case .todo: "circle"
        }
    }
}

/// The two files a transfer needs, and the button that sends them, before it has been sent once.
private struct SubmitPort: View {
    let scope: SettingsScope
    let port: PortRequest
    let onChanged: @MainActor () -> Void

    @State private var isUploading = false
    @State private var sent: [String: String] = [:]
    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        PortDocuments(scope: scope, port: port, isUploading: $isUploading, sent: $sent, onChanged: onChanged)
        InlineError(error)
        Button(
            AppStrings.translate(
                appLocale, pending ? "settingsMore.submitting" : "settingsMore.submitTransfer"
            )
        ) { submit() }
            .buttonStyle(.filled)
            .disabled(pending || isUploading || !port.has_loa || !port.has_invoice)
    }

    private func submit() {
        pending = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.submitPort(scope.companyId, portId: port.id)
                scope.showMessage(AppStrings.translate(appLocale, "settingsMore.transferSubmitted"))
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}

/// The signed authorization and the bill. A file is sent as soon as it is chosen, so one can be
/// replaced without touching the rest. The caller holds `isUploading`, to keep its own button back.
private struct PortDocuments: View {
    let scope: SettingsScope
    let port: PortRequest
    @Binding var isUploading: Bool
    /// The names of the files sent since the page opened, by which one each is.
    @Binding var sent: [String: String]
    var fixes: [String: String] = [:]
    var kinds: Set<String> = PortFixField.files
    let onChanged: @MainActor () -> Void

    @State private var replacing: String?
    @State private var sending: String?
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.openURL) private var openURL

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    /// One the carrier turned down has to be sent again.
    private func isOnFile(_ kind: String) -> Bool {
        (kind == PortFixField.loa ? port.has_loa : port.has_invoice) && (fixes[kind] == nil || sent[kind] != nil)
    }

    private func isChoosing(_ kind: String) -> Bool {
        kinds.contains(kind) && (!isOnFile(kind) || replacing == kind)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            file(PortFixField.loa, label: t("settingsMore.portDocLoaLabel"))
            // What a file has to be is for whoever is about to look for one.
            if isChoosing(PortFixField.loa) {
                if !isChoosing(PortFixField.invoice) { ReadOnlyLine(t("settingsMore.portDocsNote")) }
                if port.country == "CA" {
                    Button(t("settingsMore.portDocCaTemplate")) { openURL(canadianLoaTemplate) }
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                }
            }
            file(PortFixField.invoice, label: t("settingsMore.portDocInvoiceLabel"))
            if isChoosing(PortFixField.invoice) { ReadOnlyLine(t("settingsMore.portDocsNote")) }
            InlineError(error)
        }
    }

    @ViewBuilder
    private func file(_ kind: String, label: String) -> some View {
        if kinds.contains(kind) {
            VStack(alignment: .leading, spacing: 4) {
                SettingRow(label: label, hint: standing(kind)) {
                    if isChoosing(kind) {
                        DocumentPickButton(
                            label: t("settingsMore.portDocChoose"),
                            spokenLabel: t("settingsMore.portDocChooseAria", ["label": label]),
                            fieldName: kind,
                            accepts: .transfer,
                            disabled: isUploading,
                            onPicked: { upload($0) },
                            onError: { error = $0 }
                        )
                    } else {
                        Button(t("settingsMore.portDocReplace")) { replacing = kind }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                            .disabled(isUploading)
                            .accessibilityLabel(t("settingsMore.portDocReplaceAria", ["label": label]))
                    }
                }
                if sent[kind] == nil, let fix = fixes[kind] { RefusedHelp(fix) }
            }
        }
    }

    private func standing(_ kind: String) -> String {
        if sending == kind { return t("settingsMore.uploading") }
        return sent[kind] ?? t(isOnFile(kind) ? "settingsMore.portDocOnFile" : "settingsMore.portDocNoFile")
    }

    private func upload(_ document: DocumentUpload) {
        isUploading = true
        sending = document.fieldName
        error = nil
        Task {
            do {
                _ = try await scope.repo.uploadPortDocuments(
                    scope.companyId,
                    portId: port.id,
                    parts: [document]
                )
                sent[document.fieldName] = document.fileName
                replacing = nil
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            sending = nil
            isUploading = false
        }
    }
}

// MARK: - Start-a-port sheet: portability check first, then the full account form

struct StartPortSheet: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCreated: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var phoneInput = ""
    @State private var check: PortabilityCheck?
    @State private var checkedE164: String?
    @State private var form = PortForm()
    @State private var wantsBridge = false
    @State private var pending = false
    @State private var error: String?
    @State private var idempotencyKey = UUID().uuidString

    @Environment(\.appLocale) private var appLocale

    private var wireless: Bool { check?.is_wireless == true }
    private var needsPin: Bool {
        needsTransferPin(check?.country ?? company.country, isWireless: wireless)
    }
    private var readyForForm: Bool { check?.portable == true }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if !readyForForm {
                        TextField(
                            AppStrings.translate(appLocale, "settingsMore.phoneSample"),
                            text: $phoneInput
                        )
                            .textFieldStyle(.roundedBorder)
                            .keyboardType(.phonePad)
                            .disabled(pending)
                        Text(AppStrings.translate(appLocale, "settingsMore.numberToTransfer"))
                            .font(.golos(12))
                            .foregroundStyle(.secondary)
                            .padding(.top, 2)
                        if let verdict = check, !verdict.portable {
                            // The carrier's own refusal wins when there is one;
                            // ours is only the fallback.
                            Text(portRefusal(verdict.reason, appLocale))
                                .font(.golos(13))
                                .padding(.top, 8)
                        }
                    } else if let verdict = check {
                        CopyablePhoneNumber(
                            number: checkedE164,
                            label: AppStrings.translate(
                                appLocale,
                                "settingsMore.canBeTransferred",
                                ["number": formatPhone(checkedE164)]
                            )
                        )
                        .font(.golos(15))
                        if !verdict.messaging_capable {
                            Text(AppStrings.translate(appLocale, "settingsMore.mayNotText"))
                            .font(.golos(13))
                            .foregroundStyle(.secondary)
                            .padding(.top, 4)
                        }
                        Spacer().frame(height: 10)
                        PortFormFields(
                            form: $form,
                            asksForPin: wireless,
                            country: verdict.country ?? company.country,
                            enabled: !pending
                        )
                        LabeledToggleRow(
                            label: AppStrings.translate(
                                appLocale, "settingsMore.wantBridge"
                            ),
                            supporting: AppStrings.translate(
                                appLocale, "settingsMore.wantBridgeSupporting"
                            ),
                            isOn: wantsBridge,
                            enabled: !pending
                        ) { wantsBridge = $0 }
                    }
                    InlineError(error)
                    Spacer().frame(height: 16)
                    if !readyForForm {
                        Button(
                            AppStrings.translate(
                                appLocale,
                                pending ? "settingsMore.checking" : "settingsMore.checkNumber"
                            )
                        ) { checkNumber() }
                            .buttonStyle(.filled)
                            .disabled(pending || phoneInput.isBlank)
                    } else {
                        Button(
                            AppStrings.translate(
                                appLocale,
                                pending
                                    ? "settingsMore.creating"
                                    : "settingsMore.createTransfer"
                            )
                        ) { create() }
                            .buttonStyle(.filled)
                            .disabled(pending || !form.isComplete(needsPin: needsPin))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
            }
            .navigationTitle(AppStrings.translate(appLocale, "settingsMore.bringNumber"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(AppStrings.translate(appLocale, "common.cancel")) { onDismiss() }
                        .disabled(pending)
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(pending)
    }

    private func checkNumber() {
        guard let e164 = normalizeNanpInput(phoneInput) else {
            error = AppStrings.translate(appLocale, "settingsMore.enterFullNanp")
            return
        }
        pending = true
        error = nil
        Task {
            do {
                check = try await scope.repo.checkPortability(scope.companyId, phoneE164: e164)
                checkedE164 = e164
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }

    private func create() {
        guard let e164 = checkedE164 else { return }
        pending = true
        error = nil
        let body = form.createBody(e164: e164, wireless: wireless, wantsBridgeNumber: wantsBridge)
        Task {
            do {
                _ = try await scope.repo.createPort(scope.companyId, idempotencyKey: idempotencyKey, body: body)
                scope.showMessage(
                    AppStrings.translate(appLocale, "settingsMore.transferCreated")
                )
                onCreated()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}

// MARK: - Fix-and-resubmit sheet (exception → PUT, then POST /resubmit)

/// What was refused, open at the first of it, with the rest of the transfer behind one line.
private struct FixPortSheet: View {
    let scope: SettingsScope
    let port: PortRequest
    @Binding var sent: [String: String]
    let onDismiss: @MainActor () -> Void
    let onChanged: @MainActor () -> Void

    @State private var form: PortForm
    @State private var isUploading = false
    @State private var pending = false
    @State private var error: String?
    @State private var showsRest = false
    /// Read once: a missing file that has been added stays where it was.
    @State private var toFix: Set<String>?

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        port: PortRequest,
        sent: Binding<[String: String]>,
        onDismiss: @escaping @MainActor () -> Void,
        onChanged: @escaping @MainActor () -> Void
    ) {
        self.scope = scope
        self.port = port
        _sent = sent
        self.onDismiss = onDismiss
        self.onChanged = onChanged
        _toFix = State(initialValue: whatToFix(port))
        _form = State(initialValue: PortForm(
            entityName: port.entity_name,
            authPersonName: port.auth_person_name,
            street: port.service_street,
            locality: port.service_locality,
            adminArea: port.service_admin_area,
            postalCode: port.service_postal_code
        ))
    }

    private var fixes: [String: String] {
        let known = readRejection(.port, port.rejection_reason, locale: appLocale).known
        return Dictionary(
            known.compactMap { guidance in guidance.field.map { ($0, guidance.fix) } },
            uniquingKeysWith: { first, _ in first }
        )
    }

    private var hasDocuments: Bool { port.has_loa && port.has_invoice }
    private var hasNewDocuments: Bool {
        PortFixField.files.allSatisfy { fixes[$0] == nil || sent[$0] != nil }
    }
    private var asksForPin: Bool { port.is_wireless || fixes[PortFixField.pinPasscode] != nil }
    private var needsPin: Bool {
        needsTransferPin(port.country, isWireless: port.is_wireless) || fixes[PortFixField.pinPasscode] != nil
    }
    private var firstRefused: String? {
        readRejection(.port, port.rejection_reason).known.lazy.compactMap(\.field).first
    }

    private var onFile: Set<String> {
        var kept: Set<String> = []
        if port.has_account_number { kept.insert(PortFixField.accountNumber) }
        if port.has_pin { kept.insert(PortFixField.pinPasscode) }
        // One the carrier turned down has to be typed again, or the same wrong one goes out.
        return kept.subtracting(fixes.keys)
    }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    part { toFix?.contains($0) ?? true }
                    if let toFix {
                        FoldButton(label: t("settingsMore.portOtherDetails"), isOpen: $showsRest)
                            .controlSize(.small)
                        if showsRest { part { !toFix.contains($0) } }
                    }
                    ReadOnlyLine(
                        hasDocuments
                            ? resubmissionWait(.port, locale: appLocale) : t("settingsMore.portRowDocuments")
                    )
                    .fixedSize(horizontal: false, vertical: true)
                    InlineError(error)
                    Button(t(pending ? "settingsMore.resubmitting" : "settingsMore.resubmit")) { resubmit() }
                        .buttonStyle(.filled)
                        .disabled(
                            pending || isUploading || !hasDocuments || !hasNewDocuments
                                || !form.isComplete(needsPin: needsPin, onFile: onFile)
                        )
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
            }
            .navigationTitle(t("settingsMore.fixResubmit"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(t("common.cancel")) { onDismiss() }
                        .disabled(pending)
                }
            }
        }
        .presentationDetents([.large])
        .interactiveDismissDisabled(pending)
    }

    @ViewBuilder
    private func part(_ shows: @escaping (String) -> Bool) -> some View {
        if PortFixField.inputs.contains(where: shows) {
            PortFormFields(
                form: $form,
                asksForPin: asksForPin,
                country: port.country,
                enabled: !pending,
                fixes: fixes,
                onFile: onFile,
                focusField: firstRefused.flatMap { shows($0) ? $0 : nil },
                shows: shows
            )
        }
        let kinds = PortFixField.files.filter(shows)
        if !kinds.isEmpty {
            PortDocuments(
                scope: scope, port: port, isUploading: $isUploading, sent: $sent, fixes: fixes, kinds: kinds,
                onChanged: onChanged
            )
        }
    }

    private func resubmit() {
        pending = true
        error = nil
        let payload = JSONValue.object(form.fieldsJson(asksForPin: asksForPin))
        Task {
            do {
                _ = try await scope.repo.updatePort(scope.companyId, portId: port.id, body: payload)
                _ = try await scope.repo.resubmitPort(scope.companyId, portId: port.id)
                scope.showMessage(t("settingsMore.transferResubmitted"))
                onDismiss()
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}

/// Why a number can't be moved here. Some carriers end theirs with a full stop, and the
/// sentence has its own.
func portRefusal(_ reason: String?, _ locale: String) -> String {
    let why = (reason ?? "").trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: ".")))
    if why.isEmpty { return AppStrings.translate(locale, "settingsMore.notPortable") }
    return AppStrings.translate(locale, "settingsMore.notPortableReason", ["reason": why])
}
