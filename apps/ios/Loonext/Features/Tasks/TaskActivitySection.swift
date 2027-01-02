import SwiftUI

/// What the crew wrote about a task, oldest first. They come before the photos, because a gate
/// code is what somebody at the gate opens the task for. Nothing until somebody writes.
struct TaskNotesSection: View {
    let model: TaskDetailModel
    let me: Me
    /// Notes this phone has kept and the server does not have yet. They stand where the saved ones will.
    let waiting: [QueuedSend]

    @State private var showsEarlier = false
    @Environment(\.appLocale) private var appLocale

    /// More than this, and the older ones fold so the photos under them stay in reach.
    private static let shown = 4

    private var isFolded: Bool { !showsEarlier && model.notes.count > Self.shown + 1 }

    private var shownNotes: [TaskFeedItem] {
        isFolded ? Array(model.notes.suffix(Self.shown)) : model.notes
    }

    var body: some View {
        if !model.notes.isEmpty || !waiting.isEmpty || model.notesFailed || model.earlierNotes != nil {
            VStack(alignment: .leading, spacing: 6) {
                TaskSectionTitle(text: AppStrings.translate(appLocale, "thread.workNotes"))
                if model.notesFailed {
                    LoadError(
                        message: AppStrings.translate(appLocale, "common.loadFailed"), variant: .inline
                    ) { model.refresh() }
                }
                if isFolded || model.earlierNotes != nil { earlier }
                ForEach(shownNotes, id: \.id) { saved($0) }
                ForEach(waiting) { kept($0) }
            }
        }
    }

    private var earlier: some View {
        Button(AppStrings.translate(appLocale, "activity.showEarlier")) {
            if !isFolded { model.loadEarlierNotes() }
            showsEarlier = true
        }
            .buttonStyle(.secondary)
            .controlSize(.small)
            .frame(maxWidth: .infinity, minHeight: 44)
    }

    private func saved(_ note: TaskFeedItem) -> some View {
        let isMine = note.author?.user_id == me.user_id
        let role = me.memberships.first { $0.company_id == model.companyId }?.role
        let mayWrite = note.kind == "comment" || RecordViewer(role: role).canWrite
        return TaskNoteRow(
            note: note,
            author: author(of: note),
            canEdit: mayWrite && isMine,
            canDelete: mayWrite && (isMine || MemberRole.atLeast(role, required: MemberRole.admin)),
            model: model
        )
    }

    private func kept(_ row: QueuedSend) -> some View {
        let author = model.name(of: me.user_id) ?? me.display_name
        let outbox = model.graph.outbox
        return HStack(alignment: .top, spacing: 12) {
            InitialsAvatar(name: author, size: 22, memberId: me.user_id)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(author)
                    .font(.golos(14, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                WaitingNoteText(
                    note: WaitingNote(row),
                    onRetry: { outbox.retry(row.localId) },
                    onDelete: { outbox.store.remove(row.localId) }
                )
            }
        }
        .padding(.vertical, 8)
    }

    private func author(of note: TaskFeedItem) -> String {
        if let name = note.author?.display_name, !name.isBlank { return name }
        return model.name(of: note.author?.user_id)
            ?? AppStrings.translate(appLocale, "contactsTasks.teammate")
    }
}

/// What changed on a task, and the texts and calls about it. Few people need it, so it is
/// one closed row until somebody asks (D245), and only then is it read.
struct TaskLog: View {
    let model: TaskDetailModel
    let onOpenConversation: (@MainActor (String, String?) -> Void)?
    /// It is the last thing on the page, so what it opens would be below the edge.
    let onOpened: @MainActor () -> Void

    @State private var isOpen = false
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            FoldRow(
                label: AppStrings.translate(appLocale, "thread.whatHappened"),
                font: .golos(17, weight: .semibold), inset: 0, isOpen: $isOpen
            )
            .accessibilityAddTraits(.isHeader)
            if isOpen { log }
        }
    }

    private var log: some View {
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
            onLoaded: onOpened
        )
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
                byline
                if editing {
                    editor
                } else if let words = note.body, !words.isBlank {
                    ReferencedText(text: words, font: .golos(14), color: BrandColor.ink)
                }
                files
            }
        }
        .padding(.vertical, 8)
        .contentShape(Rectangle())
        // Held like a text is, so no note needs a button of its own.
        .recordContextMenu(editing ? [] : noteActions) { action, _ in choose(action) }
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

    private var noteActions: [RecordAction] {
        [
            RecordAction(id: "edit", labelKey: "contactsTasks.commentEdit", group: .state, allowed: canEdit),
            RecordAction(
                id: "delete", labelKey: "contactsTasks.commentDelete", group: .danger,
                allowed: canDelete, destructive: true
            ),
        ]
    }

    private func choose(_ action: String) {
        if action == "edit" { startEditing() } else { delete() }
    }

    private var editor: some View {
        VStack(alignment: .leading, spacing: 4) {
            TextField(text("contactsTasks.commentEdit"), text: draft, axis: .vertical)
                .font(.golos(14))
                .lineLimit(1 ... 6)
                .textFieldStyle(.roundedBorder)
            WrappingRows(spacing: 8) {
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
        func all(_ type: String) -> Bool { files.allSatisfy { ($0.content_type ?? "").hasPrefix(type) } }
        let (one, many) = all("image/") ? ("contactsTasks.addedPhoto", "contactsTasks.addedPhotos")
            : all("video/") ? ("contactsTasks.addedVideo", "contactsTasks.addedVideos")
            : ("contactsTasks.addedFile", "contactsTasks.addedFiles")
        return files.count == 1 ? text(one) : AppStrings.translate(appLocale, many, ["count": String(files.count)])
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
                        created_at: file.created_at,
                        has_preview: file.has_preview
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
                try await model.changeWords(of: note, to: words)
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
                try await model.deleteWords(note, locale: appLocale)
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
        }
    }
}
