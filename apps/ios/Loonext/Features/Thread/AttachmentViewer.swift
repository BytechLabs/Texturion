import AVKit
import SwiftUI
import UIKit
import UniformTypeIdentifiers

private let maximumZoom: CGFloat = 4
private let zoomStep: CGFloat = 0.5

func attachmentFileName(_ contentType: String) -> String {
    let mime = contentType.split(separator: ";").first.map(String.init) ?? ""
    let fileExtension: String?
    switch mime.lowercased() {
    case "text/vcard", "text/x-vcard": fileExtension = "vcf"
    case "text/calendar": fileExtension = "ics"
    case "audio/mp4": fileExtension = "m4a"
    case "audio/3gpp", "video/3gpp": fileExtension = "3gp"
    default: fileExtension = UTType(mimeType: mime)?.preferredFilenameExtension
    }
    return fileExtension.map { "attachment.\($0)" } ?? "attachment"
}

func attachmentFileName(_ attachment: AttachmentSummary) -> String {
    attachment.file_name ?? attachmentFileName(attachment.content_type)
}

@MainActor
struct AttachmentViewer: View {
    let label: String
    let contentType: String
    var fileName: String?
    var preview: URL?
    var previewImage: Image?
    let mintOriginal: @MainActor () async throws -> String
    /// Whether it shows the work before or after.
    var phase: String?
    /// Nil for a file nobody labels.
    var onLabel: (@MainActor (String?) -> Void)?
    /// Nil for a file that can't be deleted.
    var onDelete: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss
    @State private var confirmDelete = false
    @State private var original: URL?
    @State private var attempt = 0
    @State private var failed = false
    @State private var zoom: CGFloat = 1

    private var video: Bool { MediaKind.of(contentType) == .video }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(label)
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(1)
                Spacer()
                iconButton("xmark", key: "common.close") { dismiss() }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 6)

            ZStack(alignment: .bottom) {
                if video, let original, !failed {
                    AttachmentVideo(url: original) { failed = true }
                } else if !video, previewImage != nil || preview != nil || original != nil {
                    ZoomableAttachmentPhoto(
                        label: label, preview: preview, previewImage: previewImage,
                        original: original, zoom: $zoom
                    ) { failed = true }
                } else if !failed {
                    still
                    ProgressView()
                        .padding(14)
                        .background(BrandColor.paper.opacity(0.9), in: Circle())
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                if failed {
                    Button(text("thread.mediaRetry")) { attempt += 1 }
                        .font(.golos(13, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                        .padding(12)
                        .background(BrandColor.paper, in: Capsule())
                        .padding(12)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(BrandColor.canvas)

            if let onLabel { phases(onLabel) }
            HStack(spacing: 4) {
                if !video {
                    iconButton("minus.magnifyingglass", key: "thread.zoomOut") {
                        zoom = max(1, zoom - zoomStep)
                    }
                    .disabled(zoom <= 1)
                    Button { zoom = 1 } label: {
                        Text("\(Int((zoom * 100).rounded()))%")
                            .monospacedDigit()
                            .font(.golos(13, weight: .semibold))
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(text("thread.resetZoom"))
                    .disabled(zoom <= 1)
                    iconButton("plus.magnifyingglass", key: "thread.zoomIn") {
                        zoom = min(maximumZoom, zoom + zoomStep)
                    }
                    .disabled((original == nil && preview == nil && previewImage == nil) || zoom >= maximumZoom)
                }
                Spacer(minLength: 2)
                if onDelete != nil {
                    iconButton("trash", key: "thread.deleteFile") { confirmDelete = true }
                }
                AttachmentSaveButton(
                    fileName: fileName ?? attachmentFileName(contentType),
                    mintOriginal: mintOriginal,
                    withLabel: true
                )
            }
            .foregroundStyle(BrandColor.ink)
            .padding(.horizontal, 18)
            .padding(.vertical, 6)
        }
        .background(BrandColor.paper.ignoresSafeArea())
        .deleteFileDialog(isPresented: $confirmDelete, fileName: fileName) {
            dismiss()
            onDelete?()
        }
        .task(id: attempt) {
            original = nil
            failed = false
            do {
                let source = try await mintOriginal()
                try Task.checkCancellation()
                guard let url = URL(string: source), url.scheme == "https" else {
                    throw URLError(.badURL)
                }
                original = url
            } catch is CancellationError {
                return
            } catch {
                failed = true
            }
        }
    }

    private func phases(_ onLabel: @escaping @MainActor (String?) -> Void) -> some View {
        HStack(spacing: 6) {
            ForEach(WorkPhase.all, id: \.self) { option in
                ChoiceChip(label: WorkPhase.label(option, locale: appLocale), chosen: phase == option) {
                    onLabel(phase == option ? nil : option)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 18)
        .padding(.top, 10)
    }

    private func iconButton(_ icon: String, key: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.scaled(IconSize.standard, weight: .medium, inside: 44))
                .frame(width: 44, height: 44)
        }
        .buttonStyle(.plain)
        .foregroundStyle(BrandColor.ink)
        .accessibilityLabel(text(key))
    }

    /// What a video shows until it plays.
    @ViewBuilder
    private var still: some View {
        if let previewImage {
            previewImage.resizable().scaledToFit().frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if let preview {
            AsyncImage(url: preview) { $0.resizable().scaledToFit() } placeholder: { Color.clear }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func text(_ key: String) -> String { AppStrings.translate(appLocale, key) }
}

private struct ZoomableAttachmentPhoto: View {
    let label: String
    let preview: URL?
    let previewImage: Image?
    let original: URL?
    @Binding var zoom: CGFloat
    let onFailure: () -> Void

    @GestureState private var magnification: CGFloat = 1

    var body: some View {
        GeometryReader { geometry in
            let scale = clampedZoom(zoom * magnification)
            ScrollView([.horizontal, .vertical]) {
                AsyncImage(url: original) { phase in
                    switch phase {
                    case .success(let image):
                        image.resizable().scaledToFit()
                    case .failure:
                        fallback.onAppear(perform: onFailure)
                    default:
                        fallback
                    }
                }
                .frame(width: geometry.size.width * scale, height: geometry.size.height * scale)
                .accessibilityLabel(label)
            }
            .defaultScrollAnchor(.center)
            .scrollDisabled(scale <= 1)
            .simultaneousGesture(
                MagnifyGesture()
                    .updating($magnification) { value, state, _ in state = value.magnification }
                    .onEnded { value in zoom = clampedZoom(zoom * value.magnification) }
            )
        }
    }

    @ViewBuilder
    private var fallback: some View {
        if let previewImage {
            previewImage.resizable().scaledToFit()
        } else {
            AsyncImage(url: preview) { phase in
                if case .success(let image) = phase {
                    image.resizable().scaledToFit()
                } else if case .empty = phase {
                    ProgressView()
                }
            }
        }
    }

    private func clampedZoom(_ value: CGFloat) -> CGFloat {
        min(maximumZoom, max(1, value))
    }
}

@MainActor
private struct AttachmentVideo: View {
    let url: URL
    let onFailure: () -> Void
    @State private var player: AVPlayer?
    @State private var audioPrepared = false

    var body: some View {
        Group {
            if let player, let item = player.currentItem {
                VideoPlayer(player: player)
                    .onReceive(player.publisher(for: \.timeControlStatus)) { status in
                        if status != .paused && !audioPrepared {
                            prepareMediaPlayback()
                            audioPrepared = true
                        }
                    }
                    .onReceive(item.publisher(for: \.status)) { status in
                        if status == .failed { onFailure() }
                    }
                    .onReceive(NotificationCenter.default.publisher(
                        for: AVPlayerItem.failedToPlayToEndTimeNotification, object: item
                    )) { _ in onFailure() }
            } else {
                ProgressView()
            }
        }
        .task(id: url) {
            player = AVPlayer(url: url)
            // Opening it was the press on play.
            player?.play()
        }
        .onDisappear {
            player?.pause()
            if audioPrepared {
                releaseMediaPlayback()
                audioPrepared = false
            }
        }
    }
}

/// Saves one file from the phone's own share sheet.
@MainActor
@Observable
final class AttachmentSaver {
    var saving = false
    var failed = false
    var savedURL: URL?
    var sharing = false

    func start(_ fileName: String, mintOriginal: @escaping @MainActor () async throws -> String) {
        failed = false
        saving = true
        Task { await save(fileName, mintOriginal: mintOriginal) }
    }

    func finish() {
        if let savedURL { try? FileManager.default.removeItem(at: savedURL.deletingLastPathComponent()) }
        savedURL = nil
    }

    private func save(_ fileName: String, mintOriginal: @MainActor () async throws -> String) async {
        defer { saving = false }
        do {
            let source = try await mintOriginal()
            guard let url = URL(string: source), url.scheme == "https" else {
                throw URLError(.badURL)
            }
            let (temporary, response) = try await URLSession.shared.download(from: url)
            defer { try? FileManager.default.removeItem(at: temporary) }
            guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else {
                throw URLError(.badServerResponse)
            }
            let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
            let name = fileName.replacingOccurrences(of: "/", with: "_")
            let file = directory.appending(path: name.isEmpty || name == "." || name == ".." ? "attachment" : name)
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
            do {
                try FileManager.default.moveItem(at: temporary, to: file)
            } catch {
                try? FileManager.default.removeItem(at: directory)
                throw error
            }
            savedURL = file
            sharing = true
        } catch {
            failed = true
        }
    }
}

extension View {
    /// The share sheet for what `saver` fetched.
    func sharesFile(of saver: AttachmentSaver) -> some View {
        modifier(SharesFile(saver: saver))
    }
}

private struct SharesFile: ViewModifier {
    @Bindable var saver: AttachmentSaver

    func body(content: Content) -> some View {
        content.sheet(isPresented: $saver.sharing, onDismiss: { saver.finish() }) {
            if let url = saver.savedURL { AttachmentShareSheet(url: url) }
        }
    }
}

/// How a save chosen from a menu is going, since there is no button to say it.
@MainActor
struct SaveProgress: View {
    let saver: AttachmentSaver
    let onRetry: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if saver.saving {
            ProgressView()
                .accessibilityLabel(AppStrings.translate(appLocale, "thread.savingAttachment"))
        } else if saver.failed {
            Button(AppStrings.translate(appLocale, "thread.mediaSaveFailed")) { onRetry() }
                .buttonStyle(.secondary)
                .controlSize(.small)
        }
    }
}

@MainActor
struct AttachmentSaveButton: View {
    let fileName: String
    let mintOriginal: @MainActor () async throws -> String
    var withLabel = false
    /// Puts save in a menu with delete.
    var onDelete: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale
    @State private var confirmDelete = false
    @State private var saver = AttachmentSaver()

    var body: some View {
        let label = AppStrings.translate(
            appLocale, saver.failed ? "thread.mediaSaveFailed" : "thread.saveAttachment"
        )
        Group {
            if onDelete != nil {
                Menu {
                    Button(action: startSaving) { Label(label, systemImage: "square.and.arrow.down") }
                    Button(role: .destructive) { confirmDelete = true } label: {
                        Label(AppStrings.translate(appLocale, "thread.deleteFile"), systemImage: "trash")
                    }
                } label: {
                    face(
                        icon: saver.failed ? "exclamationmark.circle" : "ellipsis",
                        name: AppStrings.translate(appLocale, "thread.fileActions", ["name": fileName])
                    )
                }
            } else {
                let failedIcon = withLabel ? "arrow.clockwise" : "exclamationmark.circle"
                Button(action: startSaving) {
                    face(icon: saver.failed ? failedIcon : "square.and.arrow.down", name: label)
                }
            }
        }
        .buttonStyle(.plain)
        .disabled(saver.saving || saver.sharing)
        .deleteFileDialog(isPresented: $confirmDelete, fileName: fileName) { onDelete?() }
        .sharesFile(of: saver)
    }

    private func face(icon: String, name: String) -> some View {
        Group {
            if saver.saving {
                ProgressView().accessibilityLabel(AppStrings.translate(appLocale, "thread.savingAttachment"))
            } else if withLabel {
                Label(name, systemImage: icon)
                    .font(.golos(13, weight: .semibold))
            } else {
                Image(systemName: icon)
                    .font(.scaled(IconSize.standard, weight: .medium))
                    .accessibilityLabel(name)
            }
        }
        .foregroundStyle(BrandColor.ink)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }

    private func startSaving() {
        saver.start(fileName, mintOriginal: mintOriginal)
    }
}

extension View {
    /// Asks before deleting a file, since a deleted file can't be put back.
    func deleteFileDialog(
        isPresented: Binding<Bool>,
        fileName: String?,
        onConfirm: @escaping @MainActor () -> Void
    ) -> some View {
        modifier(DeleteFileDialogModifier(isPresented: isPresented, fileName: fileName, onConfirm: onConfirm))
    }
}

private struct DeleteFileDialogModifier: ViewModifier {
    let isPresented: Binding<Bool>
    let fileName: String?
    let onConfirm: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    func body(content: Content) -> some View {
        content.confirmDialog(
            AppStrings.translate(appLocale, "thread.deleteFileTitle"),
            isPresented: isPresented,
            message: fileName.map {
                AppStrings.translate(appLocale, "thread.deleteFileNamedBody", ["name": $0])
            } ?? AppStrings.translate(appLocale, "thread.deleteFileBody"),
            confirmLabel: AppStrings.translate(appLocale, "thread.deleteFile"),
            onConfirm: onConfirm
        )
    }
}

private struct AttachmentShareSheet: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
