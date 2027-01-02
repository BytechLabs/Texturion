import SwiftUI

private let maxQuestions = 3
private let ownQuestion = "other"

/// What a question can be about, and what it is called here.
private let questionKinds: [(kind: String, titleKey: String)] = [
    ("address", "settings.frontDeskAddress"),
    ("photo", "settings.frontDeskPhoto"),
    ("name", "settings.frontDeskName"),
    (ownQuestion, "settings.frontDeskOther"),
]

private func questionTitleKey(_ kind: String) -> String {
    questionKinds.first { $0.kind == kind }?.titleKey ?? "settings.frontDeskOther"
}

/// What would be asked. A question with no words yet is left out.
func writtenQuestions(_ questions: [AskedQuestion]) -> [AskedQuestion] {
    questions
        .map { AskedQuestion(kind: $0.kind, text: $0.text.trimmingCharacters(in: .whitespacesAndNewlines)) }
        .filter { !$0.text.isEmpty }
}

/// What can still be added: each kind once, and the owner's own as often as there is room.
func addableQuestions(_ questions: [AskedQuestion]) -> [String] {
    guard questions.count < maxQuestions else { return [] }
    return questionKinds.map(\.kind).filter { kind in
        kind == ownQuestion || !questions.contains { $0.kind == kind }
    }
}

/// The questions as one text, so that two lists that say the same are the same.
private func questionsText(_ questions: [AskedQuestion]) -> String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    return (try? encoder.encode(questions)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
}

/// Whether somebody new is asked what the crew needs to know, and in which words (D301).
@MainActor
struct FrontDeskCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        CompanySwitchCard(
            anchor: "front-desk",
            scope: scope,
            settingKey: "front_desk_enabled",
            saved: company.front_desk_enabled,
            onByDefault: false,
            label: t("settings.frontDeskLabel"),
            supporting: t("settings.frontDeskBody"),
            summary: (company.front_desk_effective_questions ?? []).map(\.text).joined(separator: " "),
            onCompanyUpdated: onCompanyUpdated
        ) { on in
            if on {
                QuestionsForm(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
            }
        }
    }
}

/// Up to three questions, saved as they are typed.
@MainActor
private struct QuestionsForm: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var draft: [AskedQuestion]
    @State private var autosave: DebouncedTextSave
    /// Nil until something is changed, then whether it went through.
    @State private var isSaved: Bool?
    @State private var error: String?
    @FocusState private var focused: Int?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    init(
        scope: SettingsScope,
        company: CompanyView,
        onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void
    ) {
        self.scope = scope
        self.company = company
        self.onCompanyUpdated = onCompanyUpdated
        let saved = company.front_desk_effective_questions ?? []
        _draft = State(initialValue: saved)
        _autosave = State(initialValue: DebouncedTextSave(questionsText(saved)))
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }

    private func t(_ key: String, _ values: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, values)
    }

    private var closing: String {
        let status = isSaved.map { t($0 ? "common.saved" : "common.saving") }
        let after = t("settings.frontDeskAfter", ["thanks": company.front_desk_thanks ?? ""])
        return [after, status].compactMap { $0 }.joined(separator: " ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(draft.enumerated()), id: \.offset) { index, question in
                row(index, question)
            }
            InlineError(error)
            let addable = addableQuestions(draft)
            if canEdit, !addable.isEmpty {
                Menu(t("settings.frontDeskAdd")) {
                    ForEach(addable, id: \.self) { kind in
                        Button(t(questionTitleKey(kind))) { add(kind) }
                    }
                }
                .menuStyle(.button)
                .buttonStyle(.secondary)
            }
            ReadOnlyLine(closing)
        }
        .padding(.top, 6)
        .keepsCardOpen(when: error != nil)
        .onDisappear {
            let lost = t("contactsTasks.saveFailed")
            autosave.leave { AppRouter.shared.say(lost) }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { autosave.flush() }
        }
        .onChange(of: focused) { left, _ in
            if let left { leave(left) }
        }
    }

    private func row(_ index: Int, _ question: AskedQuestion) -> some View {
        let title = t(questionTitleKey(question.kind))
        return VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.golos(13.5, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            HStack(spacing: 8) {
                TextField(
                    title,
                    text: Binding(
                        get: { question.text },
                        set: { retype(index, $0.replacingOccurrences(of: "\n", with: " ")) }
                    ),
                    prompt: Text(""),
                    axis: .vertical
                )
                .textFieldStyle(.roundedBorder)
                .focused($focused, equals: index)
                .disabled(!canEdit)
                if canEdit, draft.count > 1 {
                    Button {
                        remove(index)
                    } label: {
                        Image(systemName: "xmark")
                            .frame(width: 44, height: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
                    .accessibilityLabel(
                        t("settings.frontDeskRemove", ["question": question.text.isBlank ? title : question.text])
                    )
                }
            }
        }
    }

    private func change(_ next: [AskedQuestion]) {
        draft = next
        isSaved = nil
        error = nil
        let written = writtenQuestions(next)
        if !written.isEmpty { autosave.schedule(questionsText(written), save: persist) }
    }

    private func retype(_ index: Int, _ text: String) {
        guard draft.indices.contains(index), draft[index].text != text else { return }
        var next = draft
        next[index].text = text
        change(next)
    }

    private func remove(_ index: Int) {
        focused = nil
        var next = draft
        next.remove(at: index)
        change(next)
        autosave.flush()
    }

    private func add(_ kind: String) {
        change(draft + [AskedQuestion(kind: kind, text: company.front_desk_default_texts?[kind] ?? "")])
        focused = draft.count - 1
    }

    /// One left empty goes back to our words, when there are any for it.
    private func leave(_ index: Int) {
        if draft.indices.contains(index), draft[index].text.isBlank,
           let words = company.front_desk_default_texts?[draft[index].kind], !words.isEmpty {
            retype(index, words)
        }
        autosave.flush()
    }

    private func persist(_ questions: String, over _: String) async -> Bool {
        isSaved = false
        do {
            let list = try JSONDecoder().decode(JSONValue.self, from: Data(questions.utf8))
            let updated = try await scope.repo.updateCompany(
                scope.companyId, patch: .object(["front_desk_questions": list])
            )
            error = nil
            isSaved = true
            onCompanyUpdated(updated)
            return true
        } catch {
            isSaved = nil
            self.error = error.userMessage
            return false
        }
    }
}
