import SwiftUI

/// Text edited where it shows. It saves when you leave it, or when the screen closes under it.
struct TaskTextField: View {
    let value: String
    let name: String
    /// Shown, and spoken, while there is nothing in it.
    let offer: String
    let limit: Int
    let isMultiline: Bool
    /// Off for a title: leaving it blank puts the old one back.
    let allowsEmpty: Bool
    /// A form reads each letter, so its button never misses the field being typed in.
    let savesWhileTyping: Bool
    /// It was just asked for, so the keyboard comes up with it.
    let startsFocused: Bool
    /// Only what it says, for somebody who may not change it.
    let isReadOnly: Bool
    /// `#` offers tasks and customers to refer to.
    let references: (@MainActor (String) async -> [ReferencePick])?
    /// Whether the cursor is in it, for a row that shows more while it is.
    let isWriting: Binding<Bool>?
    /// `was` is the text it was written over.
    let onSave: @MainActor (_ text: String, _ was: String) -> Void

    @State private var text: String
    @State private var saved: String
    @State private var base: String
    @State private var referencesOpen = false
    @FocusState private var focused: Bool

    init(
        value: String,
        name: String,
        offer: String,
        limit: Int,
        isMultiline: Bool = false,
        allowsEmpty: Bool = true,
        savesWhileTyping: Bool = false,
        startsFocused: Bool = false,
        isReadOnly: Bool = false,
        references: (@MainActor (String) async -> [ReferencePick])? = nil,
        isWriting: Binding<Bool>? = nil,
        onSave: @escaping @MainActor (_ text: String, _ was: String) -> Void
    ) {
        self.value = value
        self.name = name
        self.offer = offer
        self.limit = limit
        self.isMultiline = isMultiline
        self.allowsEmpty = allowsEmpty
        self.savesWhileTyping = savesWhileTyping
        self.startsFocused = startsFocused
        self.isReadOnly = isReadOnly
        self.references = references
        self.isWriting = isWriting
        self.onSave = onSave
        _text = State(initialValue: value)
        _saved = State(initialValue: value)
        _base = State(initialValue: value)
    }

    var body: some View {
        if isReadOnly {
            Text(value)
                .textSelection(.enabled)
                .padding(.vertical, 12)
        } else {
            field
        }
    }

    private var field: some View {
        TextField(offer, text: $text, prompt: Text(offer).foregroundStyle(BrandColor.muted600), axis: .vertical)
            .lineLimit(1 ... 12)
            .submitLabel(isMultiline ? .return : .done)
            .focused($focused)
            .onAppear { if startsFocused { focused = true } }
            .accessibilityLabel(text.isEmpty ? offer : name)
            .padding(.vertical, 12)
            .frame(minHeight: 44)
            .background {
                Color.clear
                    .contentShape(Rectangle())
                    .onTapGesture { focused = true }
            }
            .onChange(of: text) { previous, next in typed(next, after: previous) }
            .onChange(of: value) { _, next in
                // Words being typed win over a change made somewhere else.
                guard !focused || savesWhileTyping || text == saved else { return }
                if next != text { text = next }
                saved = next
                base = next
            }
            .onChange(of: focused) { _, isFocused in
                isWriting?.wrappedValue = isFocused
                // Coming back to a field that failed to save tries it again.
                if isFocused { saved = value } else { save() }
            }
            .onChange(of: referencesOpen) { _, isOpen in
                if !isOpen { save() }
            }
            .onDisappear { save() }
            .referencePickerSheet(isPresented: $referencesOpen, search: { await findReferences($0) }) { pick in
                text = insertingReference(into: text, insert: pick.insertText)
            }
    }

    private func typed(_ next: String, after previous: String) {
        if !isMultiline, next.contains(where: \.isNewline) {
            let isReturnKey = next.count == previous.count + 1
            text = isReturnKey ? previous : next.split(whereSeparator: \.isNewline).joined(separator: ", ")
            if isReturnKey { focused = false }
            return
        }
        if next.count > limit {
            text = String(next.prefix(limit))
            return
        }
        if savesWhileTyping { onSave(next, base) }
        if references != nil, opensReferencePicker(previous: previous, value: next) { referencesOpen = true }
    }

    private func findReferences(_ query: String) async -> [ReferencePick] {
        await references?(query) ?? []
    }

    private func save() {
        guard !savesWhileTyping, !referencesOpen else { return }
        let next = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if next.isEmpty, !allowsEmpty {
            text = value
            return
        }
        guard next != saved.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
        saved = next
        onSave(next, base)
        base = next
    }
}
