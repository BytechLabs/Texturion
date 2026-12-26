import SwiftUI

/// The tags menu for a selection, each tag marked with whether the selection has it.
struct TagsMenu: View {
    let tags: [Tag]
    /// The tag ids on each selected item, or nil when they aren't loaded.
    let selectedTagIds: [[String]]?
    let onToggle: @MainActor (_ tag: Tag, _ isAdding: Bool) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Menu {
            ForEach(tags, id: \.id) { tag in
                let state = tagSelectionState(itemTagIds: selectedTagIds, tagId: tag.id)
                Button {
                    onToggle(tag, tagToggleAction(state) == "add")
                } label: {
                    Label(tag.name, systemImage: symbol(state))
                }
            }
        } label: {
            Label(title, systemImage: "tag")
        }
    }

    private var title: String { AppStrings.translate(appLocale, "contactsTasks.labels") }

    private func symbol(_ state: TagSelectionState) -> String {
        switch state {
        case .all: return "checkmark"
        case .some: return "minus"
        case .absent, .unknown: return "circle"
        }
    }
}
