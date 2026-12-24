import SwiftUI

/// The longest name the API accepts.
private let companyNameMax = 200

/// The space between two settings in one card.
private let settingGap: CGFloat = 20

/// The Workspace page: the business, first texts, what carriers hold, the extra contact
/// fields, and a copy of it all.
@MainActor
struct WorkspaceSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    let onOpenNumbers: @MainActor () -> Void
    let onClosed: @MainActor () -> Void

    var body: some View {
        BusinessCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        NewCustomerCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        BusinessIdentificationCard(
            scope: scope, country: company.country, onOpenNumbers: onOpenNumbers
        )
        ContactFieldsCard(scope: scope)
        WorkspaceExportCard(scope: scope)
        if scope.role == MemberRole.owner {
            CloseWorkspaceCard(scope: scope, workspaceName: company.name, onClosed: onClosed)
        }
    }
}

/// What the business is called, which clock it keeps, and the language its automatic
/// texts go out in. Only the name needs a save button, and it appears once the name
/// differs.
private struct BusinessCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var name: String
    /// The field being saved and its new value, shown until the server answers.
    @State private var pending: (key: String, value: String)?

    @Environment(\.appLocale) private var appLocale

    init(
        scope: SettingsScope,
        company: CompanyView,
        onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void
    ) {
        self.scope = scope
        self.company = company
        self.onCompanyUpdated = onCompanyUpdated
        _name = State(initialValue: company.name)
    }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var timezone: String { pendingValue("timezone") ?? company.timezone }
    private var language: String {
        MessageLocale.resolve(contact: nil, company: pendingValue("locale") ?? company.locale)
    }

    var body: some View {
        SettingsCard(title: t("settingsMore.workspaceBusinessTitle"), anchor: "workspace-name") {
            LabelAndHint(label: t("settingsMore.workspaceName"))
            TextField(t("settingsMore.workspaceName"), text: $name)
                .textFieldStyle(.roundedBorder)
                .onChange(of: name) { _, next in
                    if next.count > companyNameMax { name = String(next.prefix(companyNameMax)) }
                }
            if trimmedName != company.name {
                Button(pendingValue("name") == nil ? t("common.save") : t("common.saving")) {
                    save("name", trimmedName, message: t("settingsMore.workspaceNameSaved"))
                }
                .buttonStyle(.filled)
                .disabled(trimmedName.isEmpty || pending != nil)
                .padding(.top, 10)
            }

            Spacer().frame(height: settingGap)
            SettingsRowAnchor(anchor: "time-zone") {
                TimelineView(.periodic(from: .now, by: 15)) { context in
                    LabelAndHint(
                        label: t("settingsMore.timezone"),
                        hint: AppStrings.translate(
                            appLocale, "settingsMore.timezoneDesc", ["time": clock(at: context.date)]
                        )
                    )
                }
                TimezoneSelect(value: timezone, enabled: pending == nil) { save("timezone", $0) }
            }

            Spacer().frame(height: settingGap)
            SettingsRowAnchor(anchor: "language") {
                LabelAndHint(
                    label: t("settingsMore.automatedLanguageTitle"),
                    hint: t("settingsMore.automatedLanguageDesc")
                )
                SegmentedControl(
                    options: MessageLocale.all.map {
                        SegmentedOption($0, title: MessageLocale.label($0))
                    },
                    selected: language,
                    size: .compact,
                    label: t("settingsMore.automatedLanguageTitle"),
                    onSelect: { next in
                        if next != language, pending == nil { save("locale", next) }
                    }
                )
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func pendingValue(_ key: String) -> String? {
        pending?.key == key ? pending?.value : nil
    }

    private func clock(at date: Date) -> String {
        TimestampFormat.clock(
            date, locale: appLocale, timeZone: TimeZone(identifier: timezone) ?? .current
        )
    }

    private func save(_ key: String, _ value: String, message: String? = nil) {
        pending = (key, value)
        Task {
            do {
                let updated = try await scope.repo.updateCompany(
                    scope.companyId,
                    patch: .object([key: .string(value)])
                )
                onCompanyUpdated(updated)
                if let message { scope.showMessage(message) }
            } catch {
                scope.showMessage(error.userMessage)
            }
            pending = nil
        }
    }
}

/// A setting's name, and a line under it when the name needs one.
private struct LabelAndHint: View {
    let label: String
    var hint: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.golos(13.5, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            if let hint { ReadOnlyLine(hint) }
        }
        .padding(.bottom, 8)
    }
}

/// The two things that happen only on a first text: signing it (#393) and asking before
/// it goes out at night (#225).
///
/// The night switch turns off a question, never quiet hours. Automatic texts wait for
/// the customer's morning whatever it says, so its words say so.
private struct NewCustomerCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @Environment(\.appLocale) private var appLocale

    /// The server's wording, so what is shown here is what goes out.
    private var suffix: String {
        (company.first_message_identification_suffix ?? "").trimmingCharacters(in: .whitespaces)
    }

    var body: some View {
        SettingsCard(title: t("settingsMore.newCustomerTitle"), anchor: "signature") {
            CompanySwitchRow(
                scope: scope,
                settingKey: "first_message_identification",
                saved: company.first_message_identification,
                onByDefault: false,
                label: t("settingsMore.signFirstText"),
                supporting: t("settingsMore.signFirstTextSupporting"),
                onCompanyUpdated: onCompanyUpdated
            ) { on in
                if on, !suffix.isEmpty {
                    ReadOnlyLine(
                        AppStrings.translate(
                            appLocale, "settingsMore.signaturePreview", ["suffix": suffix]
                        )
                    )
                }
            }
            Spacer().frame(height: settingGap)
            SettingsRowAnchor(anchor: "night-texting") {
                CompanySwitchRow(
                    scope: scope,
                    settingKey: "quiet_hours_confirm_enabled",
                    saved: company.quiet_hours_confirm_enabled,
                    onByDefault: true,
                    label: t("settingsMore.nightTextTitle"),
                    supporting: t("settingsMore.nightTextDesc"),
                    onCompanyUpdated: onCompanyUpdated
                ) { on in
                    if !on { ReadOnlyLine(t("settingsMore.nightTextOff")) }
                }
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

private struct IdentityRow {
    let label: String
    let value: String
}

/// What carriers have on file, once there is something on file.
private struct BusinessIdentificationCard: View {
    let scope: SettingsScope
    let country: String
    let onOpenNumbers: @MainActor () -> Void

    @State private var brand: RegistrationDetail?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        // A stack is there to load from even while it has nothing to show.
        VStack(spacing: 0) {
            if !rows.isEmpty { card }
        }
        .task(id: scope.companyId) {
            brand = (try? await scope.repo.registration(scope.companyId))?.brand
        }
    }

    private var card: some View {
        SettingsCard(
            title: t("settingsMore.businessIdCard"), anchor: "business-identification",
            description: t("settingsMore.businessIdCardDesc")
        ) {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(rows, id: \.label) { row in
                    HStack(alignment: .top, spacing: 12) {
                        Text(row.label)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .frame(width: 110, alignment: .leading)
                        Text(row.value)
                            .font(.callout)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
            Button(t("settingsMore.manageRegistration")) { onOpenNumbers() }
                .font(.golos(13, weight: .semibold))
                .foregroundStyle(BrandColor.olive)
                .buttonStyle(.plain)
                .frame(minHeight: 44)
        }
    }

    /// Each detail on file with its label; the ones left blank are dropped.
    private var rows: [IdentityRow] {
        guard let brand else { return [] }
        func field(_ key: String) -> String { brand.data?[key]?.stringValue ?? "" }

        let legalName = brand.sole_proprietor
            ? "\(field("firstName")) \(field("lastName"))".trimmingCharacters(in: .whitespaces)
            : field("companyName")
        let address = ["street", "city", "state", "postalCode"]
            .map { field($0) }
            .filter { !$0.isEmpty }
            .joined(separator: ", ")
        return [
            IdentityRow(label: t("settingsMore.legalName"), value: legalName),
            IdentityRow(
                label: t(country == "US" ? "settingsMore.einLabel" : "settingsMore.businessNumberLabel"),
                value: brand.sole_proprietor ? "" : field("ein")
            ),
            IdentityRow(label: t("settingsMore.addressLabel"), value: address),
            IdentityRow(label: t("settingsMore.websiteLabel"), value: field("website")),
            IdentityRow(label: t("settingsMore.contactLabel"), value: field("email")),
        ].filter { !$0.value.isEmpty }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
