import SwiftUI

/// What happened to a task and what people wrote about it, as one list.
struct TaskActivitySection: View {
    let model: TaskDetailModel
    let me: Me
    let onOpenConversation: (@MainActor (String, String?) -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            TaskSectionTitle(text: AppStrings.translate(appLocale, "contactsTasks.activity"))
            ActivityTimelineView(
                graph: model.graph,
                companyId: model.companyId,
                recordType: .task,
                recordId: model.taskId,
                onOpenConversation: onOpenConversation,
                onOpenTask: { AppRouter.shared.openTaskId = $0 },
                onOpenContact: { AppRouter.shared.openContactId = $0 },
                reloadKey: model.refreshes,
                isCompact: true,
                extras: model.notes.map { extra($0) },
                onEarlierExtras: earlierNotes
            )
        }
    }

    private var earlierNotes: (@MainActor () -> Void)? {
        guard model.earlierNotes != nil else { return nil }
        return { model.loadEarlierNotes() }
    }

    private func extra(_ note: TaskFeedItem) -> ActivityExtra {
        let isMine = note.author?.user_id == me.user_id
        let role = me.memberships.first { $0.company_id == model.companyId }?.role
        // A note from the conversation is changed there.
        let isComment = note.kind == "comment"
        let row = TaskNoteRow(
            note: note,
            author: author(of: note),
            canEdit: isComment && isMine,
            canDelete: isComment && (isMine || MemberRole.atLeast(role, required: MemberRole.admin)),
            model: model
        )
        return ActivityExtra(id: note.id, occurredAt: note.created_at, view: AnyView(row))
    }

    private func author(of note: TaskFeedItem) -> String {
        if let name = note.author?.display_name, !name.isBlank { return name }
        return model.name(of: note.author?.user_id)
            ?? AppStrings.translate(appLocale, "contactsTasks.teammate")
    }
}

/// Something a teammate wrote on the task.
private struct TaskNoteRow: View {
    let note: TaskFeedItem
    let author: String
    let canEdit: Bool
    let canDelete: Bool
    let model: TaskDetailModel

    @State private var saving = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            InitialsAvatar(name: author, size: 22, memberId: note.author?.user_id)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .top, spacing: 8) {
                    byline
                    if (canEdit || canDelete) && !editing { menu }
                }
                if editing {
                    editor
                } else if let words = note.body, !words.isBlank {
                    ReferencedText(text: words, font: .golos(14), color: BrandColor.ink)
                }
                files
            }
        }
        .padding(.vertical, 8)
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var editing: Bool { model.commentEdit?.id == note.id }

    private var draft: Binding<String> {
        Binding(get: { model.commentEdit?.words ?? "" }, set: { model.commentEdit?.words = $0 })
    }

    private var byline: some View {
        let isEdited = note.edited_at != nil
        let when = TimestampFormat.label(note.created_at, style: .long, locale: appLocale)
        let spoken = TimestampFormat.spoken(note.created_at, locale: appLocale)
        let edited = isEdited ? ", " + text("contactsTasks.commentEdited") : ""
        return VStack(alignment: .leading, spacing: 0) {
            Text(author)
                .font(.golos(14, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            Text(when + edited)
                .accessibilityLabel(spoken + edited)
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted500)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var menu: some View {
        Menu {
            if canEdit {
                Button(text("contactsTasks.commentEdit")) { startEditing() }
            }
            if canDelete {
                Button(text("contactsTasks.commentDelete"), role: .destructive) { delete() }
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 44, height: 44, alignment: .topTrailing)
                .padding(.top, 4)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(text("contactsTasks.commentActions"))
    }

    private var editor: some View {
        VStack(alignment: .leading, spacing: 4) {
            TextField(text("contactsTasks.commentEdit"), text: draft, axis: .vertical)
                .font(.golos(14))
                .lineLimit(1 ... 6)
                .textFieldStyle(.roundedBorder)
            HStack(spacing: 8) {
                Button { save() } label: {
                    Text(text("contactsTasks.commentSave"))
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .disabled(saving || (draft.wrappedValue.isBlank && note.attachments?.isEmpty != false))
                Button { model.commentEdit = nil } label: {
                    Text(text("common.cancel"))
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
            }
            .font(.golos(14))
        }
    }

    /// "Added 2 photos". The task shows them above.
    private func addedWords(_ files: [TaskFeedFile]) -> String {
        let photos = files.allSatisfy { ($0.content_type ?? "").hasPrefix("image/") }
        if files.count == 1 { return text(photos ? "contactsTasks.addedPhoto" : "contactsTasks.addedFile") }
        let key = photos ? "contactsTasks.addedPhotos" : "contactsTasks.addedFiles"
        return AppStrings.translate(appLocale, key, ["count": String(files.count)])
    }

    @ViewBuilder
    private var files: some View {
        let shown = Set((model.task?.attachments ?? []).map(\.id))
        let listed = (note.attachments ?? []).filter { shown.contains($0.id) }
        let others = (note.attachments ?? []).filter { !shown.contains($0.id) }
        if !listed.isEmpty {
            Text(addedWords(listed))
                .font(.golos(14))
                .foregroundStyle(BrandColor.muted600)
        }
        if !others.isEmpty {
            TaskFileRow(
                files: others.map { file in
                    TaskAttachmentItem(
                        id: file.id,
                        source: "task_comment",
                        kind: (file.content_type ?? "").hasPrefix("image/") ? "image" : "file",
                        file_name: file.file_name,
                        content_type: file.content_type,
                        size_bytes: file.size_bytes,
                        created_at: file.created_at
                    )
                },
                mutations: model.mutations,
                companyId: model.companyId,
                onError: { AppRouter.shared.say($0) }
            )
        }
    }

    private func startEditing() {
        model.commentEdit = TaskDetailModel.CommentEdit(id: note.id, words: note.body ?? "")
    }

    private func save() {
        let words = draft.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)
        saving = true
        Task {
            do {
                _ = try await model.mutations.editComment(
                    companyId: model.companyId, taskId: model.taskId, commentId: note.id, body: words
                )
                model.commentEdit = nil
                model.refresh()
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
            saving = false
        }
    }

    private func delete() {
        Task {
            do {
                try await model.mutations.deleteComment(
                    companyId: model.companyId, taskId: model.taskId, commentId: note.id
                )
                model.refresh()
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
        }
    }
}
