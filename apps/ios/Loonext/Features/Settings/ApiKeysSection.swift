import SwiftUI

/// Everything a key can be allowed to do, in the server's order.
private let apiKeyScopes = [
    "conversations:read",
    "messages:read",
    "messages:send",
    "contacts:read",
    "contacts:write",
    "tasks:read",
    "tasks:write",
    "webhooks:manage",
]

/// Reading only: what a key can do should be chosen, and most apps only read.
private let defaultScopes = Set(apiKeyScopes.filter { $0.hasSuffix(":read") })

/// Mirrors `apiKeyScopeLabelKey` in packages/shared.
private func scopeLabelKey(_ scope: String) -> String {
    let parts = scope.split(separator: ":")
    return "apiKeys.scope.\(parts[0])\(parts.dropFirst().map(\.capitalized).joined())"
}

/// #243 — API keys. Parity with the web's /settings/api-keys and Android's `ApiKeysSection.kt`.
/// "Last used" is the fact each card leads with, because the question here is whether a key can
/// be switched off safely.
@MainActor
struct ApiKeysSectionView: View {
    let scope: SettingsScope

    @State private var list: ApiKeyList?
    @State private var failed: String?
    @State private var isCreating = false
    @State private var newToken: String?

    @Environment(\.appLocale) private var appLocale

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ReadOnlyLine(words("apiKeys.intro"))
                .padding(.horizontal, 16)
                .padding(.bottom, 6)

            if let newToken {
                ShownOnceCard(
                    title: words("apiKeys.tokenTitle"),
                    explanation: words("apiKeys.tokenBody"),
                    secret: newToken,
                    copyLabel: words("apiKeys.tokenCopy"),
                    copiedLabel: words("apiKeys.tokenCopied"),
                    doneLabel: words("apiKeys.tokenDone")
                ) { self.newToken = nil }
            }

            if let list {
                keys(list)
            } else if let failed {
                LoadError(message: failed, variant: .card) { Task { await load() } }
            } else {
                ListSkeleton(rows: 2, lines: 2, inset: 16)
            }

            DeveloperGuideButton()
        }
        .task { await load() }
    }

    @ViewBuilder
    private func keys(_ list: ApiKeyList) -> some View {
        let live = list.keys.filter { $0.revoked_at == nil }
        let switchedOff = list.keys.filter { $0.revoked_at != nil }

        ForEach(live) { key in
            ApiKeyCard(scope: scope, apiKey: key) { Task { await load() } }
        }

        if isCreating {
            CreateApiKeyCard(
                scope: scope,
                onCancel: { isCreating = false },
                onCreated: { token in
                    isCreating = false
                    newToken = token
                    Task { await load() }
                }
            )
        } else if live.isEmpty {
            SettingsCard(title: words("apiKeys.empty")) {
                Button(words("apiKeys.createAction")) { isCreating = true }
                    .buttonStyle(.secondary)
            }
        } else {
            AddAnotherButton(
                label: words("apiKeys.createAction"),
                limit: list.cap > 0 && live.count >= list.cap
                    ? AppStrings.translate(appLocale, "apiKeys.capReached", ["count": "\(list.cap)"])
                    : nil
            ) { isCreating = true }
        }

        if !switchedOff.isEmpty { SwitchedOffKeysCard(keys: switchedOff) }
    }

    private func load() async {
        do {
            list = try await scope.repo.apiKeys(scope.companyId)
            failed = nil
        } catch is CancellationError {
            return
        } catch {
            if list == nil { failed = error.userMessage } else { scope.showMessage(error.userMessage) }
        }
    }
}

@MainActor
struct CreateApiKeyCard: View {
    let scope: SettingsScope
    let onCancel: () -> Void
    let onCreated: (_ token: String) -> Void

    @State private var name = ""
    @State private var picked = defaultScopes
    @State private var isSaving = false

    @Environment(\.appLocale) private var appLocale

    private var trimmedName: String { name.trimmingCharacters(in: .whitespaces) }

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsCard(title: words("apiKeys.createTitle"), anchor: "api-key-create") {
            VStack(alignment: .leading, spacing: 14) {
                TextField(words("apiKeys.namePlaceholder"), text: $name)
                    .fieldBox(words("apiKeys.nameLabel"))

                VStack(alignment: .leading, spacing: 0) {
                    FieldLabel(words("apiKeys.scopesLabel"))
                    ReadOnlyLine(words("apiKeys.scopesHint"))
                        .padding(.vertical, 4)
                    ForEach(apiKeyScopes, id: \.self) { key in
                        LabeledToggleRow(label: words(scopeLabelKey(key)), isOn: picked.contains(key)) { isOn in
                            if isOn { picked.insert(key) } else { picked.remove(key) }
                        }
                    }
                }

                HStack(spacing: 8) {
                    Button(words(isSaving ? "apiKeys.savingAction" : "apiKeys.saveAction")) {
                        Task { await save() }
                    }
                    .buttonStyle(.filled)
                    .disabled(isSaving || trimmedName.isEmpty || picked.isEmpty)
                    Button(words("apiKeys.cancelAction"), action: onCancel)
                        .buttonStyle(.secondary)
                }
            }
        }
    }

    private func save() async {
        isSaving = true
        defer { isSaving = false }
        do {
            let created = try await scope.repo.createApiKey(
                scope.companyId,
                body: CreateApiKeyBody(name: trimmedName, scopes: apiKeyScopes.filter { picked.contains($0) })
            )
            onCreated(created.token_once)
        } catch {
            scope.showMessage(error.userMessage)
        }
    }
}

private struct TokenPrefix: View {
    let prefix: String

    init(_ prefix: String) {
        self.prefix = prefix
    }

    var body: some View {
        Text("\(prefix)…")
            .font(.caption.monospaced())
            .foregroundStyle(BrandColor.muted600)
    }
}

@MainActor
private struct ApiKeyCard: View {
    let scope: SettingsScope
    let apiKey: ApiKey
    let onSwitchedOff: () -> Void

    @State private var isConfirming = false
    @Environment(\.appLocale) private var appLocale

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsCard(title: apiKey.name) {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    TokenPrefix(apiKey.token_prefix)
                    ReadOnlyLine(usage.visible).spokenAs(usage)
                }
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(apiKey.scopes, id: \.self) { key in
                        Text(words(scopeLabelKey(key)))
                            .font(.golos(14))
                            .foregroundStyle(BrandColor.ink)
                    }
                }
                Button(words("apiKeys.revokeAction"), role: .destructive) { isConfirming = true }
                    .buttonStyle(.secondary(BrandColor.destructive))
                    .controlSize(.small)
            }
        }
        .confirmDialog(
            words("apiKeys.revokeTitle"),
            isPresented: $isConfirming,
            message: consequence.visible,
            messageSpoken: consequence.spoken,
            confirmLabel: words("apiKeys.revokeConfirm"),
            cancelLabel: words("apiKeys.keepIt")
        ) {
            Task { await switchOff() }
        }
    }

    private var usage: TimedText {
        timedText(locale: appLocale) { time in
            guard let at = apiKey.last_used_at else { return words("apiKeys.neverUsed") }
            return AppStrings.translate(appLocale, "apiKeys.lastUsed", ["when": time(at)])
        }
    }

    private var consequence: TimedText {
        timedText(locale: appLocale) { time in
            let explanation = words("apiKeys.revokeBody")
            guard let at = apiKey.last_used_at else { return explanation }
            return explanation + " "
                + AppStrings.translate(appLocale, "apiKeys.revokeUsedWarning", ["when": time(at)])
        }
    }

    private func switchOff() async {
        do {
            try await scope.repo.revokeApiKey(scope.companyId, id: apiKey.id)
            onSwitchedOff()
        } catch {
            scope.showMessage(error.userMessage)
        }
    }
}

/// Kept, because "what did we switch off, and when" gets asked after a leak.
private struct SwitchedOffKeysCard: View {
    let keys: [ApiKey]

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingsCard(title: AppStrings.translate(appLocale, "apiKeys.revoked")) {
            ForEach(keys) { key in
                if key.id != keys.first?.id { RowDivider() }
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(key.name)
                            .font(.golos(14))
                            .foregroundStyle(BrandColor.ink)
                        TokenPrefix(key.token_prefix)
                    }
                    Spacer(minLength: 0)
                    if let at = key.revoked_at {
                        ReadOnlyLine(relativeTime(at)).exactTime(at)
                    }
                }
                .padding(.vertical, 10)
            }
        }
    }
}
