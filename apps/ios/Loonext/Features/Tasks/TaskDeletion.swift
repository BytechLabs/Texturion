import SwiftUI

/// Says that tasks went to the Trash. Undo brings back everything that was on them.
@MainActor
func sayTasksDeleted(
    _ text: String,
    ids: [String],
    api: ApiClient,
    companyId: String,
    locale: String?,
    onRestored: @escaping @MainActor () -> Void = {}
) {
    AppRouter.shared.notice = Toast.undoable(
        id: AppRouter.newNoticeId(),
        text: text,
        locale: locale,
        trashLabel: AppStrings.translate(locale, "trash.viewTrash")
    ) {
        Task {
            do {
                let restored = try await RecordDeletionRepository(api: api).restoreTasks(companyId: companyId, ids: ids)
                AppRouter.shared.say(restored.notice(locale: locale, fallback: "trash.restored"))
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
            onRestored()
        }
    }
}

/// `said`, and then what a customer is told about their visit.
func withCorrection(_ said: String, _ correction: BookingCorrectionNotice?, locale: String?) -> String {
    guard let correction else { return said }
    return "\(said). \(correction.queuedLine(locale: locale))"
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
            Button(text("contactsTasks.deleteScopeThis")) { choose(TaskScope.this) }
            Button(text("contactsTasks.deleteScopeFuture")) { choose(TaskScope.future) }
            Button(text("common.cancel"), role: .cancel) {}
        }
    }

    private func choose(_ scope: String) {
        Task {
            // This has to close before the customer's text can open.
            try? await Task.sleep(for: .milliseconds(300))
            onChoose(scope)
        }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
