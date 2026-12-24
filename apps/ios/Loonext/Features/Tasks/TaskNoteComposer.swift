import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

private let commentBodyMax = 4000

/// The note box, always in view under the task. A note posts first and then its files, so a
/// file that fails never loses the words.
@MainActor
struct TaskNoteComposer: View {
    let mutations: TaskMutations
    let multipart: MultipartClient
    let companyId: String
    /// Set for a task made from a text, whose notes show in the customer's conversation too.
    let conversationId: String?
    let taskId: String
    let onPosted: @MainActor () -> Void
    /// `#` offers tasks and customers to refer to.
    let referenceSearch: @MainActor (String) async -> [ReferencePick]

    @State private var body_ = ""
    @State private var staged: [StagedFile] = []
    /// The note that went without these files, so sending again adds them to it.
    @State private var noteMissingFiles: String?
    @State private var posting = false
    @State private var error: String?
    @State private var pickerOpen = false
    @State private var cameraOpen = false
    @State private var libraryOpen = false
    @State private var photoSelection: [PhotosPickerItem] = []
    @State private var referencePickerOpen = false

    @Environment(\.appLocale) private var appLocale

    private var maxLength: Int { conversationId == nil ? commentBodyMax : noteBodyMax }
    /// Only a note in a conversation can be files with nothing written.
    private var canSendFilesAlone: Bool { conversationId != nil || noteMissingFiles != nil }
    private var isEmpty: Bool { body_.isBlank && (staged.isEmpty || !canSendFilesAlone) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !staged.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(staged) { file in
                            Button {
                                staged.removeAll { $0.id == file.id }
                                if staged.isEmpty { noteMissingFiles = nil }
                                discardStagedFile(file)
                            } label: {
                                HStack(spacing: 4) {
                                    Text(file.name)
                                        .font(.golos(13))
                                        .lineLimit(1)
                                    Image(systemName: "xmark")
                                        .font(.scaled(IconSize.small))
                                        .accessibilityHidden(true)
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(BrandColor.insetDeep, in: Capsule())
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(
                                AppStrings.translate(
                                    appLocale,
                                    "contactsTasks.removeNamed",
                                    ["name": file.name]
                                )
                            )
                        }
                    }
                }
            }
            InlineError(error)
            HStack(alignment: .bottom, spacing: 0) {
                Menu {
                    AttachmentSourceActions(
                        locale: appLocale,
                        onCamera: { cameraOpen = true },
                        onPhotos: { libraryOpen = true },
                        onFiles: { pickerOpen = true }
                    )
                } label: {
                    Image(systemName: "paperclip")
                        .font(.scaled(IconSize.standard))
                        .foregroundStyle(BrandColor.muted600)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .disabled(posting || staged.count >= noteFilesMax)
                .accessibilityLabel(
                    AppStrings.translate(appLocale, "contactsTasks.attachFiles")
                )
                TextField(
                    AppStrings.translate(appLocale, "contactsTasks.notePlaceholder"),
                    text: $body_,
                    axis: .vertical
                )
                    .font(.golos(15))
                    .padding(.vertical, 12)
                    .frame(minHeight: 44)
                    .lineLimit(1 ... 4)
                    .onChange(of: body_) { previous, next in
                        if next.count > maxLength {
                            body_ = String(next.prefix(maxLength))
                        }
                        if opensReferencePicker(previous: previous, value: next) {
                            referencePickerOpen = true
                        }
                    }
                Button {
                    post()
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.scaled(IconSize.standard, weight: .semibold))
                        .foregroundStyle(BrandColor.paper)
                        .frame(width: 38, height: 38)
                        .background(BrandColor.ink, in: Circle())
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .disabled(posting || isEmpty)
                .opacity(isEmpty ? 0.4 : 1)
                .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.notePost"))
            }
            .padding(.horizontal, 3)
            .padding(.vertical, 3)
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
            .shadow(color: Color.black.opacity(0.07), radius: 4, y: 2)
        }
        .padding(.horizontal, 14)
        .padding(.top, 6)
        .padding(.bottom, 10)
        .referencePickerSheet(isPresented: $referencePickerOpen, search: referenceSearch) { pick in
            body_ = insertingReference(into: body_, insert: pick.insertText)
        }
        .photosPicker(
            isPresented: $libraryOpen,
            selection: $photoSelection,
            maxSelectionCount: max(1, noteFilesMax - staged.count),
            matching: .images
        )
        .onChange(of: photoSelection) { _, items in
            guard !items.isEmpty else { return }
            photoSelection = []
            Task {
                for item in items where staged.count < noteFilesMax {
                    await stageImage(try? await item.loadTransferable(type: Data.self))
                }
            }
        }
        .fullScreenCover(isPresented: $cameraOpen) {
            AttachmentCamera(onCapture: { data in
                cameraOpen = false
                Task { await stageImage(data) }
            }, onCancel: { cameraOpen = false })
            .ignoresSafeArea()
        }
        .fileImporter(
            isPresented: $pickerOpen,
            allowedContentTypes: [.item],
            allowsMultipleSelection: true
        ) { result in
            guard case .success(let urls) = result else { return }
            stage(urls)
        }
    }

    private func stage(_ urls: [URL]) {
        let room = noteFilesMax - staged.count
        error = nil
        for url in urls.prefix(room) {
            applyStage(stageNoteFile(pickedURL: url, locale: appLocale))
        }
        if urls.count > room {
            error = AppStrings.translate(appLocale, "contactsTasks.noteFilesCap", ["count": String(noteFilesMax)])
        }
    }

    private func stageImage(_ data: Data?) async {
        guard let data else {
            error = AppStrings.translate(appLocale, "thread.photoReadFailed")
            return
        }
        let locale = appLocale
        applyStage(await Task.detached(operation: { stageNotePhoto(data: data, locale: locale) }).value)
    }

    private func applyStage(_ result: FileStageResult) {
        switch result {
        case .ready(let file):
            if staged.count < noteFilesMax {
                staged.append(file)
            } else {
                discardStagedFile(file)
            }
        case .rejected(let reason): error = reason
        }
    }

    private func post() {
        let words = body_.trimmingCharacters(in: .whitespacesAndNewlines)
        let files = staged
        let unfinished = words.isEmpty ? noteMissingFiles : nil
        posting = true
        error = nil
        body_ = ""
        staged = []
        noteMissingFiles = nil
        Task {
            do {
                let noteId = if let unfinished { unfinished } else { try await postWords(words) }
                let failed = await upload(files, to: noteId)
                if !failed.isEmpty {
                    staged = failed + staged
                    noteMissingFiles = noteId
                    error = AppStrings.translate(
                        appLocale,
                        failed.count == 1 ? "contactsTasks.noteUploadFailedOne" : "contactsTasks.noteUploadFailedMany",
                        ["count": String(failed.count)]
                    )
                }
                onPosted()
            } catch {
                body_ = [words, body_].filter { !$0.isEmpty }.joined(separator: "\n")
                staged = files + staged
                self.error = error.userMessage
            }
            posting = false
        }
    }

    private func postWords(_ words: String) async throws -> String {
        if let conversationId {
            return try await mutations.postNote(
                companyId: companyId, conversationId: conversationId, body: words, taskId: taskId
            ).id
        }
        return try await mutations.addComment(companyId: companyId, taskId: taskId, body: words).id
    }

    /// The files that didn't make it.
    private func upload(_ files: [StagedFile], to noteId: String) async -> [StagedFile] {
        var failed: [StagedFile] = []
        for file in files {
            guard let bytes = readStagedFile(file) else {
                failed.append(file)
                continue
            }
            do {
                try await multipart.uploadNoteFile(
                    companyId: companyId,
                    noteId: noteId,
                    fileName: file.name,
                    contentType: file.contentType,
                    bytes: bytes,
                    ownerType: conversationId == nil ? "task_comment" : "note"
                )
                discardStagedFile(file)
            } catch {
                failed.append(file)
            }
        }
        return failed
    }
}
