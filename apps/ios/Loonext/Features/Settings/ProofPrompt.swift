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
                HandoverProofSheet(
                    kind: demand.kind,
                    pending: isBusy,
                    rejected: isRejected,
                    resent: isResent,
                    deletes: demand.action == "delete_records",
                    onConfirm: { code in Task { await confirm(code) } },
                    onResend: { Task { await resend() } },
                    onDismiss: { isShown = false }
                )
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

    private func confirm(_ code: String) async {
        isRejected = false
        isBusy = true
        defer { isBusy = false }
        do {
            if HandoverConfirmation.codeGoesToOurApi(demand.kind) {
                try await repo.confirmAction(demand.companyId, action: demand.action, code: code)
            } else {
                try await handoverReproveFactor(graph: graph, repo: repo, code: code)
            }
            isGiven = true
            isShown = false
        } catch {
            isRejected = true
            isResent = false
        }
    }
}
