import SwiftUI

struct NoteBeingEdited: Identifiable {
    let note: Message
    var id: String { note.id }
}

extension View {
    @MainActor
    func editNoteSheet(_ editing: Binding<NoteBeingEdited?>, controller: ThreadController) -> some View {
        sheet(item: editing) { item in
            EditNoteSheet(note: item.note) { try await controller.saveNote(item.note, words: $0) }
        }
    }
}

/// Changes the words of a note. What was typed stays when a save fails.
struct EditNoteSheet: View {
    let note: Message
    let onSave: @MainActor (String) async throws -> Void

    @State private var draft: String
    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    private static let maxLength = 4_096

    init(note: Message, onSave: @escaping @MainActor (String) async throws -> Void) {
        self.note = note
        self.onSave = onSave
        _draft = State(initialValue: note.body)
    }

    private var words: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var title: String { AppStrings.translate(appLocale, "recordMenu.editNote") }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    TextField(title, text: $draft, axis: .vertical)
                        .font(.golos(16))
                        .lineLimit(3 ... 10)
                        .textFieldStyle(.roundedBorder)
                        .onChange(of: draft) { _, next in
                            if next.count > Self.maxLength { draft = String(next.prefix(Self.maxLength)) }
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
                        .disabled(saving || (words.isEmpty && note.attachments.isEmpty))
                }
            }
        }
        .interactiveDismissDisabled(saving || words != note.body)
        .presentationDetents([.medium, .large])
    }

    private func submit() {
        guard words != note.body else {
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
