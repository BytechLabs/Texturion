import SwiftUI

/// A number at another carrier, checked and ready to bring over.
struct MovingNumber {
    let e164: String
    let check: PortabilityCheck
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
    @State private var company: CompanyView?
    @State private var moving: MovingNumber?

    @Environment(\.appLocale) private var appLocale

    private var companyId: String? { setup.companyId ?? madeCompanyId }

    var body: some View {
        if companyId == nil, !setup.me.closed_workspaces.isEmpty, !wantsOwnBusiness {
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
                onLoaded: { company = $0 },
                onChangeNumber: { changesBusiness = true },
                onRecheck: onRecheck,
                onSignOut: onSignOut
            )
        } else {
            BusinessStep(
                repo: repo,
                company: company,
                onContinue: { name, number in
                    _ = try await save(name: name, number: number)
                    changesBusiness = false
                },
                onMoveNumber: checkMove,
                onBack: goBack,
                onSignOut: onSignOut
            )
        }
    }

    private var goBack: (@MainActor () -> Void)? {
        if companyId != nil { return { changesBusiness = false } }
        if !setup.invites.isEmpty || !setup.me.closed_workspaces.isEmpty {
            return { wantsOwnBusiness = false }
        }
        return nil
    }

    private func save(name: String, number: NumberPick) async throws -> CompanyView {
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

    private func checkMove(name: String, place: NumberPick, e164: String) async throws -> PortabilityCheck {
        changesBusiness = true
        let saved = try await save(name: name, number: place)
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
    @ViewBuilder let content: Content

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    if let onBack {
                        Button(action: onBack) {
                            Image(systemName: "chevron.backward")
                                .font(.scaled(IconSize.standard, weight: .semibold))
                                .foregroundStyle(BrandColor.ink)
                                .frame(width: 44, height: 44, alignment: .leading)
                                .contentShape(Rectangle())
                        }
                        .accessibilityLabel(AppStrings.translate(appLocale, "common.back"))
                    }
                    Spacer()
                    SetupButton(title: AppStrings.translate(appLocale, "shell.signOut"), action: onSignOut)
                }
                Text(title)
                    .font(.display(26))
                    .foregroundStyle(BrandColor.ink)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.top, 12)
                    .padding(.bottom, 16)
                content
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
