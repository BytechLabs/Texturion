import SwiftUI

/// Whether the carrier is waiting for the two documents, or for better ones.
func needsDocuments(_ order: TextEnablementOrder) -> Bool {
    order.status == TextEnablementStatus.actionRequired
        || (order.status == TextEnablementStatus.pending && !(order.has_loa && order.has_bill))
}

/// The row's one line: what is wrong, what it needs, or what it waits for.
private func landlineRowLine(_ order: TextEnablementOrder, locale: String) -> String {
    if order.status == TextEnablementStatus.failed {
        return explainTextingFailure(order.last_error, locale: locale)?.what
            ?? AppStrings.translate(locale, "settingsMore.hostedStateFailedFallback")
    }
    return AppStrings.translate(
        locale, needsDocuments(order) ? "settingsMore.portRowDocuments" : "settingsMore.portRowWaiting"
    )
}

/// What pressing a landline opened. One at a time, as for a number.
private enum LandlinePanel: String, Identifiable {
    case details, code, cancel
    var id: String { rawValue }
}

/// Texting being added to a landline. Pressing it opens where it stands. Calls stay with
/// the current carrier, whose review reports no progress, so it says one thing at a time.
/// A finished one is a number like any other, with a row of its own. Same as
/// apps/web/src/components/settings/landline-row.tsx.
struct LandlineRow: View {
    let scope: SettingsScope
    let order: TextEnablementOrder
    /// The app's banner is about this one, so its button opens it.
    let isNamedByBanner: Bool
    let onChanged: @MainActor () -> Void

    @State private var panel: LandlinePanel?
    @State private var hasOpenedItself = false

    @Environment(\.appLocale) private var appLocale
    @Environment(\.settingsAnchor) private var settingsAnchor

    private var opensItself: Bool { isNamedByBanner && settingsAnchor == needsYouAnchor }

    var body: some View {
        let line = landlineRowLine(order, locale: appLocale)
        ItemRow(
            title: formatPhone(order.phone_e164),
            copyValue: order.phone_e164,
            detail: TimedText(visible: line, spoken: line),
            detailLines: 6,
            onOpen: { panel = .details },
            sign: {
                if landlineNeedsSomebody(order) {
                    ActionNeededPill()
                } else {
                    StatusPill(label: AppStrings.translate(appLocale, "settingsMore.hostedAdding"), tone: .neutral)
                }
            }
        )
        .sheet(item: $panel) { opened in
            sheet(opened)
        }
        .task(id: opensItself) {
            guard opensItself, !hasOpenedItself else { return }
            hasOpenedItself = true
            panel = .details
        }
    }

    @ViewBuilder
    private func sheet(_ opened: LandlinePanel) -> some View {
        switch opened {
        case .details:
            LandlineSheet(scope: scope, order: order, onOpen: { panel = $0 }, onChanged: onChanged)
        case .code:
            SettingSheet(
                title: AppStrings.translate(appLocale, "settingsMore.hostedVerifyTitle"),
                message: AppStrings.translate(
                    appLocale, "settingsMore.hostedVerifyBody", ["number": formatPhone(order.phone_e164)]
                )
            ) {
                LandlineCode(scope: scope, order: order, onVerified: {
                    panel = nil
                    onChanged()
                })
            }
        case .cancel:
            CancelLandlineSheet(scope: scope, order: order, onDismiss: { panel = nil }, onChanged: onChanged)
        }
    }
}

/// Where a landline stands, what the carrier needs, and what can be done about it.
private struct LandlineSheet: View {
    let scope: SettingsScope
    let order: TextEnablementOrder
    let onOpen: @MainActor (LandlinePanel) -> Void
    let onChanged: @MainActor () -> Void

    @State private var resubmitting = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var hasFailed: Bool { order.status == TextEnablementStatus.failed }

    /// #722: each action also needs the server's list to offer it.
    private var canManage: Bool { SettingsRoleGate.canManageNumbers(scope.role) }
    private var canVerify: Bool { canManage && !hasFailed }
    private var canCancel: Bool {
        SettingsRoleGate.canCancelTextEnablement(scope.role) && order.allowed_actions.allows("cancel")
    }
    private var canResubmit: Bool {
        let hasAnswered = order.status == TextEnablementStatus.actionRequired && order.has_loa && order.has_bill
        return canManage && (hasFailed || hasAnswered) && order.allowed_actions.allows("resubmit")
    }

    var body: some View {
        SettingSheet(title: t("settingsMore.hostedAdding")) {
            CopyablePhoneNumber(number: order.phone_e164)
                .font(.golos(20, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .padding(.bottom, 8)
            if landlineNeedsSomebody(order) {
                WithWarningSign { sentence }
                Spacer().frame(height: 12)
                if canManage && order.allowed_actions.allows("upload_documents") {
                    TextEnableDocumentsRow(scope: scope, order: order, onChanged: onChanged)
                } else if !canManage {
                    ReadOnlyLine(
                        t(hasFailed ? "settingsMore.hostedAskOwnerToFix" : "settingsMore.hostedOwnerUploads")
                    )
                }
            } else {
                sentence
            }
            InlineError(error)
            if canResubmit {
                Button(t(resubmitting ? "settingsMore.resubmitting" : "settingsMore.resubmit")) { resubmit() }
                    .buttonStyle(.filled)
                    .disabled(resubmitting)
                    .padding(.top, 12)
            }
            VStack(spacing: 0) {
                if canVerify {
                    RowDivider()
                    let when = t("settingsMore.hostedVerifyWhen")
                    ItemRow(
                        title: t("settingsMore.hostedVerifyTitle"),
                        detail: TimedText(visible: when, spoken: when),
                        onOpen: { onOpen(.code) }
                    )
                }
                if canCancel {
                    RowDivider()
                    ItemRow(title: t("settingsMore.hostedCancelAction"), onOpen: { onOpen(.cancel) })
                }
            }
            .padding(.top, 16)
        }
    }

    private var sentence: some View {
        Text(stateLine)
            .font(.golos(14))
            .foregroundStyle(BrandColor.ink)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var stateLine: String {
        if hasFailed {
            return explainTextingFailure(order.last_error, locale: appLocale).map { "\($0.what) \($0.fix)" }
                ?? t("settingsMore.hostedStateFailedFallback")
        }
        if needsDocuments(order) { return t("settingsMore.hostedStateActionRequired") }
        return t(
            order.status == TextEnablementStatus.pending
                ? "settingsMore.hostedStatePending" : "settingsMore.hostedStateInProgress"
        )
    }

    private func resubmit() {
        resubmitting = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.resubmitTextEnablement(scope.companyId, orderId: order.id)
                scope.showMessage(t("settingsMore.hostedResubmitted"))
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            resubmitting = false
        }
    }
}

private struct CancelLandlineSheet: View {
    let scope: SettingsScope
    let order: TextEnablementOrder
    let onDismiss: @MainActor () -> Void
    let onChanged: @MainActor () -> Void

    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        ConfirmSheet(
            title: t("settingsMore.hostedCancelTitle", ["number": formatPhone(order.phone_e164)]),
            message: t("settingsMore.hostedCancelBody"),
            confirmLabel: t("settingsMore.hostedCancelAction"),
            destructive: true,
            pending: pending,
            error: error,
            dismissLabel: t("settingsMore.hostedKeepGoing"),
            onConfirm: { cancel() },
            onDismiss: { onDismiss() }
        )
    }

    private func cancel() {
        pending = true
        error = nil
        Task {
            do {
                _ = try await scope.repo.cancelTextEnablement(scope.companyId, orderId: order.id)
                scope.showMessage(t("settingsMore.hostedCancelled"))
                onDismiss()
                onChanged()
            } catch {
                self.error = error.userMessage
            }
            pending = false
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

/// The carrier's optional proof that the number is theirs: a code sent to the number itself.
private struct LandlineCode: View {
    let scope: SettingsScope
    let order: TextEnablementOrder
    let onVerified: @MainActor () -> Void

    @State private var code = ""
    @State private var requesting = false
    @State private var verifying = false
    @State private var error: String?
    @State private var codeSent = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        WrappingRows(spacing: 8) {
            if codeSent {
                callButton.buttonStyle(.secondary)
            } else {
                callButton.buttonStyle(.filled)
            }
            Button(t("settingsMore.hostedTextACode")) { requestCode("sms") }
                .buttonStyle(.secondary)
                .disabled(requesting || verifying)
        }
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

    /// First, since most landlines can't get a text.
    private var callButton: some View {
        Button(t("settingsMore.hostedCallWithCode")) { requestCode("call") }
            .disabled(requesting || verifying)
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
                onVerified()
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
