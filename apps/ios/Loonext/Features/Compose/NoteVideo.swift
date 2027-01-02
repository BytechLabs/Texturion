import AVFoundation
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// The longest video the camera records for a note. A longer one can come from the photo library.
nonisolated let maxRecordedVideoSeconds: TimeInterval = 60

/// A video from the photo library, copied here because the library takes its own file back.
nonisolated struct PickedVideo: Transferable {
    let url: URL

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { received in
            PickedVideo(url: try copyForShrinking(received.file))
        }
    }
}

nonisolated func isVideoFile(_ url: URL) -> Bool {
    UTType(filenameExtension: url.pathExtension)?.conforms(to: .movie) ?? false
}

/// What the photo library says it holds. A Live Photo moves too, and is a photo.
nonisolated func isVideoPick(_ types: [UTType]) -> Bool {
    types.contains { $0.conforms(to: .movie) } && !types.contains { $0.conforms(to: .image) }
}

/// A photo or a video from the library, ready for a note.
func stageNotePick(_ item: PhotosPickerItem, locale: String) async -> FileStageResult {
    if isVideoPick(item.supportedContentTypes) {
        guard let video = try? await item.loadTransferable(type: PickedVideo.self) else {
            return .rejected(AppStrings.translate(locale, "thread.videoReadFailed"))
        }
        return await stageNoteVideo(video.url, locale: locale)
    }
    guard let data = try? await item.loadTransferable(type: Data.self) else {
        return .rejected(AppStrings.translate(locale, "thread.photoReadFailed"))
    }
    return await Task.detached { stageNotePhoto(data: data, locale: locale) }.value
}

/// A file from anywhere on the phone, ready for a note.
nonisolated func stageNotePickedFile(_ url: URL, locale: String) async -> FileStageResult {
    guard isVideoFile(url) else { return stageNoteFile(pickedURL: url, locale: locale) }
    let accessing = url.startAccessingSecurityScopedResource()
    let copy = try? copyForShrinking(url)
    if accessing { url.stopAccessingSecurityScopedResource() }
    guard let copy else { return .rejected(AppStrings.translate(locale, "thread.videoReadFailed")) }
    return await stageNoteVideo(copy, locale: locale)
}

/// Makes a video small enough to send, and one that plays on every phone and computer. An
/// iPhone's own fills the 25 MB of a note in about twenty seconds.
///
/// Takes the file over, and deletes it.
nonisolated func stageNoteVideo(_ url: URL, locale: String) async -> FileStageResult {
    defer { try? FileManager.default.removeItem(at: url) }
    let folder = noteStagingDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    guard (try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)) != nil else {
        return .rejected(AppStrings.translate(locale, "thread.videoReadFailed"))
    }
    defer { try? FileManager.default.removeItem(at: folder) }

    let asset = AVURLAsset(url: url)
    guard let seconds = try? await asset.load(.duration).seconds, seconds > 0 else {
        return .rejected(AppStrings.translate(locale, "thread.videoReadFailed"))
    }
    let sizes = noteVideoSizes(seconds: seconds)
    var wasTooBig = sizes.isEmpty
    for preset in sizes where !Task.isCancelled {
        let small = folder.appendingPathComponent("video.mp4")
        try? FileManager.default.removeItem(at: small)
        switch await shrink(asset, to: small, preset: preset) {
        case .done: return stageNoteFile(pickedURL: small, locale: locale)
        case .tooBig: wasTooBig = true
        case .failed: break
        }
    }
    if wasTooBig { return .rejected(AppStrings.translate(locale, "thread.videoTooLong")) }
    return .rejected(AppStrings.translate(locale, "thread.videoReadFailed"))
}

/// The sizes worth trying, best first. Trying one that can't fit only costs time.
nonisolated func noteVideoSizes(seconds: Double) -> [String] {
    [
        (AVAssetExportPreset1280x720, 45.0),
        (AVAssetExportPreset960x540, 90.0),
        (AVAssetExportPreset640x480, 240.0),
    ]
    .filter { seconds <= $0.1 }
    .map(\.0)
}

private nonisolated enum Shrunk {
    case done
    case tooBig
    case failed
}

private nonisolated func shrink(_ asset: AVURLAsset, to target: URL, preset: String) async -> Shrunk {
    guard let session = AVAssetExportSession(asset: asset, presetName: preset) else { return .failed }
    session.outputURL = target
    session.outputFileType = .mp4
    session.shouldOptimizeForNetworkUse = true
    // D343: a video doesn't say where it was made. The server removes it too.
    session.metadataItemFilter = .forSharing()
    await session.export()
    guard session.status == .completed else { return .failed }
    let size = (try? target.resourceValues(forKeys: [.fileSizeKey]).fileSize).map(Int64.init) ?? 0
    guard size > 0 else { return .failed }
    return size <= maxNoteFileBytes ? .done : .tooBig
}

/// Lies with the other files picked for a note, so signing out takes it when the app stopped halfway.
private nonisolated func copyForShrinking(_ url: URL) throws -> URL {
    try FileManager.default.createDirectory(at: noteStagingDirectory, withIntermediateDirectories: true)
    let copy = noteStagingDirectory
        .appendingPathComponent(UUID().uuidString)
        .appendingPathExtension(url.pathExtension)
    try FileManager.default.copyItem(at: url, to: copy)
    return copy
}

/// Prepares what was picked for a note, one after the other. What can be attached at once comes
/// first, so it doesn't wait for the videos and stays when they are stopped. Answers the work on
/// the videos, which can be cancelled.
@MainActor
func stageNoteItems<Item: Sendable>(
    _ items: [Item],
    isVideo: (Item) -> Bool,
    prepare: @escaping @MainActor (Item) async -> FileStageResult,
    onResults: @escaping @MainActor ([FileStageResult]) -> Void,
    onVideosDone: @escaping @MainActor () -> Void
) -> Task<Void, Never>? {
    let others = items.filter { !isVideo($0) }
    let videos = items.filter(isVideo)
    let first = Task {
        var results: [FileStageResult] = []
        for item in others { results.append(await prepare(item)) }
        if !results.isEmpty { onResults(results) }
    }
    guard !videos.isEmpty else { return nil }
    return Task {
        await first.value
        for video in videos where !Task.isCancelled {
            let result = await prepare(video)
            guard !Task.isCancelled else {
                if case .ready(let file) = result { discardStagedFile(file) }
                return
            }
            onResults([result])
        }
        if !Task.isCancelled { onVideosDone() }
    }
}

/// Stands where the video will be while the phone makes it smaller.
struct PreparingVideoChip: View {
    let onStop: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(spacing: 6) {
            ProgressView().controlSize(.small)
            Text(AppStrings.translate(appLocale, "thread.videoPreparing"))
                .font(.golos(13))
                .lineLimit(1)
            Button(action: onStop) {
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small, weight: .semibold, inside: 44))
                    .foregroundStyle(BrandColor.muted500)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(AppStrings.translate(
                appLocale, "thread.removeNamed", ["name": AppStrings.translate(appLocale, "thread.videoAttachment")]
            ))
        }
        .padding(.leading, 10)
        .accessibilityElement(children: .contain)
        .onAppear { AccessibilityNotification.Announcement(AppStrings.translate(appLocale, "thread.videoPreparing")).post() }
    }
}
