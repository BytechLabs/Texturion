import SwiftUI

/// The carriers' kinds of work, commonest first. Same list as apps/api/src/telnyx/wizard.ts.
private let kindsOfWork: [(kind: String, labelKey: String)] = [
    ("PROFESSIONAL", "settingsMore.verticalProfessional"),
    ("CONSTRUCTION", "settingsMore.verticalConstruction"),
    ("AGRICULTURE", "settingsMore.verticalAgriculture"),
    ("RETAIL", "settingsMore.verticalRetail"),
    ("HOSPITALITY", "settingsMore.verticalHospitality"),
    ("REAL_ESTATE", "settingsMore.verticalRealEstate"),
    ("HEALTHCARE", "settingsMore.verticalHealthcare"),
    ("TRANSPORTATION", "settingsMore.verticalTransportation"),
    ("EDUCATION", "settingsMore.verticalEducation"),
    ("FINANCIAL", "settingsMore.verticalFinancial"),
    ("INSURANCE", "settingsMore.verticalInsurance"),
    ("LEGAL", "settingsMore.verticalLegal"),
    ("TECHNOLOGY", "settingsMore.verticalTechnology"),
    ("MANUFACTURING", "settingsMore.verticalManufacturing"),
    ("ENERGY", "settingsMore.verticalEnergy"),
    ("COMMUNICATION", "settingsMore.verticalCommunication"),
    ("ENTERTAINMENT", "settingsMore.verticalEntertainment"),
    ("HUMAN_RESOURCES", "settingsMore.verticalHumanResources"),
    ("POSTAL", "settingsMore.verticalPostal"),
    ("NGO", "settingsMore.verticalNgo"),
    ("GOVERNMENT", "settingsMore.verticalGovernment"),
    ("POLITICAL", "settingsMore.verticalPolitical"),
    ("GAMBLING", "settingsMore.verticalGambling"),
]

private let contactPhonePattern = #"^\+?[0-9()\-. ]{10,20}$"#
private let emailPattern = #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#
private let einPattern = "^[0-9A-Za-z][0-9A-Za-z-]{7,14}$"
private let websitePattern = #"^https?://[^\s/.]+\.[^\s/]{2,}"#

/// The form's fields, named as the server and the rejection advice name them.
enum RegistrationField: String {
    case displayName, companyName, ein, firstName, lastName, mobilePhone, phone, email
    case street, city, state, postalCode, website, vertical
    case messageFlow, sample1, sample2

    static let texting: [RegistrationField] = [.messageFlow, .sample1, .sample2]
}

/// Which parts of a registration are still open, and what the business is.
struct RegistrationShape {
    let hasBusinessPart: Bool
    let hasTextingPart: Bool
    /// Registers under a tax number, not as one person.
    let hasTaxId: Bool
    let country: String

    var isUs: Bool { country == "US" }
}

struct RegistrationProblem {
    let field: RegistrationField
    let message: String
}

/// A registration nobody started, or one in draft or rejected, can be filled in. #722: and
/// the server's list, when the row carries one, must offer the edit.
func registrationEditable(_ detail: RegistrationDetail?) -> Bool {
    guard let detail else { return true }
    return (detail.status == RegistrationStatus.draft
        || detail.status == RegistrationStatus.rejected) && detail.allowed_actions.allows("edit")
}

/// What has been typed, saved before or filled in from what the workspace already knows.
struct RegistrationValues: Equatable {
    private var typed: [RegistrationField: String] = [:]

    init(company: CompanyView, registration: RegistrationDetailPair, yourName: String) {
        let nameParts = yourName.split(separator: " ").map(String.init)
        // Carriers' reviewers read these, so they stay English in every language.
        func english(_ key: String) -> String {
            AppStrings.translate(MessageLocale.en, key, ["name": company.name])
        }
        typed = [
            .displayName: company.name,
            .firstName: nameParts.first ?? "",
            .lastName: nameParts.dropFirst().joined(separator: " "),
            .vertical: kindsOfWork[0].kind,
            .messageFlow: english("settingsMore.defaultOptIn"),
            .sample1: english("settingsMore.defaultSample1"),
            .sample2: english("settingsMore.defaultSample2"),
        ]
        for part in [registration.brand, registration.campaign] {
            guard case .object(let saved)? = part?.data else { continue }
            for (name, value) in saved {
                guard let field = RegistrationField(rawValue: name), let text = value.stringValue,
                      !text.isBlank
                else { continue }
                typed[field] = text
            }
        }
    }

    subscript(field: RegistrationField) -> String {
        get { typed[field] ?? "" }
        set { typed[field] = newValue }
    }

    mutating func fillIfEmpty(_ field: RegistrationField, _ value: String) {
        if self[field].isBlank { self[field] = value }
    }

    private func trimmed(_ field: RegistrationField) -> String {
        self[field].trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// People leave out the https:// on their own address.
    private var webAddress: String {
        let address = trimmed(.website)
        let isComplete = address.isEmpty || address.hasPrefix("http://") || address.hasPrefix("https://")
        return isComplete ? address : "https://\(address)"
    }

    // MARK: - What is wrong

    /// The first thing that would be refused, in the order the fields are drawn.
    func problem(_ shape: RegistrationShape, locale: String) -> RegistrationProblem? {
        if shape.hasBusinessPart, let found = businessProblem(shape, locale) { return found }
        return shape.hasTextingPart ? textingProblem(locale) : nil
    }

    private func businessProblem(_ shape: RegistrationShape, _ locale: String) -> RegistrationProblem? {
        if let found = shape.hasTaxId ? taxIdProblem(shape, locale) : onePersonProblem(locale) { return found }
        if !matches(.email, emailPattern) || trimmed(.email).count > 320 {
            return say(.email, "settingsMore.enterContactEmail", locale)
        }
        let needed: [(RegistrationField, String, Int)] = [
            (.displayName, "settingsMore.fieldKnownName", 255),
            (.street, "settingsMore.fieldStreet", 255),
            (.city, "settingsMore.fieldCity", 100),
            (.state, shape.isUs ? "settingsMore.fieldState" : "settingsMore.fieldProvince", 20),
            (.postalCode, shape.isUs ? "settingsMore.fieldZip" : "settingsMore.fieldPostal", 10),
        ]
        for (field, nameKey, max) in needed {
            if let found = missing(field, nameKey, max, locale) { return found }
        }
        let address = webAddress
        let isWebsiteRight = address.isEmpty
            || (address.count <= 255 && address.range(of: websitePattern, options: .regularExpression) != nil)
        return isWebsiteRight ? nil : say(.website, "settingsMore.enterWebsite", locale)
    }

    private func taxIdProblem(_ shape: RegistrationShape, _ locale: String) -> RegistrationProblem? {
        if let found = missing(.companyName, "settingsMore.fieldLegalName", 255, locale) { return found }
        if !matches(.ein, einPattern) {
            return say(.ein, shape.isUs ? "settingsMore.enterEin" : "settingsMore.enterCra", locale)
        }
        return matches(.phone, contactPhonePattern) ? nil : say(.phone, "settingsMore.enterContactPhone", locale)
    }

    private func onePersonProblem(_ locale: String) -> RegistrationProblem? {
        if let found = missing(.firstName, "settingsMore.fieldFirstName", 100, locale) { return found }
        if let found = missing(.lastName, "settingsMore.fieldLastName", 100, locale) { return found }
        let isMobileRight = normalizeNanpInput(self[.mobilePhone]) != nil
        return isMobileRight ? nil : say(.mobilePhone, "settingsMore.enterMobileForCode", locale)
    }

    private func textingProblem(_ locale: String) -> RegistrationProblem? {
        let consent = trimmed(.messageFlow).count
        if consent < 40 { return say(.messageFlow, "settingsMore.optInTooShort", locale) }
        if consent > 2048 { return say(.messageFlow, "settingsMore.optInTooLong", locale) }
        for sample in [RegistrationField.sample1, .sample2] {
            let length = trimmed(sample).count
            if length < 20 { return say(sample, "settingsMore.sampleTooShort", locale) }
            if length > 1024 { return say(sample, "settingsMore.sampleTooLong", locale) }
        }
        return nil
    }

    private func missing(
        _ field: RegistrationField, _ nameKey: String, _ max: Int, _ locale: String
    ) -> RegistrationProblem? {
        let name = AppStrings.translate(locale, nameKey)
        if trimmed(field).isEmpty { return say(field, "settingsMore.enterField", locale, ["field": name]) }
        if trimmed(field).count > max {
            return say(field, "settingsMore.fieldTooLong", locale, ["field": name, "max": String(max)])
        }
        return nil
    }

    private func matches(_ field: RegistrationField, _ pattern: String) -> Bool {
        trimmed(field).range(of: pattern, options: .regularExpression) != nil
    }

    private func say(
        _ field: RegistrationField, _ key: String, _ locale: String, _ vars: [String: String] = [:]
    ) -> RegistrationProblem {
        RegistrationProblem(field: field, message: AppStrings.translate(locale, key, vars))
    }

    // MARK: - What is sent

    /// The server takes whole parts only, and refuses a tax number beside a person's name.
    func payload(_ shape: RegistrationShape) -> JSONValue {
        var body: [String: JSONValue] = [:]
        if shape.hasBusinessPart { body["brand"] = .object(businessPart(shape)) }
        if shape.hasTextingPart { body["campaign"] = .object(part(RegistrationField.texting)) }
        return .object(body)
    }

    private func businessPart(_ shape: RegistrationShape) -> [String: JSONValue] {
        var fields: [RegistrationField] = [.displayName, .email, .vertical, .street, .city, .state, .postalCode]
        fields += shape.hasTaxId ? [.phone, .companyName, .ein] : [.firstName, .lastName]
        var business = part(fields)
        business["country"] = .string(shape.country)
        if !shape.hasTaxId {
            let mobile = JSONValue.string(normalizeNanpInput(self[.mobilePhone]) ?? "")
            business[RegistrationField.mobilePhone.rawValue] = mobile
            business[RegistrationField.phone.rawValue] = mobile
        }
        if !webAddress.isEmpty { business[RegistrationField.website.rawValue] = .string(webAddress) }
        return business
    }

    private func part(_ fields: [RegistrationField]) -> [String: JSONValue] {
        Dictionary(uniqueKeysWithValues: fields.map { ($0.rawValue, JSONValue.string(trimmed($0))) })
    }
}

/// What US carriers need to know before a business may text US numbers, sent in one press.
/// Fills in a first registration, a draft and a rejected one.
@MainActor
struct RegistrationForm: View {
    let scope: SettingsScope
    let company: CompanyView
    let registration: RegistrationDetailPair
    let onSubmitted: @MainActor () -> Void
    /// #352: the field a carrier's rejection is about. Opens the form with the cursor in it.
    @Binding var focusField: String?

    @FocusState private var focused: RegistrationField?
    @State private var values: RegistrationValues
    @State private var hasTaxId: Bool
    @State private var isOpen: Bool
    @State private var changesTexts = false
    @State private var problem: RegistrationProblem?
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        company: CompanyView,
        registration: RegistrationDetailPair,
        startsOpen: Bool,
        focusField: Binding<String?>,
        onSubmitted: @escaping @MainActor () -> Void
    ) {
        self.scope = scope
        self.company = company
        self.registration = registration
        self.onSubmitted = onSubmitted
        _focusField = focusField
        _isOpen = State(initialValue: startsOpen)
        _hasTaxId = State(initialValue: registration.brand?.sole_proprietor != true)
        _values = State(
            initialValue: RegistrationValues(
                company: company, registration: registration, yourName: scope.me.display_name
            )
        )
    }

    private var shape: RegistrationShape {
        RegistrationShape(
            hasBusinessPart: registrationEditable(registration.brand),
            hasTextingPart: registrationEditable(registration.campaign),
            hasTaxId: hasTaxId,
            country: company.country
        )
    }

    private var showsTextFields: Bool { changesTexts || !shape.hasBusinessPart }

    private var isRejected: Bool {
        [registration.brand, registration.campaign].contains { $0?.status == RegistrationStatus.rejected }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if isOpen {
                if shape.hasBusinessPart { businessFields }
                if shape.hasTextingPart { textingFields }
                InlineError(error)
                Button(action: submit) {
                    Text(submitLabel)
                        .frame(maxWidth: .infinity, minHeight: 32)
                }
                .buttonStyle(.borderedProminent)
                .tint(BrandColor.olive)
                .disabled(saving)
            } else {
                Button(openLabel) { isOpen = true }
                    .buttonStyle(.bordered)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 8)
        .task { await fillWhatIsKnown() }
        .task(id: focusField) {
            guard let name = focusField else { return }
            isOpen = true
            if let field = RegistrationField(rawValue: name) { await moveCursor(to: field) }
            focusField = nil
        }
    }

    private var openLabel: String {
        if registration.brand == nil { return text("settingsMore.enterDetails") }
        return text(shape.hasBusinessPart ? "settingsMore.editDetails" : "settingsMore.editTexts")
    }

    private var submitLabel: String {
        if saving { return text("settingsMore.submitting") }
        if isRejected { return text("settingsMore.resubmitRegistration") }
        return text(shape.hasBusinessPart ? "settingsMore.submitRegistration" : "common.save")
    }

    // MARK: - The business

    @ViewBuilder
    private var businessFields: some View {
        // A business the carriers already have on file keeps its kind.
        if !isRejected { taxIdQuestion }
        if hasTaxId {
            entry(.companyName, "settingsMore.legalBusinessName")
            entry(
                .ein,
                shape.isUs ? "settingsMore.einLabel" : "settingsMore.businessNumberLabel",
                keyboard: shape.isUs ? .numbersAndPunctuation : .default
            )
            entry(.phone, "settingsMore.contactPhone", keyboard: .phonePad, content: .telephoneNumber)
        } else {
            ReadOnlyLine(text("settingsMore.oneNumberLimit"))
            entry(.firstName, "settingsMore.firstName", content: .givenName)
            entry(.lastName, "settingsMore.lastName", content: .familyName)
            entry(.mobilePhone, "settingsMore.mobileForCode", keyboard: .phonePad, content: .telephoneNumber)
        }
        entry(.email, "settingsMore.contactEmail", keyboard: .emailAddress, content: .emailAddress)
        if isRejected { entry(.displayName, "settingsMore.knownBusinessName") }
        entry(.street, "settingsMore.streetAddress", content: .fullStreetAddress)
        entry(.city, "settingsMore.city", content: .addressCity)
        HStack(alignment: .top, spacing: 8) {
            entry(
                .state,
                shape.isUs ? "settingsMore.stateLabel" : "settingsMore.provinceLabel",
                content: .addressState
            )
            entry(
                .postalCode,
                shape.isUs ? "settingsMore.zipLabel" : "settingsMore.postalLabel",
                keyboard: shape.isUs ? .numbersAndPunctuation : .default,
                content: .postalCode
            )
        }
        entry(.website, "settingsMore.websiteOptional", keyboard: .URL, content: .URL)
        VStack(alignment: .leading, spacing: 4) {
            FieldName(text("settingsMore.industry"))
            SelectField(
                options: kindsOfWork.map { SelectOption($0.kind, title: text($0.labelKey)) },
                selected: values[.vertical],
                label: text("settingsMore.industry"),
                enabled: !saving,
                onSelect: { values[.vertical] = $0 }
            )
        }
    }

    private var taxIdQuestion: some View {
        let question = text(shape.isUs ? "settingsMore.hasEin" : "settingsMore.hasBusinessNumber")
        return VStack(alignment: .leading, spacing: 4) {
            FieldName(question)
                .accessibilityHidden(true)
            SegmentedControl(
                options: [
                    SegmentedOption(true, title: text("settingsMore.hasIdYes")),
                    SegmentedOption(false, title: text("settingsMore.hasIdNo")),
                ],
                selected: hasTaxId,
                label: question,
                onSelect: {
                    hasTaxId = $0
                    problem = nil
                }
            )
            .disabled(saving)
        }
    }

    // MARK: - Its texts

    @ViewBuilder
    private var textingFields: some View {
        HStack {
            Text(text("settingsMore.campaignIntro"))
                .font(.golos(15, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            Spacer(minLength: 8)
            if !showsTextFields {
                Button(text("settingsMore.changeCarrierTexts")) { changesTexts = true }
                    .font(.golos(15, weight: .medium))
                    .frame(minHeight: 44)
                    .disabled(saving)
            }
        }
        .padding(.top, 8)
        textingField(.messageFlow, "settingsMore.howCustomersOptIn")
        textingField(.sample1, "settingsMore.sampleText1")
        textingField(.sample2, "settingsMore.sampleText2")
    }

    @ViewBuilder
    private func textingField(_ field: RegistrationField, _ labelKey: String) -> some View {
        if showsTextFields {
            entry(field, labelKey, isLong: true)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                FieldName(text(labelKey))
                Text(values[field])
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    // MARK: - One field

    private func entry(
        _ field: RegistrationField,
        _ labelKey: String,
        keyboard: UIKeyboardType = .default,
        content: UITextContentType? = nil,
        isLong: Bool = false
    ) -> some View {
        let label = text(labelKey)
        let typed = Binding(
            get: { values[field] },
            set: { next in
                guard next != values[field] else { return }
                values[field] = next
                if problem?.field == field { problem = nil }
            }
        )
        let keepsTypedCase = keyboard == .emailAddress || keyboard == .URL
        let capitals: TextInputAutocapitalization = keepsTypedCase ? .never : isLong ? .sentences : .words
        return VStack(alignment: .leading, spacing: 0) {
            TextField(label, text: typed, prompt: Text(verbatim: ""), axis: isLong ? .vertical : .horizontal)
                .focused($focused, equals: field)
                .keyboardType(keyboard)
                .textContentType(content)
                .textInputAutocapitalization(capitals)
                .autocorrectionDisabled(!isLong)
                .disabled(saving)
                .padding(.vertical, isLong ? 12 : 0)
                .fieldBox(label)
            if problem?.field == field { InlineError(problem?.message) }
        }
    }

    // MARK: - Actions

    private func fillWhatIsKnown() async {
        if let email = scope.graph.sessionStore.current()?.email { values.fillIfEmpty(.email, email) }
        let areaCode = company.requested_area_code
        guard !areaCode.isBlank, values[.state].isBlank,
              let places = try? await scope.repo.areaCodes(search: areaCode, locale: appLocale),
              let place = places.first(where: { $0.code == areaCode }), place.country == company.country
        else { return }
        values.fillIfEmpty(.state, place.region)
    }

    private func moveCursor(to field: RegistrationField) async {
        if RegistrationField.texting.contains(field) { changesTexts = true }
        // A field that just appeared takes the cursor only after the next redraw.
        try? await Task.sleep(for: .milliseconds(50))
        focused = field
    }

    private func submit() {
        problem = values.problem(shape, locale: appLocale)
        if let problem {
            Task { await moveCursor(to: problem.field) }
            return
        }
        saving = true
        error = nil
        let body = values.payload(shape)
        Task {
            do {
                _ = try await scope.repo.saveRegistrationDraft(scope.companyId, body: body)
                _ = try await scope.repo.submitRegistration(scope.companyId)
                scope.showMessage(text("settingsMore.registrationSubmitted"))
                isOpen = false
                onSubmitted()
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

/// A name over something that isn't a text field, drawn as `fieldBox` draws one.
private struct FieldName: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text)
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
    }
}
