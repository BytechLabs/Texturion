import SwiftUI

struct NoteBeingEdited: Identifiable {
    let note: Message
    var id: String { note.id }
}

extension View {
    @MainActor
    func editNoteSheet(_ editing: Binding<NoteBeingEdited?>, controller: ThreadController) -> some View {
        sheet(item: editing) { item in
            EditWordsSheet(titleKey: "recordMenu.editNote", was: item.note.body, mayBeEmpty: !item.note.attachments.isEmpty) {
                try await controller.saveNote(item.note, words: $0)
            }
        }
    }
}

/// Changes the words of a note, or of something that waits for a signal. What was typed stays when a save fails.
struct EditWordsSheet: View {
    let titleKey: String
    let was: String
    let mayBeEmpty: Bool
    let maxLength: Int
    let onSave: @MainActor (String) async throws -> Void

    @State private var draft: String
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        titleKey: String, was: String, mayBeEmpty: Bool = false, maxLength: Int = 4_096,
        onSave: @escaping @MainActor (String) async throws -> Void
    ) {
        self.titleKey = titleKey
        self.was = was
        self.mayBeEmpty = mayBeEmpty
        self.maxLength = maxLength
        self.onSave = onSave
        _draft = State(initialValue: was)
    }

    private var words: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var title: String { AppStrings.translate(appLocale, titleKey) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    TextField(title, text: $draft, axis: .vertical)
                        .font(.golos(16))
                        .lineLimit(3 ... 10)
                        .textFieldStyle(.roundedBorder)
                        .onChange(of: draft) { _, next in
                            if next.count > maxLength { draft = String(next.prefix(maxLength)) }
                        }
                    InlineError(error)
                }
                .padding(18)
            }
            .background(BrandColor.canvas)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(AppStrings.translate(appLocale, "common.cancel")) { dismiss() }
                        .disabled(saving)
                }
                SheetMainAction {
                    Button(AppStrings.translate(appLocale, saving ? "common.saving" : "common.save")) { submit() }
                        .disabled(saving || (words.isEmpty && !mayBeEmpty))
                }
            }
        }
        .interactiveDismissDisabled(saving || words != was)
        .presentationDetents([.medium, .large])
    }

    private func submit() {
        guard words != was else {
            dismiss()
            return
        }
        saving = true
        error = nil
        Task {
            do {
                try await onSave(words)
                dismiss()
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}
