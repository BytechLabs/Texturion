import AVFoundation
import SwiftUI

/// A playable audio attachment in a thread bubble.
///
/// Founder report (live device): a customer sent a voice message and there was
/// nowhere in the app to hear it. Worse than the web chip, the iOS bubble
/// rendered only images, so an audio message was invisible: the thread showed
/// an empty bubble. A voice message is a message and belongs in the bubble.
///
/// The signed URL is minted per view and never cached, exactly like
/// `SignedAttachmentImage`. Playback streams from that URL, so nothing is
/// downloaded until someone presses play.
/// The audio row's caption.
///
/// #272: pure and shared-shaped so the failed wording is asserted rather than
/// assumed, and so it matches the Android twin exactly — a voice message should
/// read the same on both phones. Android's string carries a middle dot; iOS used
/// a comma, which is the sort of drift nobody notices until a screenshot puts
/// the two side by side.
/// #228: both sentences are Android's keys and Android's French, for exactly
/// the reason the paragraph above gives. `locale` is defaulted and last, so the
/// assertion table is untouched and nil still reads English.
func audioRowCaption(failed: Bool, locale: String? = nil) -> String {
    failed
        ? AppStrings.translate(locale, "thread.audioUnavailable")
        : AppStrings.translate(locale, "thread.audioMessage")
}

@MainActor
struct SignedAudioAttachment: View {
    let attachment: AttachmentSummary
    /// #240: (attachmentId, variant). "preview" for anything rendered in
    /// the timeline; "original" when the bytes leave for another app.
    let mintUrl: @MainActor (String, String) async throws -> String
    var onDelete: (@MainActor () -> Void)?

    @State private var player: AVPlayer?
    @State private var playing = false
    @State private var progress: Double = 0
    @State private var mintKey = 0
    @State private var failed = false
    @State private var isHeld = false

    @Environment(\.appLocale) private var appLocale

    /// Drives the progress bar. A half-second tick is plenty for a clip and
    /// avoids a periodic time observer (which would have to hop actors).
    private let tick = Timer.publish(every: 0.5, on: .main, in: .common)
        .autoconnect()

    var body: some View {
        Group {
            if isHeld {
                HeldFileRow(id: attachment.id, name: AppStrings.translate(appLocale, "thread.audioMessage")) {
                    isHeld = false
                    mintKey += 1
                }
            } else {
                clip
            }
        }
        .onChange(of: attachment.quarantined_at, initial: true) { _, since in isHeld = since != nil }
        .task(id: [attachment.id, attachment.quarantined_at, String(mintKey)]) { await load() }
    }

    private var clip: some View {
        HStack(spacing: 10) {
            Button(action: toggle) {
                Image(systemName: playing ? "pause.circle.fill" : "play.circle.fill")
                    .font(.scaled(30))
                    .foregroundStyle(BrandColor.olive)
            }
            .buttonStyle(.plain)
            .disabled(player == nil && !failed)
            .accessibilityLabel(
                AppStrings.translate(
                    appLocale,
                    playing ? "thread.pauseAudio" : "thread.playAudio"
                )
            )

            VStack(alignment: .leading, spacing: 4) {
                Text(audioRowCaption(failed: failed, locale: appLocale))
                    .font(.golos(12.5, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                ProgressView(value: min(max(progress, 0), 1))
                    .tint(BrandColor.accentMark)
                    .frame(height: 2)
            }
            Spacer(minLength: 0)
            AttachmentSaveButton(
                fileName: attachmentFileName(attachment),
                mintOriginal: { try await mintUrl(attachment.id, "original") },
                onDelete: onDelete
            )
        }
        .frame(maxWidth: 240, alignment: .leading)
        .padding(.bottom, 4)
        .contentShape(Rectangle())
        .onTapGesture {
            guard failed else { return }
            failed = false
            player = nil
            mintKey += 1
        }
        .onReceive(tick) { _ in
            guard playing, let player, let item = player.currentItem else { return }
            // #272: a URL that cannot be reached fails at LOAD, so no end-time
            // notification ever arrives. The status is the deterministic signal —
            // checked here rather than on a timeout heuristic, because "we waited
            // a while and nothing happened" is not the same claim.
            if item.status == .failed {
                markFailed()
                return
            }
            let duration = item.duration.seconds
            guard duration.isFinite, duration > 0 else { return }
            progress = player.currentTime().seconds / duration
        }
        // #272: the failure arm. AVPlayer(url:) never throws at construction and
        // nothing here observed the ITEM, so a dead zone or an expired signed URL
        // left the icon showing "pause", the bar at 0, no sound and no error —
        // and the retry tap was gated on `failed`, so it was unreachable. The
        // Android twin has surfaced this through setOnErrorListener all along.
        .onReceive(
            NotificationCenter.default.publisher(
                for: AVPlayerItem.failedToPlayToEndTimeNotification
            )
        ) { note in
            guard let item = note.object as? AVPlayerItem,
                  item === player?.currentItem else { return }
            markFailed()
        }
        .onReceive(
            NotificationCenter.default.publisher(
                for: AVPlayerItem.didPlayToEndTimeNotification
            )
        ) { note in
            // Only OUR item ending resets THIS row (a thread can hold several).
            guard let item = note.object as? AVPlayerItem,
                  item === player?.currentItem else { return }
            playing = false
            progress = 0
            player?.seek(to: .zero)
            releaseMediaPlayback()
        }
        .onDisappear {
            player?.pause()
            if playing { releaseMediaPlayback() }
            playing = false
        }
    }

    /// #272: one place that puts the row into its failed state, so the three
    /// booleans cannot disagree — `playing` staying true while nothing plays is
    /// exactly what made the bug invisible. Dropping the player lets `.task`
    /// re-mint on retry.
    private func markFailed() {
        if playing { releaseMediaPlayback() }
        playing = false
        progress = 0
        player = nil
        failed = true
    }

    private func load() async {
        guard player == nil, !failed, attachment.quarantined_at == nil || mintKey > 0 else { return }
        do {
            let minted = try await mintUrl(attachment.id, "preview")
            guard let url = URL(string: minted) else {
                failed = true
                return
            }
            player = AVPlayer(url: url)
        } catch {
            isHeld = error.isFileOnHold
            failed = !isHeld
        }
    }

    private func toggle() {
        guard let player, !failed else { return }
        // #272: an item that already failed to load must not flip the icon to
        // "pause". Surface the retry instead of pretending.
        if let item = player.currentItem, item.status == .failed {
            markFailed()
            return
        }
        if playing {
            player.pause()
            playing = false
            return
        }
        prepareMediaPlayback()
        player.play()
        playing = true
    }
}

/// A non-image, non-audio attachment: a calm chip that opens the signed URL
/// in the system viewer. Without this, a PDF or a contact card a customer sent
/// simply did not appear in the thread.
@MainActor
struct AttachmentFileChip: View {
    let attachment: AttachmentSummary
    /// #240: (attachmentId, variant). "preview" for anything rendered in
    /// the timeline; "original" when the bytes leave for another app.
    let mintUrl: @MainActor (String, String) async throws -> String
    let onOpen: @MainActor () -> Void
    var onDelete: (@MainActor () -> Void)?
    /// False where holding it opens a menu with that.
    var offersSave = true

    @Environment(\.appLocale) private var appLocale
    @State private var openVideo = false
    @State private var isHeld = false

    private var kind: MediaKind { MediaKind.of(attachment.content_type) }
    private var kindLabel: String {
        kind == .video
            ? AppStrings.translate(appLocale, "thread.videoAttachment")
            : attachmentLabel(kind: kind, count: 1, locale: appLocale)
    }
    private var label: String { attachment.file_name ?? kindLabel }

    var body: some View {
        Group {
            if isHeld {
                HeldFileRow(id: attachment.id, name: label) { isHeld = false }
            } else {
                chip
            }
        }
        .onChange(of: attachment.quarantined_at, initial: true) { _, since in isHeld = since != nil }
        .fullScreenCover(isPresented: $openVideo) { player }
    }

    private var chip: some View {
        HStack(spacing: 0) {
            openButton
            if kind != .video, offersSave {
                AttachmentSaveButton(
                    fileName: attachmentFileName(attachment),
                    mintOriginal: mintOriginal,
                    onDelete: onDelete
                )
            }
        }
        .frame(maxWidth: 240, alignment: .leading)
        .background(BrandColor.cream, in: RoundedRectangle(cornerRadius: 12))
        .padding(.bottom, 4)
    }

    private var player: some View {
        AttachmentViewer(
            label: label,
            contentType: attachment.content_type,
            fileName: attachment.file_name,
            mintOriginal: mintVideo,
            onDelete: onDelete
        )
    }

    /// A video reported since the list was read closes its player and shows its sign.
    private func mintVideo() async throws -> String {
        do {
            return try await mintOriginal()
        } catch where error.isFileOnHold {
            isHeld = true
            openVideo = false
            throw error
        }
    }

    private var openButton: some View {
        Button {
            if kind == .video {
                openVideo = true
            } else {
                onOpen()
            }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: kind == .video ? "play" : kind.symbolName)
                    .font(.scaled(IconSize.small, weight: .medium))
                    .foregroundStyle(BrandColor.muted700)
                Text(label)
                    .font(.golos(12.5, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(1)
                Spacer(minLength: 0)
                Image(systemName: kind == .video ? "chevron.right" : "arrow.up.right")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(BrandColor.muted500)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(
            AppStrings.translate(
                appLocale,
                "thread.openAttachment",
                ["kind": attachment.file_name ?? kindLabel.lowercased()]
            )
        )
    }

    private func mintOriginal() async throws -> String {
        try await mintUrl(attachment.id, "original")
    }
}
