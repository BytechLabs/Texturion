import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// Where the files for a note come from.
enum NoteFileSource: String, CaseIterable, Sendable {
    case camera
    case photos
    case files

    var labelKey: String {
        switch self {
        case .camera: "thread.takePhotoOrVideo"
        case .photos: "thread.photosAndVideos"
        case .files: "thread.attachFile"
        }
    }

    @MainActor static var available: [NoteFileSource] {
        AttachmentCamera.isAvailable ? allCases : [.photos, .files]
    }
}

extension View {
    /// Opens the camera, the photo library or the file browser while `source` holds one.
    /// `room` is how many more files the note can take. `onPreparingVideo` hands over
    /// the work of making a video smaller, and nil when it is done.
    func noteFilePicker(
        _ source: Binding<NoteFileSource?>,
        room: Int,
        onPicked: @escaping @MainActor ([StagedFile]) -> Void,
        onPreparingVideo: @escaping @MainActor (Task<Void, Never>?) -> Void,
        onProblem: @escaping @MainActor (String) -> Void
    ) -> some View {
        modifier(NoteFilePickerModifier(
            source: source, room: room, onPicked: onPicked, onPreparingVideo: onPreparingVideo, onProblem: onProblem
        ))
    }
}

private struct NoteFilePickerModifier: ViewModifier {
    @Binding var source: NoteFileSource?
    let room: Int
    let onPicked: @MainActor ([StagedFile]) -> Void
    let onPreparingVideo: @MainActor (Task<Void, Never>?) -> Void
    let onProblem: @MainActor (String) -> Void

    @State private var photoSelection: [PhotosPickerItem] = []
    @Environment(\.appLocale) private var appLocale

    func body(content: Content) -> some View {
        content
            .photosPicker(
                isPresented: isOpen(.photos),
                selection: $photoSelection,
                maxSelectionCount: max(1, room),
                matching: .any(of: [.images, .videos])
            )
            .onChange(of: photoSelection) { _, items in
                guard !items.isEmpty else { return }
                photoSelection = []
                let locale = appLocale
                stage(items, isVideo: { isVideoPick($0.supportedContentTypes) }) {
                    await stageNotePick($0, locale: locale)
                }
            }
            .fullScreenCover(isPresented: isOpen(.camera)) {
                AttachmentCamera(onVideo: { video in
                    source = nil
                    let locale = appLocale
                    stage([video], isVideo: { _ in true }) { await stageNoteVideo($0, locale: locale) }
                }, onCapture: { data in
                    source = nil
                    Task { finish([await stagePhoto(data)]) }
                }, onCancel: { source = nil })
                .ignoresSafeArea()
            }
            .fileImporter(
                isPresented: isOpen(.files),
                allowedContentTypes: [.item],
                allowsMultipleSelection: true
            ) { result in
                guard case .success(let urls) = result else { return }
                let locale = appLocale
                stage(Array(urls.prefix(room)), isVideo: isVideoFile) {
                    await stageNotePickedFile($0, locale: locale)
                }
                if urls.count > room {
                    onProblem(AppStrings.translate(appLocale, "thread.attachLimitNote"))
                }
            }
    }

    private func isOpen(_ wanted: NoteFileSource) -> Binding<Bool> {
        Binding(
            get: { source == wanted },
            set: { if !$0, source == wanted { source = nil } }
        )
    }

    private func stage<Item: Sendable>(
        _ items: [Item],
        isVideo: (Item) -> Bool,
        with prepare: @escaping @MainActor (Item) async -> FileStageResult
    ) {
        let videoWork = stageNoteItems(
            items, isVideo: isVideo, prepare: prepare, onResults: finish, onVideosDone: { onPreparingVideo(nil) }
        )
        if let videoWork { onPreparingVideo(videoWork) }
    }

    private func stagePhoto(_ data: Data?) async -> FileStageResult {
        let locale = appLocale
        guard let data else { return .rejected(AppStrings.translate(locale, "thread.photoReadFailed")) }
        return await Task.detached(operation: { stageNotePhoto(data: data, locale: locale) }).value
    }

    private func finish(_ results: [FileStageResult]) {
        var files: [StagedFile] = []
        for result in results {
            switch result {
            case .ready(let file): files.append(file)
            case .rejected(let reason): onProblem(reason)
            }
        }
        if !files.isEmpty { onPicked(files) }
    }
}
