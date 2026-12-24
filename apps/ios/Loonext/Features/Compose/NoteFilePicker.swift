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
        case .camera: "thread.takePhoto"
        case .photos: "thread.photoLibrary"
        case .files: "thread.attachFile"
        }
    }

    @MainActor static var available: [NoteFileSource] {
        AttachmentCamera.isAvailable ? allCases : [.photos, .files]
    }
}

extension View {
    /// Opens the camera, the photo library or the file browser while `source` holds one.
    /// `room` is how many more files the note can take.
    func noteFilePicker(
        _ source: Binding<NoteFileSource?>,
        room: Int,
        onPicked: @escaping @MainActor ([StagedFile]) -> Void,
        onProblem: @escaping @MainActor (String) -> Void
    ) -> some View {
        modifier(NoteFilePickerModifier(source: source, room: room, onPicked: onPicked, onProblem: onProblem))
    }
}

private struct NoteFilePickerModifier: ViewModifier {
    @Binding var source: NoteFileSource?
    let room: Int
    let onPicked: @MainActor ([StagedFile]) -> Void
    let onProblem: @MainActor (String) -> Void

    @State private var photoSelection: [PhotosPickerItem] = []
    @Environment(\.appLocale) private var appLocale

    func body(content: Content) -> some View {
        content
            .photosPicker(
                isPresented: isOpen(.photos),
                selection: $photoSelection,
                maxSelectionCount: max(1, room),
                matching: .images
            )
            .onChange(of: photoSelection) { _, items in
                guard !items.isEmpty else { return }
                photoSelection = []
                Task {
                    var photos: [FileStageResult] = []
                    for item in items {
                        photos.append(await stagePhoto(try? await item.loadTransferable(type: Data.self)))
                    }
                    finish(photos)
                }
            }
            .fullScreenCover(isPresented: isOpen(.camera)) {
                AttachmentCamera(onCapture: { data in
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
                finish(urls.prefix(room).map { stageNoteFile(pickedURL: $0, locale: appLocale) })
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
