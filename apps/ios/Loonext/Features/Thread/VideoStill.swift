import AVFoundation
import SwiftUI
import UIKit

/// The very first picture of a recording is often black.
private nonisolated let stillAt = CMTime(value: 1, timescale: 10)

/// One picture of a video, or nil when this phone can't read it.
nonisolated func videoStill(_ url: URL, contentType: String, edge: CGFloat) async -> UIImage? {
    // A file picked for a note is kept without an ending, and a player goes by that.
    let asset = AVURLAsset(url: url, options: [AVURLAssetOverrideMIMETypeKey: contentType])
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: edge, height: edge)
    guard let picture = try? await generator.image(at: stillAt).image else { return nil }
    return UIImage(cgImage: picture)
}

/// One picture of a video with the play sign on it. Without the picture the sign still says what it is.
struct VideoStill: View {
    var picture: Image?
    var corner: CGFloat = 8
    var sign: CGFloat = 20

    var body: some View {
        Color.clear
            .overlay { picture?.resizable().scaledToFill() }
            .background(BrandColor.avatarTint)
            .clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
            .overlay { PlaySign(size: sign) }
            .accessibilityHidden(true)
    }
}

/// What tells a video's still from a photo.
struct PlaySign: View {
    let size: CGFloat

    var body: some View {
        Image(systemName: "play.fill")
            .resizable()
            .scaledToFit()
            .frame(width: size * 0.4, height: size * 0.4)
            .foregroundStyle(BrandColor.ink)
            .frame(width: size, height: size)
            .background(BrandColor.paper.opacity(0.9), in: Circle())
    }
}

/// Shown as a picture. A video without a still goes by its name, like any file.
func isVideoWithStill(_ contentType: String?, _ hasPreview: Bool?) -> Bool {
    hasPreview == true && MediaKind.of(contentType ?? "") == .video
}

/// A note's video in the conversation, as large as a photo. A press plays it.
@MainActor
struct SignedVideoStill: View {
    let attachment: AttachmentSummary
    let mintUrl: @MainActor (String, String) async throws -> String
    var onDelete: (@MainActor () -> Void)?

    @State private var url: URL?
    @State private var open = false
    @Environment(\.appLocale) private var appLocale
    @Environment(FileHolds.self) private var holds: FileHolds?

    private var name: String { AppStrings.translate(appLocale, "thread.videoAttachment") }
    private var isHeld: Bool { attachment.isHeld(by: holds) }

    var body: some View {
        Group {
            if isHeld {
                HeldPhoto(file: attachment, name: name).frame(width: 220, height: 140)
            } else {
                still
            }
        }
        .task(id: [attachment.id, String(isHeld)]) {
            guard !isHeld else { return }
            // Losing the still takes nothing away: the video plays all the same.
            guard let minted = try? await mint("preview") else { return }
            url = URL(string: minted)
        }
        .fullScreenCover(isPresented: $open) {
            AttachmentViewer(
                label: name,
                contentType: attachment.content_type,
                fileName: attachment.file_name,
                preview: url,
                mintOriginal: { try await mint("original") },
                onDelete: onDelete
            )
        }
        .padding(.bottom, 4)
    }

    private var still: some View {
        Button { open = true } label: {
            AsyncImage(url: url) { VideoStill(picture: $0.image, corner: 14, sign: 48) }
                .frame(width: 240, height: 180)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(AppStrings.translate(appLocale, "thread.playNamed", ["name": name]))
    }

    /// A video reported since the list was read closes its player and shows its sign.
    private func mint(_ variant: String) async throws -> String {
        do {
            return try await mintUrl(attachment.id, variant)
        } catch where error.isFileOnHold {
            holds?.set(attachment, isHeld: true)
            open = false
            throw error
        }
    }
}

/// A photo or video picked for a note, as it looks.
struct StagedFilePicture: View {
    let file: StagedFile

    private enum Shown {
        case waiting
        case picture(UIImage)
        /// Not every phone can show every photo.
        case none
    }

    @State private var shown = Shown.waiting

    private var video: Bool { file.contentType.hasPrefix("video/") }

    var body: some View {
        Group {
            if video {
                VideoStill(picture: picture, sign: 24)
            } else {
                Color.clear
                    .overlay {
                        if let picture {
                            picture.resizable().scaledToFill()
                        } else if case .none = shown {
                            Image(systemName: "photo").foregroundStyle(BrandColor.muted500)
                        }
                    }
                    .background(BrandColor.avatarTint)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
        }
        .frame(width: 56, height: 56)
        .task(id: file.id) {
            let image = video
                ? await videoStill(file.localURL, contentType: file.contentType, edge: 320)
                : await stagedPhoto(file)
            shown = image.map(Shown.picture) ?? .none
        }
    }

    private var picture: Image? {
        if case .picture(let image) = shown { Image(uiImage: image) } else { nil }
    }
}

/// A photo picked for a note, small enough for its place in the box.
private nonisolated func stagedPhoto(_ file: StagedFile) async -> UIImage? {
    guard let data = readStagedFile(file), let whole = UIImage(data: data) else { return nil }
    let scale = min(1, 168 / max(1, min(whole.size.width, whole.size.height)))
    let size = CGSize(width: whole.size.width * scale, height: whole.size.height * scale)
    return await whole.byPreparingThumbnail(ofSize: size)
}
