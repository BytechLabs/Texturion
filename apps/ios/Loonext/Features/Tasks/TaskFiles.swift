import SwiftUI

/// The photos of a task as small squares, with Before or After on them, then its other
/// files. Who took a photo and what can be done with it is asked once it is open.
struct TaskFilesSection: View {
    let task: TaskDetail
    let model: TaskDetailModel
    let nameOf: (String?) -> String?
    /// Whether this member may label photos.
    let canWrite: Bool
    let canDelete: (TaskAttachmentItem) -> Bool

    @Environment(\.appLocale) private var appLocale

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 6), count: 3)

    var body: some View {
        // Oldest visit first, so the before sits ahead of the after.
        let listed = groupJobPhotos(task.attachments).flatMap { visit in
            visit.items.map { ListedFile(item: $0, visit: visit) }
        }
        VStack(alignment: .leading, spacing: 6) {
            TaskSectionTitle(text: AppStrings.translate(appLocale, "contactsTasks.files"))
            LazyVGrid(columns: columns, spacing: 6) {
                ForEach(listed.filter(\.isPicture)) { photo($0) }
            }
            ForEach(listed.filter { !$0.isPicture }) { cell($0) }
            if task.allowed_actions?.contains("share_photos") == true {
                ShareJobPhotos(task: task, model: model)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private struct ListedFile: Identifiable {
        let item: TaskAttachmentItem
        let visit: JobPhotoGroup<TaskAttachmentItem>
        var id: String { item.id }
        var isPicture: Bool { item.isPicture }
    }

    private func photo(_ file: ListedFile) -> some View {
        cell(file).aspectRatio(1, contentMode: .fit)
    }

    private func cell(_ file: ListedFile) -> some View {
        TaskFileCell(
            item: file.item,
            mutations: model.mutations,
            companyId: model.companyId,
            about: about(file.visit),
            phase: file.visit.workPhase,
            onLabel: labelAction(for: file.visit),
            onDelete: deleteAction(for: file.item),
            onError: { AppRouter.shared.say($0) }
        )
    }

    /// "Priya, Dec 21".
    private func about(_ visit: JobPhotoGroup<TaskAttachmentItem>) -> String {
        let from = visit.noteId == nil ? "contactsTasks.photosFromCustomer" : "contactsTasks.photosFromCrew"
        let taker = visit.noteId == nil ? nil : nameOf(visit.addedByUserId)
        return (taker ?? AppStrings.translate(appLocale, from)) + ", " + absoluteTime(visit.at)
    }

    /// What a customer texted stays, as part of the conversation.
    private func deleteAction(for file: TaskAttachmentItem) -> (@MainActor () -> Void)? {
        guard file.source != "mms", canDelete(file) else { return nil }
        return { Task { await model.deleteFile(file.id) } }
    }

    private func labelAction(for visit: JobPhotoGroup<TaskAttachmentItem>) -> (@MainActor (String?) -> Void)? {
        guard canWrite, let noteId = visit.noteId else { return nil }
        return { model.labelPhotos(noteId: noteId, phase: $0) }
    }
}

/// The files on something written about the task that the task doesn't show itself.
struct TaskFileRow: View {
    let files: [TaskAttachmentItem]
    let mutations: TaskMutations
    let companyId: String
    let onError: @MainActor (String) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(files, id: \.id) { file in
                    TaskFileCell(item: file, mutations: mutations, companyId: companyId, onError: onError)
                        .frame(width: file.isPicture ? 96 : nil, height: file.isPicture ? 96 : nil)
                }
            }
        }
    }
}

private extension TaskAttachmentItem {
    /// A video with a still stands between the photos.
    var isPicture: Bool { kind == "image" || isVideoWithStill(content_type, has_preview) }
}

/// One file. Its address only works for a short time, so it is asked for each time it's shown or opened.
@MainActor
struct TaskFileCell: View {
    let item: TaskAttachmentItem
    let mutations: TaskMutations
    let companyId: String
    /// Who took it and when, said over the open photo.
    var about: String?
    var phase: String?
    /// Nil when it can't be labelled: the customer sent it, or this member only reads.
    var onLabel: (@MainActor (String?) -> Void)?
    var onDelete: (@MainActor () -> Void)?
    let onError: @MainActor (String) -> Void

    @State private var attempt = 0
    @State private var url: URL?
    @State private var failed = false
    @State private var isOpen = false
    @State private var asksDelete = false
    @State private var saver = AttachmentSaver()
    @Environment(\.openURL) private var openURL
    @Environment(FileHolds.self) private var holds: FileHolds?
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if item.isPicture {
            photo
        } else {
            file
        }
    }

    private var isHeld: Bool { summary.isHeld(by: holds) }

    private var file: some View {
        VStack(alignment: .leading, spacing: 4) {
            AttachmentFileChip(
                attachment: summary, mintUrl: address, onOpen: openFile, onDelete: onDelete, offersSave: false
            )
            .contextMenu { fileMenu }
            SaveProgress(saver: saver, onRetry: save)
        }
        .sharesFile(of: saver)
        .deleteFileDialog(isPresented: $asksDelete, fileName: attachmentFileName(summary)) { onDelete?() }
    }

    @ViewBuilder
    private var fileMenu: some View {
        if !isHeld {
            Button(action: save) {
                Label(AppStrings.translate(appLocale, "thread.saveAttachment"), systemImage: "square.and.arrow.down")
            }
        }
        if onDelete != nil {
            Button(role: .destructive) { asksDelete = true } label: {
                Label(AppStrings.translate(appLocale, "thread.deleteFile"), systemImage: "trash")
            }
        }
    }

    private func save() {
        saver.start(attachmentFileName(summary)) { try await address(item.id, "original") }
    }

    private var photoName: String {
        let kind = AppStrings.translate(appLocale, isVideo ? "thread.videoAttachment" : "contactsTasks.photo")
        let words = [kind, label, about]
        return words.compactMap(\.self).joined(separator: ", ")
    }

    private var isVideo: Bool { isVideoWithStill(item.content_type, item.has_preview) }

    private var label: String? {
        phase.map { WorkPhase.label($0, locale: appLocale) }
    }

    private var photo: some View {
        Group {
            if isHeld {
                HeldPhoto(file: summary, name: photoName)
            } else {
                square
            }
        }
        .task(id: [String(isHeld), String(attempt)]) { await load() }
    }

    private var square: some View {
        Button(action: press) {
            Color.clear
                .overlay { picture }
                .overlay { if isVideo { PlaySign(size: 36) } }
                .overlay(alignment: .bottomLeading) { tag }
                .background(BrandColor.inset)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(photoName)
        .fullScreenCover(isPresented: $isOpen) { viewer }
    }

    @ViewBuilder
    private var picture: some View {
        if failed {
            Text(AppStrings.translate(appLocale, "thread.mediaRetry"))
                .font(.golos(12))
                .foregroundStyle(BrandColor.muted600)
                .multilineTextAlignment(.center)
                .padding(4)
        } else if let url {
            AsyncImage(url: url) { phase in
                if let image = phase.image {
                    image.resizable().scaledToFill()
                } else if phase.error != nil, !isVideo {
                    Color.clear.onAppear { failed = true }
                }
            }
        }
    }

    @ViewBuilder
    private var tag: some View {
        if let label {
            Text(label)
                .font(.golos(11.5, weight: .medium))
                .foregroundStyle(BrandColor.ink)
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 6))
                .padding(4)
        }
    }

    private var viewer: some View {
        AttachmentViewer(
            label: about ?? photoName,
            contentType: summary.content_type,
            fileName: item.file_name,
            preview: url,
            mintOriginal: { try await address(item.id, "original") },
            phase: phase,
            onLabel: onLabel,
            onDelete: onDelete
        )
    }

    private func press() {
        if failed { attempt += 1 } else { isOpen = true }
    }

    private func load() async {
        guard !isHeld else { return }
        failed = false
        do {
            url = URL(string: try await address(item.id, "preview"))
        } catch {
            if error.isFileOnHold, let holds {
                holds.set(summary, isHeld: true)
            } else {
                // A video plays without its still.
                failed = !isVideo && !(error is CancellationError)
            }
        }
    }

    private var summary: AttachmentSummary {
        AttachmentSummary(
            id: item.id,
            content_type: item.content_type ?? "application/octet-stream",
            size_bytes: item.size_bytes,
            file_name: item.file_name,
            has_preview: item.has_preview,
            quarantined_at: item.quarantined_at
        )
    }

    private func address(_ fileId: String, _ variant: String) async throws -> String {
        try await mutations.attachmentUrl(companyId: companyId, attachmentId: fileId, variant: variant).url
    }

    private func openFile() {
        Task {
            do {
                if let url = URL(string: try await address(item.id, "original")) { openURL(url) }
            } catch where error.isFileOnHold {
                holds?.setAndExplain(summary)
            } catch {
                onError(error.userMessage)
            }
        }
    }
}
