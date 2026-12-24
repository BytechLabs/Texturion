import SwiftUI

private let nameMax = 40

/// Names a lead source in place, wherever the list of them is.
@MainActor
struct LeadSourceNameForm: View {
    let saveLabel: String
    let onSave: @MainActor (String) async throws -> Void
    let onClose: @MainActor () -> Void

    @State private var name: String
    @State private var isSaving = false
    @State private var problem: String?
    @FocusState private var isFocused: Bool

    @Environment(\.appLocale) private var appLocale

    init(
        initialName: String = "",
        saveLabel: String,
        onSave: @escaping @MainActor (String) async throws -> Void,
        onClose: @escaping @MainActor () -> Void
    ) {
        _name = State(initialValue: initialName)
        self.saveLabel = saveLabel
        self.onSave = onSave
        self.onClose = onClose
    }

    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canSave: Bool { !isSaving && !trimmed.isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            TextField(t("settings.leadSourceNameLabel"), text: $name, prompt: Text(verbatim: ""))
                .focused($isFocused)
                .submitLabel(.done)
                .onSubmit { save() }
                .fieldBox(t("settings.leadSourceNameLabel"))
                .onChange(of: name) { _, next in
                    if next.count > nameMax { name = String(next.prefix(nameMax)) }
                }
            HStack(spacing: 20) {
                Button(saveLabel, action: save)
                    .foregroundStyle(canSave ? BrandColor.olive : BrandColor.muted500)
                    .disabled(!canSave)
                Button(t("common.cancel"), action: onClose)
                    .foregroundStyle(BrandColor.muted600)
            }
            .buttonStyle(.plain)
            .font(.golos(14, weight: .medium))
            .frame(minHeight: 44)
            InlineError(problem)
        }
        .onAppear { isFocused = true }
    }

    private func save() {
        guard canSave else { return }
        isSaving = true
        problem = nil
        Task {
            do {
                try await onSave(trimmed)
                onClose()
            } catch {
                problem = error.userMessage
                isSaving = false
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
