import SwiftUI

/// Registering the business with US carriers, on a page of its own.
@MainActor
struct RegistrationView: View {
    let graph: AppGraph
    let companyId: String
    let me: Me

    @State private var state: LoadState<(company: CompanyView, registration: RegistrationDetailPair)> = .loading
    @State private var refreshKey = 0

    @Environment(\.appLocale) private var appLocale

    private var scope: SettingsScope {
        SettingsScope(
            graph: graph,
            repo: SettingsRepository(api: graph.api, sessionStore: graph.sessionStore),
            companyId: companyId,
            me: me,
            role: me.memberships.first { $0.company_id == companyId }?.role,
            showMessage: { AppRouter.shared.say($0) }
        )
    }

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(BrandColor.canvas)
            .navigationTitle(AppStrings.translate(appLocale, "settingsMore.regSectionTitle"))
            .navigationBarTitleDisplayMode(.inline)
            .task(id: "\(companyId)|\(refreshKey)") { await load() }
            .task(id: companyId) {
                for await event in await graph.realtime.events() where event.event == "registration.updated" {
                    refreshKey += 1
                }
            }
            .resyncOnForeground { refreshKey += 1 }
    }

    @ViewBuilder
    private var content: some View {
        switch state {
        case .loading:
            CenteredLoading()
        case .failed(let message):
            LoadError(message: message) {
                state = .loading
                refreshKey += 1
            }
        case .ready(let loaded):
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if !loaded.registration.isStopped, !isWaitingForCode(scope, loaded.registration) {
                        Text(AppStrings.translate(appLocale, "settingsMore.textingRegistrationDesc"))
                            .font(.golos(14))
                            .foregroundStyle(BrandColor.muted600)
                    }
                    RegistrationSteps(
                        scope: scope,
                        company: loaded.company,
                        registration: loaded.registration,
                        startsOpen: true,
                        onChanged: { refreshKey += 1 }
                    )
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 12)
            }
            .scrollDismissesKeyboard(.interactively)
        }
    }

    private func load() async {
        let repo = scope.repo
        let workspace = companyId
        do {
            async let company = repo.company(workspace)
            async let registration = repo.registration(workspace)
            state = .ready((company: try await company, registration: try await registration))
        } catch {
            if Task.isCancelled { return }
            if case .ready = state { return }
            state = .failed(error.userMessage)
        }
    }
}
