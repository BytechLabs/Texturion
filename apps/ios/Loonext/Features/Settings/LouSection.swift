import SwiftUI

/// From here a skill shows how much of its month is used, so nobody meets the limit by surprise.
private let nearLimitShare = 0.8

/// From here the sentence about the business shows how much room is left.
private let descriptionNearMax = 240

/// Everything Lou does and its switches: the whole of the Lou tab, and Settings, Lou.
@MainActor
struct LouSectionView: View {
    let graph: AppGraph
    let companyId: String
    let role: String?

    @State private var state: LoadState<CompanyAiSettings> = .loading
    @State private var month: [AiFeatureUsage] = []
    @State private var lastSave: Task<Void, Error>?
    @State private var retry = 0

    @Environment(\.appLocale) private var appLocale

    private var repo: SettingsRepository {
        SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
    }

    private var canEdit: Bool { SettingsRoleGate.canManageAiSettings(role) }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(t("shell.louDescription"))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
                .padding(.horizontal, 18)
                .padding(.vertical, 6)
            switch state {
            case .loading:
                ListSkeleton(rows: 6, lines: 2)
            case .failed(let message):
                LoadError(message: message) { retry += 1 }
                    .frame(maxWidth: .infinity, minHeight: 220)
            case .ready(let settings):
                content(settings)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: "\(companyId)|\(appLocale)|\(retry)") { await load() }
    }

    @ViewBuilder
    private func content(_ settings: CompanyAiSettings) -> some View {
        let description = settings.business_description ?? ""
        if canEdit || !description.isEmpty {
            BusinessDescription(saved: description, canEdit: canEdit) { words in
                try await save(description: words)
                change { $0.business_description = words }
            }
        }
        PaperCard {
            VStack(alignment: .leading, spacing: 0) {
                SettingsRowAnchor(anchor: "ai-replies") { row("suggest_reply", settings, isFirst: true) }
                SettingsRowAnchor(anchor: "ai-catchup") { row("thread_summary", settings) }
                SettingsRowAnchor(anchor: "ai-task") { row("enrich", settings) }
                SettingsRowAnchor(anchor: "ai-voicemail") { row("voicemail_transcript", settings) }
                SettingsRowAnchor(anchor: "ai-intake") { row("voicemail_intake", settings) }
                SettingsRowAnchor(anchor: "ai-wrapup") { row("call_wrapup", settings) }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        if !canEdit {
            ReadOnlyLine(t("shell.louOwnersOnly"))
                .padding(.horizontal, 20)
                .padding(.top, 4)
        }
    }

    @ViewBuilder
    private func row(_ key: String, _ settings: CompanyAiSettings, isFirst: Bool = false) -> some View {
        if let skill = louSkills[key] {
            if !isFirst { RowDivider() }
            SkillRow(
                skill: skill,
                isOn: skill.isOn(settings),
                usage: month.first { $0.key == key },
                canEdit: canEdit
            ) { on in
                change { skill.turn(&$0, on) }
                do {
                    try await save()
                } catch {
                    change { skill.turn(&$0, !on) }
                    throw error
                }
            }
        }
    }

    private func load() async {
        let repo = self.repo
        let companyId = self.companyId
        let locale = appLocale
        async let usage = try? await repo.usage(companyId, locale: locale)
        do {
            state = .ready(try await repo.aiSettings(companyId))
        } catch {
            if !Task.isCancelled { state = .failed(error.userMessage) }
        }
        month = await usage?.ai ?? []
    }

    private func change(_ edit: (inout CompanyAiSettings) -> Void) {
        guard case .ready(var settings) = state else { return }
        edit(&settings)
        state = .ready(settings)
    }

    /// One at a time, each sending what is on screen, so a quick second tap keeps the first.
    private func save(description: String? = nil) async throws {
        let previous = lastSave
        let next: Task<Void, Error> = Task {
            _ = await previous?.result
            guard case .ready(let settings) = state else { return }
            try await repo.updateAiSettings(companyId, settings, businessDescription: description)
        }
        lastSave = next
        try await next.value
    }
}

private struct SkillRow: View {
    let skill: LouSkill
    let isOn: Bool
    let usage: AiFeatureUsage?
    let canEdit: Bool
    let onTurn: @MainActor (Bool) async throws -> Void

    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var limitLine: String? {
        guard isOn, let usage, usage.cap > 0,
              Double(usage.used) >= Double(usage.cap) * nearLimitShare
        else { return nil }
        if usage.used >= usage.cap { return t("shell.louLimitReached") }
        return t("shell.louNearLimit", [
            "used": groupDigits(usage.used, locale: appLocale), "cap": groupDigits(usage.cap, locale: appLocale),
        ])
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            LabeledToggleRow(
                label: t(skill.name),
                supporting: t(skill.how, ["button": skill.button.map { t($0) } ?? ""]),
                isOn: isOn,
                enabled: canEdit,
                onChange: turn
            )
            if let limitLine {
                Text(limitLine)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.overdueAmber)
            }
            InlineError(error)
        }
        .padding(.vertical, 6)
    }

    private func turn(_ on: Bool) {
        error = nil
        Task {
            do {
                try await onTurn(on)
            } catch {
                self.error = error.userMessage
            }
        }
    }
}

/// The one sentence Lou may repeat about the business, saved as it is typed.
private struct BusinessDescription: View {
    let canEdit: Bool
    let onSave: @MainActor (String) async throws -> Void

    @State private var text: String
    @State private var autosave: DebouncedTextSave
    /// Nil until something is typed, then whether it went through.
    @State private var isSaved: Bool?
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    init(saved: String, canEdit: Bool, onSave: @escaping @MainActor (String) async throws -> Void) {
        self.canEdit = canEdit
        self.onSave = onSave
        _text = State(initialValue: saved)
        _autosave = State(initialValue: DebouncedTextSave(saved))
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var notes: String {
        let status = isSaved.map { t($0 ? "common.saved" : "common.saving") }
        return [t("shell.louBusinessHow"), status].compactMap { $0 }.joined(separator: " ")
    }

    var body: some View {
        SettingsCard(title: t("shell.louBusinessLabel"), anchor: "ai-business") {
            VStack(alignment: .leading, spacing: 6) {
                TextField(
                    t("shell.louBusinessLabel"),
                    text: Binding(
                        get: { text },
                        set: { next in
                            guard next.count <= businessDescriptionMax, next != text else { return }
                            text = next
                            isSaved = nil
                            autosave.schedule(next, save: persist)
                        }
                    ),
                    prompt: Text(t("shell.louBusinessPlaceholder")),
                    axis: .vertical
                )
                .textFieldStyle(.roundedBorder)
                .lineLimit(2 ... 5)
                .disabled(!canEdit)
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(notes)
                    Spacer(minLength: 0)
                    if text.count >= descriptionNearMax {
                        Text(verbatim: "\(text.count) / \(businessDescriptionMax)")
                            .fixedSize()
                    }
                }
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted600)
                InlineError(error)
            }
        }
        .onDisappear { autosave.flush() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { autosave.flush() }
        }
    }

    private func persist(_ words: String) async -> Bool {
        isSaved = false
        do {
            try await onSave(words)
            error = nil
            isSaved = true
            return true
        } catch {
            isSaved = nil
            self.error = error.userMessage
            return false
        }
    }
}
