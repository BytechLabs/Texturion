import SwiftUI

private func erasureCounts(_ counts: CustomerErasure.Counts, locale: String) -> String {
    AppStrings.translate(locale, "contactsTasks.customerErasureCounts", [
        "conversations": String(counts.conversations), "messages": String(counts.messages),
        "calls": String(counts.calls), "tasks": String(counts.tasks),
    ])
}

/// Says what erasing a customer takes away, and asks for a typed word before it does.
struct ContactErasureSheet: View {
    let mutations: ContactMutations
    let companyId: String
    let contactId: String
    /// It has started, here or somewhere else.
    let onErasing: @MainActor (CustomerErasure) -> Void
    let onDismiss: @MainActor () -> Void

    @State private var preview: CustomerErasure?
    @State private var confirmation = ""
    @State private var failure: String?
    @State private var working = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        NavigationStack {
            Form {
                Text(t("contactsTasks.customerErasureHint"))
                if let preview {
                    Text(erasureCounts(preview.counts, locale: appLocale))
                    if preview.legal_hold {
                        Text(t("contactsTasks.customerErasureHeld"))
                    } else {
                        TextField(t("contactsTasks.customerErasureConfirm"), text: $confirmation)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .disabled(working)
                    }
                }
                if let failure { Text(failure).foregroundStyle(BrandColor.destructive) }
                Button(t("contactsTasks.customerErasureAction"), role: .destructive, action: erase)
                    .buttonStyle(.filled(BrandColor.destructive))
                    .disabled(working || confirmation != "ERASE" || preview?.legal_hold != false)
            }
            .navigationTitle(t("contactsTasks.customerErasureAction"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(t("common.cancel"), action: onDismiss).disabled(working)
                }
            }
        }
        .interactiveDismissDisabled(working)
        .task {
            do {
                let found = try await mutations.erasure(companyId: companyId, contactId: contactId)
                if found.state == "ready" { preview = found } else { onErasing(found) }
            } catch {
                failure = error.userMessage
            }
        }
    }

    private func erase() {
        failure = nil
        working = true
        Task {
            defer { working = false }
            do {
                onErasing(try await mutations.erase(
                    companyId: companyId, contactId: contactId, confirmation: confirmation
                ))
            } catch {
                failure = error.userMessage
            }
        }
    }
}

/// What the page says once a customer is being erased, or is.
struct ContactErasureReceipt: View {
    let receipt: CustomerErasure

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(t(
                receipt.state == "erased"
                    ? "contactsTasks.customerErasureDone" : "contactsTasks.customerErasureInProgress"
            ))
            .font(.golos(16, weight: .semibold))
            if let date = receipt.date { Text(TimestampFormat.exact(date, locale: appLocale)) }
            Text(erasureCounts(receipt.counts, locale: appLocale))
            Text(t("contactsTasks.customerErasureKept"))
            if receipt.state == "erasing", receipt.legal_hold { Text(t("contactsTasks.customerErasureHeld")) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(24)
    }
}
