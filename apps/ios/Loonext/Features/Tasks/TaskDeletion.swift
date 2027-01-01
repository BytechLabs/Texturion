import SwiftUI

/// Says that tasks went to the Trash, and asks about the texts for their customers. Undo brings
/// back everything that was on them.
@MainActor
func sayTasksDeleted(
    _ text: String,
    ids: [String],
    offers: [TextOffer]?,
    api: ApiClient,
    companyId: String,
    locale: String?,
    onRestored: @escaping @MainActor () -> Void = {}
) {
    let undoable = Toast.undoable(
        id: AppRouter.newNoticeId(),
        text: text,
        locale: locale,
        trashLabel: AppStrings.translate(locale, "trash.viewTrash")
    ) {
        Task {
            do {
                let restored = try await RecordDeletionRepository(api: api).restoreTasks(companyId: companyId, ids: ids)
                AppRouter.shared.say(restored.notice(locale: locale, fallback: "trash.restored"))
                AskToText.shared.changed(tasks: ids, offers: restored.offers, api: api, companyId: companyId)
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
            onRestored()
        }
    }
    AskToText.shared.changed(tasks: ids, offers: offers, done: undoable, api: api, companyId: companyId)
}

extension View {
    /// The only thing asked before a task goes to the Trash, because "delete" can mean two things here.
    func deleteScopeDialog(
        isPresented: Binding<Bool>, onChoose: @escaping @MainActor (_ scope: String) -> Void
    ) -> some View {
        modifier(DeleteScopeDialog(isPresented: isPresented, onChoose: onChoose))
    }
}

private struct DeleteScopeDialog: ViewModifier {
    @Binding var isPresented: Bool
    let onChoose: @MainActor (_ scope: String) -> Void

    @Environment(\.appLocale) private var appLocale

    func body(content: Content) -> some View {
        content.confirmationDialog(
            text("contactsTasks.deleteScopeTitle"), isPresented: $isPresented, titleVisibility: .visible
        ) {
            Button(text("contactsTasks.deleteScopeThis")) { onChoose(TaskScope.this) }
            Button(text("contactsTasks.deleteScopeFuture")) { onChoose(TaskScope.future) }
            Button(text("common.cancel"), role: .cancel) {}
        }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
