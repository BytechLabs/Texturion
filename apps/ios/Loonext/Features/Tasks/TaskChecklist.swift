import SwiftUI

private let checklistLineMax = 200

/// D236: what there is to do on the task, ticked off here. On a repeating task the lines come
/// back every time.
struct TaskChecklist: View {
    let lines: [ChecklistLine]
    let isReadOnly: Bool
    let onChange: @MainActor (ChecklistChange) -> Void
    let onRemove: @MainActor (ChecklistLine) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                TaskSectionTitle(text: AppStrings.translate(appLocale, "contactsTasks.checklist"))
                if !lines.isEmpty {
                    ChecklistCount(lines: lines)
                        .font(.golos(13))
                }
            }
            ForEach(lines) { line in
                ChecklistRow(line: line, isReadOnly: isReadOnly, onChange: onChange, onRemove: onRemove)
            }
            if !isReadOnly {
                NewChecklistLine(startsHere: lines.isEmpty) { onChange(ChecklistChange(add: $0)) }
            }
        }
    }
}

/// How far along an open task's checklist is, on its row in a list.
struct ChecklistProgress: View {
    let lines: [ChecklistLine]

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: "checklist")
                .font(.scaled(IconSize.small))
                .foregroundStyle(BrandColor.muted600)
                .accessibilityHidden(true)
            ChecklistCount(lines: lines)
        }
    }
}

private struct ChecklistCount: View {
    let lines: [ChecklistLine]

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Text(AppStrings.translate(appLocale, "contactsTasks.checklistProgress", [
            "done": String(lines.filter(\.done).count),
            "total": String(lines.count),
        ]))
        .foregroundStyle(BrandColor.muted600)
    }
}

private struct ChecklistRow: View {
    let line: ChecklistLine
    let isReadOnly: Bool
    let onChange: @MainActor (ChecklistChange) -> Void
    let onRemove: @MainActor (ChecklistLine) -> Void

    @State private var isWriting = false
    @Environment(\.appLocale) private var appLocale

    private var removes: String {
        AppStrings.translate(appLocale, "contactsTasks.checklistRemove", ["item": line.text])
    }

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            tick
            words
                .font(.golos(15))
                .foregroundStyle(line.done ? BrandColor.muted600 : BrandColor.ink)
                .strikethrough(line.done)
                .frame(maxWidth: .infinity, alignment: .leading)
            // Only beside the line being written. It keeps its place, so nothing moves.
            if isWriting {
                TaskRowIconButton(title: removes, icon: "xmark") { onRemove(line) }
            } else if !isReadOnly {
                Color.clear.frame(width: 44, height: 44)
            }
        }
    }

    private var tick: some View {
        Button {
            if line.done { Haptics.tap() } else { Haptics.confirm() }
            onChange(ChecklistChange(id: line.id, done: !line.done))
        } label: {
            Image(systemName: line.done ? "checkmark.square.fill" : "square")
                .font(.scaled(IconSize.large))
                .foregroundStyle(line.done ? BrandColor.olive : BrandColor.muted500)
                .frame(width: 44, height: max(44, 24 + TypeScale.scaledValue(for: 18)))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isReadOnly)
        .accessibilityLabel(line.text)
        .accessibilityAddTraits(line.done ? [.isToggle, .isSelected] : .isToggle)
        .accessibilityActions {
            if !isReadOnly { Button(removes) { onRemove(line) } }
        }
        // The box sits inside its 44 points, so this puts it in line with the icons above.
        .padding(.leading, -11)
    }

    @ViewBuilder
    private var words: some View {
        if isReadOnly {
            Text(line.text).padding(.vertical, 12)
        } else {
            TaskTextField(
                value: line.text, name: line.text, offer: line.text, limit: checklistLineMax, isWriting: $isWriting,
                onSave: { next, _ in
                    if next.isEmpty { onRemove(line) } else { onChange(ChecklistChange(id: line.id, text: next)) }
                }
            )
        }
    }
}

/// Return adds a line and waits for the next one. A pasted list becomes one line each.
private struct NewChecklistLine: View {
    /// An empty list is only here because somebody pressed Checklist to write in it.
    let startsHere: Bool
    let onAdd: @MainActor ([ChecklistLine]) -> Void

    @State private var draft = ""
    @FocusState private var focused: Bool
    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        let offer = AppStrings.translate(appLocale, "contactsTasks.checklistAdd")
        HStack(alignment: .top, spacing: 0) {
            Image(systemName: "plus")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 44, height: max(44, 24 + TypeScale.scaledValue(for: 18)))
                .padding(.leading, -11)
                .accessibilityHidden(true)
            field(offer)
        }
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
    }

    private func field(_ offer: String) -> some View {
        TextField(offer, text: $draft, prompt: Text(offer).foregroundStyle(BrandColor.muted600), axis: .vertical)
            .font(.golos(15))
            .foregroundStyle(BrandColor.ink)
            .submitLabel(.next)
            .focused($focused)
            .accessibilityLabel(offer)
            .padding(.vertical, 12)
            .frame(minHeight: 44)
            .onAppear { if startsHere { focused = true } }
            .onChange(of: draft) { _, next in
                if next.contains(where: \.isNewline) {
                    add()
                } else if next.count > checklistLineMax {
                    draft = String(next.prefix(checklistLineMax))
                }
            }
            // Leaving the field, the task or the app keeps a line still being written.
            .onChange(of: focused) { _, isFocused in
                if !isFocused { add() }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .background { add() }
            }
            .onDisappear { add() }
    }

    private func add() {
        let lines = draft.split(whereSeparator: \.isNewline)
            .map { String($0.trimmingCharacters(in: .whitespaces).prefix(checklistLineMax)) }
            .filter { !$0.isEmpty }
        draft = ""
        guard !lines.isEmpty else { return }
        onAdd(lines.map { ChecklistLine(id: UUID().uuidString.lowercased(), text: $0) })
    }
}
