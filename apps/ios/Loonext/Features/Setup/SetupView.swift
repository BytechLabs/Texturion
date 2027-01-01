import SwiftUI

/// A number at another carrier, checked and ready to bring over.
struct MovingNumber {
    let e164: String
    let check: PortabilityCheck
}

private enum BusinessPage {
    case name, number, ownNumber
}

/// What a signed-in person sees until they're in a workspace that pays: reopen theirs, join a team,
/// or set up a business.
@MainActor
struct SetupView: View {
    let repo: SettingsRepository
    let setup: WorkspaceSetup
    /// Makes a new workspace the active one, which moves `setup` on.
    let onWorkspaceMade: @MainActor (_ companyId: String) async -> Void
    let onJoin: @MainActor (_ invite: Invite, _ name: String) -> Void
    let onReopen: @MainActor (_ companyId: String) -> Void
    let onRecheck: @MainActor () async -> Void
    let onSignOut: @MainActor () -> Void

    @State private var madeCompanyId: String?
    @State private var wantsOwnBusiness = false
    @State private var changesBusiness = false
    @State private var page = BusinessPage.name
    @State private var name = ""
    @State private var pick: NumberPick?
    @State private var ownNumber = ""
    @State private var company: CompanyView?
    @State private var moving: MovingNumber?
    /// The request to move a number that a new choice replaces.
    @State private var oldPort: PortRequest?

    @Environment(\.appLocale) private var appLocale

    private var companyId: String? { setup.companyId ?? madeCompanyId }
    private var hasClosedOrLocked: Bool {
        !setup.me.closed_workspaces.isEmpty || !setup.me.locked_workspaces.isEmpty
    }

    var body: some View {
        if companyId == nil, hasClosedOrLocked, !wantsOwnBusiness {
            ClosedStep(
                setup: setup,
                onReopen: onReopen,
                onJoin: onJoin,
                onStartNew: { wantsOwnBusiness = true },
                onRefresh: onRecheck,
                onSignOut: onSignOut
            )
        } else if companyId == nil, !setup.invites.isEmpty, !wantsOwnBusiness {
            InvitedStep(
                setup: setup,
                onJoin: onJoin,
                onSetUpOwn: { wantsOwnBusiness = true },
                onRefresh: onRecheck,
                onSignOut: onSignOut
            )
        } else if let moving, let company {
            MoveNumberStep(
                repo: repo,
                moving: moving,
                company: company,
                authorizedPerson: setup.me.display_name,
                onBack: { self.moving = nil },
                onBeforeSave: withdrawOldPort,
                onDone: {
                    self.moving = nil
                    changesBusiness = false
                },
                onSignOut: onSignOut
            )
        } else if let companyId, !changesBusiness {
            PlanStep(
                repo: repo,
                companyId: companyId,
                onLoaded: { loaded, port in
                    company = loaded
                    oldPort = port
                    name = loaded.name
                    pick = NumberPick(
                        country: loaded.country,
                        areaCode: loaded.requested_area_code,
                        e164: loaded.chosen_number_e164
                    )
                    if let port { ownNumber = formatPhone(port.phone_e164) }
                },
                onChangeNumber: {
                    page = .number
                    changesBusiness = true
                },
                onRecheck: onRecheck,
                onSignOut: onSignOut
            )
        } else {
            business
        }
    }

    @ViewBuilder
    private var business: some View {
        switch page {
        case .name:
            NameStep(
                name: $name,
                canJoinTeam: companyId == nil,
                onContinue: { page = .number },
                onBack: backToInvite,
                onSignOut: onSignOut
            )
        case .number:
            NumberStep(
                repo: repo,
                pick: $pick,
                onContinue: { number in
                    try await withdrawOldPort()
                    _ = try await save(number)
                    changesBusiness = false
                },
                onUseOwn: { page = .ownNumber },
                onBack: { page = .name },
                onSignOut: onSignOut
            )
        case .ownNumber:
            OwnNumberStep(
                repo: repo,
                number: $ownNumber,
                onMove: checkMove,
                onBack: { page = .number },
                onSignOut: onSignOut
            )
        }
    }

    private var backToInvite: (@MainActor () -> Void)? {
        guard companyId == nil, wantsOwnBusiness else { return nil }
        return { wantsOwnBusiness = false }
    }

    private func withdrawOldPort() async throws {
        guard let port = oldPort, let companyId else { return }
        _ = try await repo.cancelPort(companyId, portId: port.id)
        oldPort = nil
    }

    private func save(_ number: NumberPick) async throws -> CompanyView {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        var before = company
        if before == nil, let companyId { before = try await repo.company(companyId) }
        let saved: CompanyView
        if let before {
            saved = try await repo.updateUnpaidCompany(before, name: name, number: number)
        } else {
            let id = try await repo.createCompany(name: name, number: number, locale: appLocale)
            madeCompanyId = id
            await onWorkspaceMade(id)
            saved = try await repo.company(id)
        }
        company = saved
        return saved
    }

    private func checkMove(place: NumberPick, e164: String) async throws -> PortabilityCheck {
        changesBusiness = true
        let saved = try await save(place)
        let check = try await repo.checkPortability(saved.id, phoneE164: e164)
        if check.portable { moving = MovingNumber(e164: e164, check: check) }
        return check
    }
}

/// One step of setting up a business: its title, its fields, and a way back or out on top.
@MainActor
struct SetupPage<Content: View>: View {
    let title: String
    let onSignOut: @MainActor () -> Void
    var onBack: (@MainActor () -> Void)?
    var note: String?
    @ViewBuilder let content: Content

    @Environment(\.appLocale) private var appLocale

    /// For whoever is stuck: there is no workspace yet to write to us from.
    private var needHelp: AttributedString {
        var email = AttributedString("support@loonext.com")
        email.link = URL(string: "mailto:support@loonext.com")
        email.underlineStyle = .single
        return AttributedString(AppStrings.translate(appLocale, "setup.needHelp") + " ") + email + AttributedString(".")
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    if let onBack {
                        BackArrow(label: AppStrings.translate(appLocale, "common.back"), action: onBack)
                    }
                    Spacer()
                    SetupButton(title: AppStrings.translate(appLocale, "shell.signOut"), action: onSignOut)
                }
                Text(title)
                    .font(.display(26))
                    .foregroundStyle(BrandColor.ink)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.top, 12)
                if let note {
                    Text(note)
                        .font(.golos(14))
                        .foregroundStyle(BrandColor.muted600)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 8)
                }
                Spacer().frame(height: 16)
                content
                Text(needHelp)
                    .font(.golos(12.5))
                    .foregroundStyle(BrandColor.muted600)
                    .tint(BrandColor.muted600)
                    .padding(.top, 24)
            }
            // The cap keeps the column from stretching on iPad.
            .frame(maxWidth: 440, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(BrandColor.canvas.ignoresSafeArea())
        .tint(BrandColor.olive)
    }
}

/// A quieter action on a setup page, in line with its fields.
@MainActor
struct SetupButton: View {
    let title: String
    let action: @MainActor () -> Void

    var body: some View {
        Button(title, action: action)
            .buttonStyle(.secondary)
            .controlSize(.small)
            .frame(minHeight: 44)
    }
}

/// Small print on a setup page.
struct SetupNote: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text)
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.top, 8)
    }
}
