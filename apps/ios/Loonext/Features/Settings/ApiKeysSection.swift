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
/// "Last used" is on each row, because the question here is whether a key can be switched off
/// safely.
@MainActor
struct ApiKeysSectionView: View {
    let scope: SettingsScope

    @State private var list: ApiKeyList?
    @State private var failed: String?
    @State private var isCreating = false
    @State private var newToken: String?
    @State private var opened: ApiKey?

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
        .sheet(item: $opened) { key in
            ApiKeySheet(scope: scope, apiKey: key) {
                opened = nil
                Task { await load() }
            }
        }
    }

    @ViewBuilder
    private func keys(_ list: ApiKeyList) -> some View {
        let live = list.keys.filter { $0.revoked_at == nil }
        let switchedOff = list.keys.filter { $0.revoked_at != nil }

        if !live.isEmpty {
            PaperCard {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(live) { key in
                        if key.id != live.first?.id { RowDivider() }
                        ItemRow(title: key.name, detail: usage(key), onOpen: { opened = key })
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 4)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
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

    private func usage(_ key: ApiKey) -> TimedText {
        timedText(locale: appLocale) { time in
            guard let at = key.last_used_at else { return words("apiKeys.neverUsed") }
            return AppStrings.translate(appLocale, "apiKeys.lastUsed", ["when": time(at)])
        }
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

/// What a key can do, and Switch off, which takes the place of the rest to ask first.
@MainActor
struct ApiKeySheet: View {
    let scope: SettingsScope
    let apiKey: ApiKey
    let onSwitchedOff: @MainActor () -> Void

    @State private var isAsking = false
    @State private var isWorking = false
    @State private var error: String?
    @Environment(\.appLocale) private var appLocale

    private func words(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        if isAsking {
            ConfirmSheet(
                title: AppStrings.translate(appLocale, "apiKeys.revokeTitle", ["name": apiKey.name]),
                message: consequence.visible,
                messageSpoken: consequence.spoken,
                confirmLabel: words("apiKeys.revokeConfirm"),
                destructive: true,
                pending: isWorking,
                error: error,
                dismissLabel: words("apiKeys.keepIt"),
                onConfirm: { switchOff() },
                onDismiss: {
                    error = nil
                    isAsking = false
                }
            )
        } else {
            SettingSheet(title: apiKey.name, message: "\(apiKey.token_prefix)…") {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(apiKey.scopes, id: \.self) { key in
                        HStack(spacing: 8) {
                            Image(systemName: "checkmark")
                                .font(.scaled(IconSize.small))
                                .foregroundStyle(BrandColor.muted600)
                                .accessibilityHidden(true)
                            Text(words(scopeLabelKey(key)))
                                .font(.golos(14))
                                .foregroundStyle(BrandColor.ink)
                        }
                    }
                }
                .padding(.bottom, 12)
                RowDivider()
                ItemRow(title: words("apiKeys.revokeAction"), onOpen: { isAsking = true })
            }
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

    private func switchOff() {
        isWorking = true
        error = nil
        Task {
            defer { isWorking = false }
            do {
                try await scope.repo.revokeApiKey(scope.companyId, id: apiKey.id)
                onSwitchedOff()
            } catch {
                self.error = error.userMessage
            }
        }
    }
}

/// Kept, because "what did we switch off, and when" gets asked after a leak.
private struct SwitchedOffKeysCard: View {
    let keys: [ApiKey]

    @State private var isOpen = false
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        PaperCard {
            VStack(alignment: .leading, spacing: 0) {
                ItemRow(
                    title: AppStrings.translate(appLocale, "apiKeys.revoked"),
                    isExpanded: isOpen,
                    onOpen: { isOpen.toggle() }
                )
                if isOpen {
                    ForEach(keys) { key in
                        let prefix = "\(key.token_prefix)…"
                        let at = timedText(locale: appLocale) { time in time(key.revoked_at) }
                        RowDivider()
                        ItemRow(
                            title: key.name,
                            detail: TimedText(visible: prefix, spoken: prefix),
                            value: at.visible,
                            valueSpoken: at.spoken
                        )
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 4)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
    }
}
