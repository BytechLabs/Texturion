import SwiftUI

/// Finds a tag for a task, or makes the one typed.
struct TaskTagSheet: View {
    /// The workspace's tags.
    let tags: [Tag]
    /// Names already on the task.
    let taken: [String]
    let onPick: @MainActor (Tag) -> Void
    let onCreate: @MainActor (String) -> Void

    @State private var query = ""

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    private var typed: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var shown: [Tag] {
        tags.filter { tag in
            !isTaken(tag.name) && (typed.isEmpty || tag.name.localizedCaseInsensitiveContains(typed))
        }
    }

    private var isNew: Bool {
        !typed.isEmpty && !isTaken(typed) && !tags.contains { $0.name.lowercased() == typed.lowercased() }
    }

    private func isTaken(_ name: String) -> Bool {
        taken.contains { $0.lowercased() == name.lowercased() }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    SearchField(query: $query, placeholder: text("contactsTasks.addOrCreateLabel"), maxLength: tagNameMax)
                    choices
                }
                .padding(18)
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .navigationTitle(text("contactsTasks.addLabel"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(text("common.cancel")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private var choices: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(shown, id: \.id) { tag in
                choice(tag.name) { onPick(tag) }
            }
            if isNew {
                choice(text("contactsTasks.createLabelNamed", ["name": typed])) { onCreate(typed) }
            }
        }
    }

    private func choice(_ title: String, action: @escaping @MainActor () -> Void) -> some View {
        Button {
            action()
            dismiss()
        } label: {
            Text(title)
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
