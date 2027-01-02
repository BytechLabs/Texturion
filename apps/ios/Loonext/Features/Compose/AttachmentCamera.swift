import ImageIO
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct AttachmentCamera: UIViewControllerRepresentable {
    /// Also lets it record, and gets the file, which is the caller's to delete (D343).
    var onVideo: ((URL) -> Void)?
    let onCapture: (Data?) -> Void
    let onCancel: () -> Void

    static var isAvailable: Bool { UIImagePickerController.isSourceTypeAvailable(.camera) }

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.mediaTypes = [UTType.image.identifier]
        if onVideo != nil {
            picker.mediaTypes.append(UTType.movie.identifier)
            picker.videoMaximumDuration = maxRecordedVideoSeconds
            picker.videoQuality = .typeHigh
        }
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: AttachmentCamera

        init(parent: AttachmentCamera) { self.parent = parent }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            if let onVideo = parent.onVideo, let video = info[.mediaURL] as? URL {
                onVideo(video)
                return
            }
            parent.onCapture((info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.92))
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.onCancel()
        }
    }
}

struct AttachmentSourceActions: View {
    let locale: String
    /// A note takes a video too.
    var forNote = false
    let onCamera: () -> Void
    let onPhotos: () -> Void
    let onFiles: () -> Void

    var body: some View {
        if AttachmentCamera.isAvailable {
            Button(action: onCamera) {
                Label(AppStrings.translate(locale, forNote ? "thread.takePhotoOrVideo" : "thread.takePhoto"), systemImage: "camera")
            }
        }
        Button(action: onPhotos) {
            Label(AppStrings.translate(locale, forNote ? "thread.photosAndVideos" : "thread.photoLibrary"), systemImage: "photo")
        }
        Button(action: onFiles) {
            Label(AppStrings.translate(locale, "thread.attachFile"), systemImage: "paperclip")
        }
    }
}

nonisolated func stageNotePhoto(data: Data, locale: String) -> FileStageResult {
    guard Int64(data.count) <= maxNoteFileBytes else {
        return .rejected(AppStrings.translate(locale, "contactsTasks.noteFileTooBig"))
    }
    guard let image = CGImageSourceCreateWithData(data as CFData, nil),
          let imageType = CGImageSourceGetType(image),
          let suffix = UTType(imageType as String)?.preferredFilenameExtension else {
        return .rejected(AppStrings.translate(locale, "thread.photoReadFailed"))
    }
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    let url = folder.appendingPathComponent("photo").appendingPathExtension(suffix)
    do {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: folder) }
        try data.write(to: url, options: .atomic)
        return stageNoteFile(pickedURL: url, locale: locale)
    } catch {
        return .rejected(AppStrings.translate(locale, "thread.photoReadFailed"))
    }
}
