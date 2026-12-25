import SwiftUI

/// Whether the carrier is waiting for the two documents, or for better ones.
func needsDocuments(_ order: TextEnablementOrder) -> Bool {
    order.status == TextEnablementStatus.actionRequired
        || (order.status == TextEnablementStatus.pending && !(order.has_loa && order.has_bill))
}

/// Texting being added to a landline (#163). Calls stay with the current carrier,
/// which reviews the request over a few business days. Drawn only for an open
/// order: a finished one is a number like any other. Same as
/// apps/web/src/components/settings/text-enable-card.tsx.
struct TextEnableCard: View {
    let scope: SettingsScope
    let order: TextEnablementOrder
    let onChanged: @MainActor () -> Void

    @State private var busy = false
    @State private var cancelling = false
    @State private var actionError: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var canManage: Bool { SettingsRoleGate.canManageNumbers(scope.role) }
    private var canCancel: Bool { SettingsRoleGate.canCancelTextEnablement(scope.role) }

    private var hasFailed: Bool { order.status == TextEnablementStatus.failed }

    private var isInReview: Bool {
        order.status == TextEnablementStatus.pending || order.status == TextEnablementStatus.actionRequired
            || order.status == TextEnablementStatus.inProgress
    }

    private var canResubmit: Bool {
        let hasAnswered = order.status == TextEnablementStatus.actionRequired && order.has_loa && order.has_bill
        return canManage && (hasFailed || hasAnswered) && order.allowed_actions.allows("resubmit")
    }

    var body: some View {
        SettingsCard(
            title: formatPhone(order.phone_e164),
            description: t("settingsMore.hostedAdding"),
            phoneNumber: order.phone_e164
        ) {
            if hasFailed || needsDocuments(order) {
                StatusPill(label: t("settingsMore.statusActionNeeded"), tone: .warn)
                    .padding(.bottom, 6)
            }
            ReadOnlyLine(stateLine)
                .fixedSize(horizontal: false, vertical: true)

            if hasFailed || needsDocuments(order) {
                Spacer().frame(height: 8)
                // #722: each control also needs the server's list to offer its action.
                if canManage && order.allowed_actions.allows("upload_documents") {
                    TextEnableDocumentsRow(scope: scope, order: order, onChanged: onChanged)
                } else if !canManage {
                    ReadOnlyLine(
                        t(hasFailed ? "settingsMore.hostedAskOwnerToFix" : "settingsMore.hostedOwnerUploads")
                    )
                }
            }
            if canManage && isInReview {
                Spacer().frame(height: 8)
                VerificationRow(scope: scope, order: order, onChanged: onChanged)
            }

            InlineError(actionError)
            WrappingRows(spacing: 8) {
                if canResubmit {
                    Button(
                        busy ? t("settingsMore.resubmitting") : t("settingsMore.resubmit")
                    ) { resubmit() }
                        .buttonStyle(.filled)
                        .disabled(busy)
                }
                if canCancel && order.allowed_actions.allows("cancel") {
                    Button(t("settingsMore.hostedCancelAction")) { cancelling = true }
                        .buttonStyle(.secondary(BrandColor.destructive))
                        .controlSize(canResubmit ? .regular : .small)
                        .disabled(busy)
                }
            }
            .padding(.top, 6)
        }
        .sheet(isPresented: $cancelling) {
            ConfirmSheet(
                title: t("settingsMore.hostedCancelTitle", ["number": formatPhone(order.phone_e164)]),
                message: t("settingsMore.hostedCancelBody"),
                confirmLabel: t("settingsMore.hostedCancelAction"),
                destructive: true,
                pending: busy,
                error: actionError,
                dismissLabel: t("settingsMore.hostedKeepGoing"),
                onConfirm: { cancel() },
                onDismiss: { cancelling = false }
            )
        }
    }

    private var stateLine: String {
        if hasFailed {
            // The carrier's own sentence, shown as it is.
            guard let reason = order.last_error, !reason.isBlank else {
                return t("settingsMore.hostedStateFailedFallback")
            }
            return reason
        }
        if needsDocuments(order) { return t("settingsMore.hostedStateActionRequired") }
        return t(
            order.status == TextEnablementStatus.pending
                ? "settingsMore.hostedStatePending" : "settingsMore.hostedStateInProgress"
        )
    }

    private func resubmit() {
        busy = true
        actionError = nil
        Task {
            do {
                _ = try await scope.repo.resubmitTextEnablement(scope.companyId, orderId: order.id)
                scope.showMessage(t("settingsMore.hostedResubmitted"))
                onChanged()
            } catch {
                actionError = error.userMessage
            }
            busy = false
        }
    }

    private func cancel() {
        busy = true
        actionError = nil
        Task {
            do {
                _ = try await scope.repo.cancelTextEnablement(scope.companyId, orderId: order.id)
                cancelling = false
                scope.showMessage(t("settingsMore.hostedCancelled"))
                onChanged()
            } catch {
                actionError = error.userMessage
            }
            busy = false
        }
    }
}

private struct TextEnableDocumentsRow: View {
    let scope: SettingsScope
    let order: TextEnablementOrder
    let onChanged: @MainActor () -> Void

    @State private var uploading = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        ReadOnlyLine(t("settingsMore.hostedDocsNote"))
        WrappingRows(spacing: 8) {
            DocumentPickButton(
                label: t(
                    order.has_loa ? "settingsMore.replaceLoa" : "settingsMore.uploadLoa"
                ),
                fieldName: "loa",
                accepts: .landline,
                disabled: uploading,
                onPicked: { upload($0) },
                onError: { error = $0 }
            )
            DocumentPickButton(
                label: t(
                    order.has_bill ? "settingsMore.replaceBill" : "settingsMore.uploadBill"
                ),
                fieldName: "bill",
                accepts: .landline,
                disabled: uploading,
                onPicked: { upload($0) },
                onError: { error = $0 }
            )
        }
        .padding(.top, 6)
        if uploading {
            Text(t("settingsMore.uploading"))
                .font(.golos(13))
                .foregroundStyle(.secondary)
                .padding(.top, 4)
        }
        InlineError(error)
    }

    private func upload(_ document: DocumentUpload) {
        uploading = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.uploadTextEnablementDocuments(
                    scope.companyId,
                    orderId: order.id,
                    parts: [document]
                )
                scope.showMessage(
                    t(
                        document.fieldName == "loa"
                            ? "settingsMore.loaUploaded"
                            : "settingsMore.plainBillUploaded"
                    )
                )
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            uploading = false
        }
    }
}

private struct VerificationRow: View {
    let scope: SettingsScope
    let order: TextEnablementOrder
    let onChanged: @MainActor () -> Void

    @State private var code = ""
    @State private var requesting = false
    @State private var verifying = false
    @State private var error: String?
    @State private var codeSent = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        ReadOnlyLine(t("settingsMore.hostedVerifyBody", ["number": formatPhone(order.phone_e164)]))
            .fixedSize(horizontal: false, vertical: true)
        WrappingRows(spacing: 8) {
            Button(t("settingsMore.textMeTheCode")) { requestCode("sms") }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(requesting || verifying)
            Button(t("settingsMore.callMeInstead")) { requestCode("call") }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(requesting || verifying)
        }
        .padding(.top, 6)
        if codeSent {
            HStack(spacing: 8) {
                TextField(t("settingsMore.verificationCode"), text: Binding(
                    get: { code },
                    set: { next in
                        if next.count <= 16 { code = next }
                    }
                ))
                .textFieldStyle(.roundedBorder)
                .keyboardType(.numberPad)
                .disabled(verifying)
                Button(
                    verifying ? t("settingsMore.checking") : t("settingsMore.verify")
                ) { verify() }
                    .buttonStyle(.filled)
                    .disabled(verifying || code.isBlank)
            }
            .padding(.top, 6)
        }
        InlineError(error)
    }

    private func requestCode(_ method: String) {
        requesting = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.requestVerificationCode(
                    scope.companyId,
                    orderId: order.id,
                    method: method
                )
                codeSent = true
                scope.showMessage(
                    t(
                        method == "sms"
                            ? "settingsMore.codeSentBySms"
                            : "settingsMore.codeComingByCall"
                    )
                )
            } catch {
                self.error = error.userMessage
            }
            requesting = false
        }
    }

    private func verify() {
        verifying = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.submitVerificationCode(
                    scope.companyId,
                    orderId: order.id,
                    code: code.trimmingCharacters(in: .whitespaces)
                )
                scope.showMessage(t("settingsMore.numberVerified"))
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            verifying = false
        }
    }
}

struct StartTextEnableSheet: View {
    let scope: SettingsScope
    let onCreated: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void

    @State private var phoneInput = ""
    @State private var pending = false
    @State private var error: String?
    @State private var idempotencyKey = UUID().uuidString

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        ConfirmSheet(
            title: t("settingsMore.addNumberLandline"),
            message: t("settingsMore.textEnableDialogBody"),
            confirmLabel: t("settingsMore.textEnableStartAction"),
            pending: pending,
            error: error,
            onConfirm: { create() },
            onDismiss: { onDismiss() }
        ) {
            TextField(t("settingsMore.phoneSample"), text: $phoneInput)
                .textFieldStyle(.roundedBorder)
                .keyboardType(.phonePad)
                .disabled(pending)
                .padding(.top, 10)
            Text(t("settingsMore.landlineNumberLabel"))
                .font(.golos(12))
                .foregroundStyle(.secondary)
                .padding(.top, 2)
        }
    }

    private func create() {
        guard let e164 = normalizeNanpInput(phoneInput) else {
            error = t("settingsMore.enterFullNanp")
            return
        }
        pending = true
        error = nil
        let key = idempotencyKey
        Task {
            do {
                _ = try await scope.repo.createTextEnablement(
                    scope.companyId,
                    idempotencyKey: key,
                    phoneE164: e164
                )
                scope.showMessage(t("settingsMore.textEnableStarted"))
                onCreated()
            } catch {
                self.error = error.userMessage
            }
            pending = false
        }
    }
}
