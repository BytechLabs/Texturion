import SwiftUI

/// The photos and files on a task, by the visit they came in on.
struct TaskFilesSection: View {
    let task: TaskDetail
    let model: TaskDetailModel
    let nameOf: (String?) -> String?
    /// Whether this member may label and delete files.
    let canWrite: Bool

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            TaskSectionTitle(text: AppStrings.translate(appLocale, "contactsTasks.files"))
            ForEach(groupJobPhotos(task.attachments)) { group in
                PhotoGroupHeader(
                    phase: group.workPhase,
                    at: group.at,
                    addedByUserId: group.addedByUserId,
                    fromCustomer: group.noteId == nil,
                    nameOf: nameOf,
                    onLabel: labelAction(for: group)
                )
                TaskFileRow(
                    files: group.items,
                    mutations: model.mutations,
                    companyId: model.companyId,
                    onDelete: deleteAction,
                    onError: { AppRouter.shared.say($0) }
                )
                .padding(.bottom, 6)
            }
            if task.allowed_actions?.contains("share_photos") == true {
                ShareJobPhotos(task: task, model: model)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var deleteAction: (@MainActor (TaskAttachmentItem) -> Void)? {
        guard canWrite else { return nil }
        return { file in Task { await model.deleteFile(file.id) } }
    }

    private func labelAction(for group: JobPhotoGroup<TaskAttachmentItem>) -> (@MainActor (String?) -> Void)? {
        guard canWrite, let noteId = group.noteId, group.items.contains(where: { $0.kind == "image" }) else {
            return nil
        }
        return { model.labelPhotos(noteId: noteId, phase: $0) }
    }
}

/// Files side by side, scrolling sideways when there are many.
struct TaskFileRow: View {
    let files: [TaskAttachmentItem]
    let mutations: TaskMutations
    let companyId: String
    var onDelete: (@MainActor (TaskAttachmentItem) -> Void)?
    let onError: @MainActor (String) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(files, id: \.id) { file in
                    TaskFileCell(
                        item: file,
                        mutations: mutations,
                        companyId: companyId,
                        onDelete: deleteAction(for: file),
                        onError: onError
                    )
                }
            }
        }
    }

    /// What a customer texted stays, as part of the conversation.
    private func deleteAction(for file: TaskAttachmentItem) -> (@MainActor () -> Void)? {
        guard file.source != "mms", let onDelete else { return nil }
        return { onDelete(file) }
    }
}

/// One file. Its address only works for a short time, so it is asked for each time it's shown or opened.
@MainActor
struct TaskFileCell: View {
    let item: TaskAttachmentItem
    let mutations: TaskMutations
    let companyId: String
    var onDelete: (@MainActor () -> Void)?
    let onError: @MainActor (String) -> Void

    @State private var url: URL?
    @State private var failed = false
    @State private var isOpen = false
    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if item.kind == "image" {
            photo
        } else {
            AttachmentFileChip(attachment: summary, mintUrl: address, onOpen: openFile, onDelete: onDelete)
        }
    }

    private var photoName: String {
        item.file_name ?? AppStrings.translate(appLocale, "contactsTasks.photo")
    }

    private var photo: some View {
        Button { isOpen = true } label: {
            ZStack {
                RoundedRectangle(cornerRadius: 12)
                    .fill(BrandColor.inset)
                if let url {
                    AsyncImage(url: url) { phase in
                        switch phase {
                        case .success(let image):
                            image.resizable().scaledToFill()
                        case .failure:
                            couldNotLoad
                        default:
                            ProgressView()
                        }
                    }
                } else if failed {
                    couldNotLoad
                }
            }
            .frame(width: 96, height: 96)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .task(id: item.id) {
            do {
                url = URL(string: try await address(item.id, "preview"))
            } catch {
                failed = !(error is CancellationError)
            }
        }
        .accessibilityLabel(photoName)
        .fullScreenCover(isPresented: $isOpen) {
            AttachmentViewer(
                label: photoName,
                contentType: summary.content_type,
                fileName: item.file_name,
                preview: url,
                mintOriginal: { try await address(item.id, "original") },
                onDelete: onDelete
            )
        }
    }

    private var couldNotLoad: some View {
        Text(AppStrings.translate(appLocale, "contactsTasks.couldntLoad"))
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
            .padding(4)
    }

    private var summary: AttachmentSummary {
        AttachmentSummary(
            id: item.id,
            content_type: item.content_type ?? "application/octet-stream",
            size_bytes: item.size_bytes,
            file_name: item.file_name
        )
    }

    private func address(_ fileId: String, _ variant: String) async throws -> String {
        try await mutations.attachmentUrl(companyId: companyId, attachmentId: fileId, variant: variant).url
    }

    private func openFile() {
        Task {
            do {
                if let url = URL(string: try await address(item.id, "original")) { openURL(url) }
            } catch {
                onError(error.userMessage)
            }
        }
    }
}
