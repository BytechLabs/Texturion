import SwiftUI
import UIKit

/// Asks for the code the server wants before something that matters. One for the whole app.
///
/// In a window of its own: a sheet or a question may already be open where the delete was
/// pressed, and SwiftUI presents nothing over a view that is presenting.
@MainActor
final class ProofPromptWindow {
    static let shared = ProofPromptWindow()

    private var window: UIWindow?
    private weak var windowBefore: UIWindow?

    private init() {}

    func show(_ demand: ProofDemand, graph: AppGraph, scheme: ColorScheme) {
        guard window == nil else { return }
        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState != .unattached })
        else {
            ProofDesk.shared.answer(false)
            return
        }
        let host = UIHostingController(rootView: ProofPrompt(graph: graph, demand: demand))
        host.view.backgroundColor = .clear
        let created = UIWindow(windowScene: scene)
        // Over the app and everything it presents, under the cover of a locked app.
        created.windowLevel = .normal + 1
        created.rootViewController = host
        // The app's own light or dark, which a new window doesn't know.
        created.overrideUserInterfaceStyle = scheme == .dark ? .dark : .light
        windowBefore = scene.windows.first { $0.isKeyWindow }
        window = created
        created.makeKeyAndVisible()
    }

    /// A locked app hides the question. It is still there, half answered, after unlocking.
    func setHidden(_ hidden: Bool) {
        guard let window else { return }
        window.isHidden = hidden
        if hidden { windowBefore?.makeKey() } else { window.makeKey() }
    }

    func close() {
        window?.isHidden = true
        window?.rootViewController = nil
        window = nil
        windowBefore?.makeKey()
    }
}

/// Watches for a question, for as long as the app isn't locked.
struct ProofPromptHost: ViewModifier {
    let graph: AppGraph
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        content
            .onAppear {
                ProofDesk.shared.canAsk = true
                ProofPromptWindow.shared.setHidden(false)
            }
            .onDisappear {
                ProofDesk.shared.canAsk = false
                ProofPromptWindow.shared.setHidden(true)
            }
            .onChange(of: ProofDesk.shared.demand) { _, demand in
                if let demand {
                    ProofPromptWindow.shared.show(demand, graph: graph, scheme: scheme)
                }
            }
    }
}

private struct ProofPrompt: View {
    let graph: AppGraph
    let demand: ProofDemand

    @State private var isShown = false
    @State private var isGiven = false
    @State private var isBusy = false
    @State private var isRejected = false
    @State private var isResent = false
    /// Set while they use a recovery code: the key of what the link back says.
    @State private var backWords: String?

    private var repo: SettingsRepository {
        SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
    }

    /// The root of its own window, so it inherits nothing.
    private var appLocale: String { UiLocaleStore.shared.resolved }

    var body: some View {
        Color.clear
            .sheet(isPresented: $isShown, onDismiss: {
                ProofPromptWindow.shared.close()
                ProofDesk.shared.answer(isGiven)
            }) {
                question
                .environment(\.appLocale, appLocale)
                .environment(\.locale, UiLocale.platformLocale(appLocale))
                .appFont()
                .tint(BrandColor.olive)
            }
            .task {
                isShown = true
                if demand.kind == .email { _ = await sendCode() }
            }
            .task(id: isResent) {
                guard isResent else { return }
                try? await Task.sleep(for: .seconds(HandoverConfirmation.resentSeconds))
                if !Task.isCancelled { isResent = false }
            }
    }

    @ViewBuilder private var question: some View {
        if let backWords {
            RecoveryCodeSheet(
                repo: repo,
                back: backWords,
                // Two-factor is off now, so the request that goes out again asks for the emailed code.
                onRecovered: {
                    ProofDesk.shared.recoveries += 1
                    isGiven = true
                    isShown = false
                },
                onBack: { self.backWords = nil },
                onDismiss: { isShown = false }
            )
        } else {
            HandoverProofSheet(
                graph: graph,
                kind: demand.kind,
                pending: isBusy,
                rejected: isRejected,
                resent: isResent,
                deletes: demand.action == "delete_records",
                email: graph.sessionStore.current()?.email,
                onNoFactor: { back in
                    isRejected = false
                    backWords = back
                },
                onConfirm: { code in Task { await confirm(code) } },
                onResend: { Task { await resend() } },
                onDismiss: { isShown = false }
            )
        }
    }

    /// False when it failed. The sheet stays, with "Send a new code" on it.
    private func sendCode() async -> Bool {
        do {
            try await repo.requestHandoverCode(demand.companyId, action: demand.action)
            return true
        } catch {
            return false
        }
    }

    private func resend() async {
        isRejected = false
        isBusy = true
        isResent = await sendCode()
        isBusy = false
    }

    private func confirm(_ code: String?) async {
        isRejected = false
        isBusy = true
        defer { isBusy = false }
        do {
            if let code {
                if HandoverConfirmation.codeGoesToOurApi(demand.kind) {
                    try await repo.confirmAction(demand.companyId, action: demand.action, code: code)
                } else {
                    try await handoverReproveFactor(graph: graph, repo: repo, code: code)
                }
            }
            isGiven = true
            isShown = false
        } catch {
            isRejected = true
            isResent = false
        }
    }
}

/// For somebody asked for an authenticator they no longer have. Turns two-factor off.
struct RecoveryCodeSheet: View {
    let repo: SettingsRepository
    /// The key of what the link back to the question says.
    let back: String
    let onRecovered: @MainActor () -> Void
    let onBack: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var code = ""
    @State private var isBusy = false
    @State private var error: String?
    @FocusState private var isTyping: Bool
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ConfirmSheet(
            title: t("shell.mfaRecoveryTitle"),
            message: t("shell.mfaRecoveryBody"),
            confirmLabel: t("shell.mfaUseThisCode"),
            pending: isBusy,
            confirmEnabled: !code.isBlank,
            onConfirm: { recover() },
            onDismiss: onDismiss
        ) {
            VStack(alignment: .leading, spacing: 10) {
                TextField(t("shell.mfaRecoveryCodeLabel"), text: $code)
                    .textFieldStyle(.roundedBorder)
                    .font(.golos(15))
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .submitLabel(.go)
                    .onSubmit { recover() }
                    .disabled(isBusy)
                    .accessibilityLabel(t("shell.mfaRecoveryCodeLabel"))
                    .focused($isTyping)
                InlineError(error)
                LinkButton(t(back), action: onBack)
                    .disabled(isBusy)
            }
            .padding(.top, 10)
        }
        .onAppear { isTyping = true }
        .onChange(of: code) { error = nil }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func recover() {
        guard !isBusy, !code.isBlank else { return }
        isBusy = true
        error = nil
        Task {
            do {
                _ = try await repo.recoverWithCode(code.trimmingCharacters(in: .whitespaces))
                onRecovered()
            } catch {
                let refusal = (error as? ApiError)?.code
                let isOurs = refusal == ApiErrorCode.network || refusal == ApiErrorCode.rateLimited
                self.error = isOurs ? error.userMessage(appLocale) : t("shell.mfaCodeInvalid")
            }
            isBusy = false
        }
    }
}
