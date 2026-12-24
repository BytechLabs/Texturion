import SwiftUI

private let consequences = [
    "settings.closeWorkspaceNumberReleased",
    "settings.closeWorkspaceErased",
    "settings.closeWorkspaceRecordsKept",
]

/// In any case, because phone keyboards add capitals of their own.
func isNameTyped(_ typed: String, name: String) -> Bool {
    typed.trimmingCharacters(in: .whitespaces).lowercased()
        == name.trimmingCharacters(in: .whitespaces).lowercased()
}

/// The owner ends the business's account. Its phone numbers can't be got back, so the
/// owner types the business's name first, and then the server wants a code.
@MainActor
struct CloseWorkspaceCard: View {
    let scope: SettingsScope
    let workspaceName: String
    let onClosed: @MainActor () -> Void

    @State private var isAsking = false
    @State private var proof: HandoverProof?
    @State private var codeRejected = false
    @State private var isClosing = false
    @State private var problem: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsCard(
            title: t("settings.closeWorkspaceTitle"), anchor: "close-workspace",
            description: t("settings.closeWorkspaceDescription")
        ) {
            Button(t("settings.closeWorkspaceAction")) { isAsking = true }
                .buttonStyle(.secondary)
        }
        .sheet(isPresented: $isAsking, onDismiss: reset) {
            if let proof {
                HandoverProofSheet(
                    kind: proof.kind,
                    pending: isClosing,
                    rejected: codeRejected,
                    onConfirm: { close(proof, code: $0) },
                    onResend: { resendCode(proof) },
                    onDismiss: { isAsking = false }
                )
            } else {
                CloseWorkspaceSheet(
                    workspaceName: workspaceName,
                    isClosing: isClosing,
                    problem: problem,
                    onKeep: { isAsking = false },
                    onClose: {
                        close(
                            HandoverProof(action: "close_workspace", label: "") { code in
                                try await scope.repo.closeWorkspace(scope.companyId, code: code)
                            },
                            code: nil
                        )
                    }
                )
            }
        }
    }

    private func reset() {
        proof = nil
        codeRejected = false
        problem = nil
    }

    private func close(_ pending: HandoverProof, code: String?) {
        isClosing = true
        problem = nil
        Task {
            let outcome = await attemptHandover(
                scope: scope, proof: pending, code: code, alreadyOpen: proof != nil
            )
            switch outcome {
            case .done:
                isAsking = false
                onClosed()
            case let .needsCode(kind, refused):
                codeRejected = refused
                proof = pending.with(kind: kind)
            case let .failed(message):
                proof = nil
                codeRejected = false
                problem = message
            }
            isClosing = false
        }
    }

    private func resendCode(_ pending: HandoverProof) {
        Task {
            try? await scope.repo.requestHandoverCode(scope.companyId, action: pending.action)
            // Said either way. Whether an address exists is not ours to leak.
            scope.showMessage(t("settingsMore.codeSent"))
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

/// What closing does, and the business's name to type before the button works.
@MainActor
struct CloseWorkspaceSheet: View {
    let workspaceName: String
    let isClosing: Bool
    let problem: String?
    let onKeep: @MainActor () -> Void
    let onClose: @MainActor () -> Void

    @State private var typedName = ""

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ConfirmSheet(
            title: t("settings.closeWorkspaceConfirmTitle", ["name": workspaceName]),
            message: t("settings.closeWorkspaceConfirmDescription"),
            confirmLabel: t("settings.closeWorkspaceConfirmAction"),
            destructive: true,
            pending: isClosing,
            error: problem,
            confirmEnabled: isNameTyped(typedName, name: workspaceName),
            dismissLabel: t("settings.closeWorkspaceKeep"),
            onConfirm: onClose,
            onDismiss: onKeep
        ) {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(consequences, id: \.self) { key in
                    Text(t(key)).font(.body)
                }
                // The export card is right above this one.
                Button(t("settings.closeWorkspaceExportFirst"), action: onKeep)
                    .font(.golos(14, weight: .semibold))
                    .foregroundStyle(BrandColor.olive)
                    .buttonStyle(.plain)
                    .frame(minHeight: 44)
                    .disabled(isClosing)
                TextField(t("settingsMore.typeToConfirm", ["text": workspaceName]), text: $typedName)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .disabled(isClosing)
            }
            .padding(.top, 10)
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
