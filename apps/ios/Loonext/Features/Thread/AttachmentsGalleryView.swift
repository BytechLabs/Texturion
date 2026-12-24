import SwiftUI

// MARK: - Pure gallery helpers (Android GalleryLogic.kt twin)

/// The gallery's two views (web parity: an Images | Files toggle).
enum GalleryViewMode: String, CaseIterable, Identifiable, Sendable {
    case images = "Images"
    case files = "Files"

    var id: String { rawValue }

    /// #228: the raw value is the WIRE word and stays English; what the segment
    /// says is a separate answer, and the two were one string until a French
    /// reader met the toggle.
    func label(_ locale: String?) -> String {
        switch self {
        case .images: AppStrings.translate(locale, "thread.galleryImages")
        case .files: AppStrings.translate(locale, "thread.galleryFiles")
        }
    }
}

/// Server-tagged kind — `kind` is authoritative ("image" vs "file").
func isGalleryImage(_ item: GalleryItem) -> Bool {
    item.kind == "image"
}

/// The rows one toggle position shows.
func galleryItemsFor(_ view: GalleryViewMode, _ items: [GalleryItem]) -> [GalleryItem] {
    switch view {
    case .images: items.filter { isGalleryImage($0) }
    case .files: items.filter { !isGalleryImage($0) }
    }
}

/// A file row's display name — MMS attachments have no file_name on record.
func galleryFileName(_ item: GalleryItem) -> String {
    if let name = item.file_name, !name.isBlank { return name }
    return item.source == "mms" ? "Text-message attachment" : "Attachment"
}

/// "312 B" / "48 KB" / "2.4 MB" — nil when the size wasn't recorded.
func gallerySizeLabel(_ sizeBytes: Int?) -> String? {
    guard let sizeBytes, sizeBytes >= 0 else { return nil }
    if sizeBytes < 1024 { return "\(sizeBytes) B" }
    if sizeBytes < 1024 * 1024 { return "\((sizeBytes + 512) / 1024) KB" }
    let mb = Double(sizeBytes) / (1024.0 * 1024.0)
    return String(format: "%.1f MB", locale: Locale(identifier: "en_US_POSIX"), mb)
}

// MARK: - Screen

/// "Photos & files": the conversation gallery over
/// GET /v1/conversations/:id/attachments — MMS photos + note/task files in one
/// newest-first stream, split by an Images | Files toggle. Every visit
/// refetches, which is the per-view signed-URL mint (item URLs are short-lived
/// by design and never cached). Items open externally via the system opener.
@MainActor
struct AttachmentsGalleryView: View {
    let repo: MessagingRepository
    let companyId: String
    let conversationId: String
    let contactName: String
    let onBack: @MainActor () -> Void

    @State private var view: GalleryViewMode = .images
    @State private var viewing: GalleryItem?
    @State private var state: LoadState<[GalleryItem]> = .loading
    @State private var nextCursor: String?
    @State private var loadingMore = false
    @State private var refreshKey = 0
    // Presented full-screen, so quiet failures need their own toast — the
    // thread's notice channel would be invisible beneath the cover.
    @State private var noticeText: String?
    @State private var noticeDismissTask: Task<Void, Never>?
    /// #317: the file the crew member is about to report. Nil means no dialog.
    @State private var reporting: GalleryItem?
    @State private var reportInFlight = false

    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale

    private var viewOptions: [SegmentedOption<GalleryViewMode>] {
        GalleryViewMode.allCases.map { mode in
            SegmentedOption(mode, title: mode.label(appLocale))
        }
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            VStack(spacing: 0) {
                header
                SegmentedControl(
                    options: viewOptions,
                    selection: $view,
                    label: AppStrings.translate(appLocale, "thread.galleryView")
                )
                .padding(.horizontal, 16)
                .padding(.vertical, 6)

                content
            }
            if let noticeText {
                Text(noticeText)
                    .font(.golos(13))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 24)
                    .onTapGesture { self.noticeText = nil }
            }
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .fullScreenCover(isPresented: Binding(
            get: { viewing != nil }, set: { if !$0 { viewing = nil } }
        )) {
            if let item = viewing {
                AttachmentViewer(
                    label: mediaLabel(item),
                    contentType: item.content_type ?? "image/jpeg",
                    fileName: item.file_name,
                    preview: isGalleryImage(item) ? URL(string: item.url) : nil,
                    mintOriginal: { try await mintOriginal(item) }
                )
            }
        }
        // #317 — reporting affects EVERYONE, so it asks first.
        //
        // One beat, not a form. An accidental long-press that pulls a
        // customer's photo out of the whole crew's view is worth confirming;
        // anything longer and the person hesitates, and hesitating is how
        // somebody opens the file instead of flagging it.
        .confirmDialog(
            AppStrings.translate(appLocale, "thread.reportFileTitle"),
            item: $reporting,
            message: { file in
                AppStrings.translate(
                    appLocale,
                    "thread.reportFileBody",
                    ["name": galleryFileName(file)]
                )
            },
            confirmLabel: AppStrings.translate(appLocale, "thread.reportFile")
        ) { _ in
            confirmReport()
        }
        .task(id: "\(conversationId)|\(refreshKey)") {
            if case .ready = state {} else { state = .loading }
            do {
                let page = try await repo.gallery(
                    companyId: companyId,
                    conversationId: conversationId
                )
                nextCursor = page.next_cursor
                state = .ready(page.data)
            } catch {
                state = .failed(error.userMessage)
            }
        }
    }

    private var header: some View {
        HStack(spacing: 8) {
            Button(action: onBack) {
                Image(systemName: "chevron.backward")
                    .font(.scaled(IconSize.standard, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .frame(width: 36, height: 36)
            }
            .accessibilityLabel(
                AppStrings.translate(appLocale, "thread.backToConversation")
            )
            VStack(alignment: .leading, spacing: 1) {
                Text(AppStrings.translate(appLocale, "thread.photosAndFiles"))
                    .font(.golos(14.5, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                Text(contactName)
                    .font(.golos(11))
                    .foregroundStyle(BrandColor.muted500)
                    .lineLimit(1)
            }
            Spacer()
        }
        .padding(.horizontal, 4)
        .padding(.vertical, 6)
    }

    @ViewBuilder
    private var content: some View {
        switch state {
        case .loading:
            CenteredLoading()
        case .failed(let message):
            LoadError(message: message) { refreshKey += 1 }
        case .ready(let items):
            let rows = galleryItemsFor(view, items)
            if rows.isEmpty {
                // Honest empty state; with older pages unloaded the copy says
                // "yet loaded" and offers the next page.
                VStack(spacing: 12) {
                    Text(emptyLabel)
                        .font(.golos(16))
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 32)
                    if nextCursor != nil {
                        loadMoreRow
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if view == .images {
                imagesGrid(rows)
            } else {
                filesList(rows)
            }
        }
    }

    private var emptyLabel: String {
        let key: String
        switch (view, nextCursor != nil) {
        case (.images, true): key = "thread.noPhotosLoaded"
        case (.images, false): key = "thread.noPhotosYet"
        case (.files, true): key = "thread.noFilesLoaded"
        case (.files, false): key = "thread.noFilesYet"
        }
        return AppStrings.translate(appLocale, key)
    }

    private func imagesGrid(_ items: [GalleryItem]) -> some View {
        ScrollView {
            LazyVGrid(
                columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 3),
                spacing: 4
            ) {
                ForEach(items, id: \.id) { item in
                    Button {
                        open(item)
                    } label: {
                        BrandColor.avatarTint
                            .overlay(
                                AsyncImage(url: URL(string: item.url)) { phase in
                                    switch phase {
                                    case .success(let image):
                                        image.resizable().aspectRatio(contentMode: .fill)
                                    case .failure:
                                        Image(systemName: "photo")
                                            .foregroundStyle(.secondary)
                                    default:
                                        ProgressView()
                                    }
                                }
                            )
                            .aspectRatio(1, contentMode: .fit)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(
                        item.file_name
                            ?? AppStrings.translate(appLocale, "thread.photo")
                    )
                    .contextMenu { reportButton(item) }
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            if nextCursor != nil {
                loadMoreRow
            }
        }
    }

    private func filesList(_ items: [GalleryItem]) -> some View {
        List {
            ForEach(items, id: \.id) { item in
                HStack(spacing: 0) {
                    Button {
                        open(item)
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: isVideo(item) ? "play" : "doc")
                                .foregroundStyle(BrandColor.muted500)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(mediaLabel(item))
                                    .font(.golos(13.5, weight: .semibold))
                                    .foregroundStyle(BrandColor.ink)
                                    .lineLimit(1)
                                let meta = timedText(locale: appLocale) { time in
                                    [gallerySizeLabel(item.size_bytes), time(item.created_at)]
                                        .compactMap { $0 }
                                        .filter { !$0.isEmpty }
                                        .joined(separator: " · ")
                                }
                                Text(meta.visible)
                                .spokenAs(meta)
                                .font(.golos(11))
                                .foregroundStyle(BrandColor.muted500)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                    Spacer()
                    if !isVideo(item) {
                        AttachmentSaveButton(
                            fileName: item.file_name ?? attachmentFileName(item.content_type ?? ""),
                            mintOriginal: { try await mintOriginal(item) }
                        )
                    }
                }
                .listRowBackground(BrandColor.canvas)
                .contextMenu { reportButton(item) }
            }
            if nextCursor != nil {
                loadMoreRow
                    .listRowSeparator(.hidden)
                    .listRowBackground(BrandColor.canvas)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
    }

    /// #317 — the one secondary action a gallery item has.
    ///
    /// `.contextMenu` on both arms rather than a trailing control on one: a
    /// thumbnail has no room for a button, long-press is what a phone user
    /// already reaches for, and using the same modifier in both places means
    /// the photo and the file behave identically.
    @ViewBuilder
    private func reportButton(_ item: GalleryItem) -> some View {
        Button(role: .destructive) {
            reporting = item
        } label: {
            Label(
                AppStrings.translate(appLocale, "thread.reportThisFile"),
                systemImage: "exclamationmark.shield"
            )
        }
    }

    private var loadMoreRow: some View {
        HStack {
            Spacer()
            if loadingMore {
                ProgressView()
            } else {
                Button(AppStrings.translate(appLocale, "thread.loadMore")) {
                    loadMore()
                }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
            Spacer()
        }
        .padding(.vertical, 8)
    }

    private func confirmReport() {
        guard let target = reporting, !reportInFlight else { return }
        reportInFlight = true
        // Same shape as loadMore() right below: a bare Task, mutating state
        // after the await. Matching it rather than inventing a variant keeps
        // this view's concurrency story one story.
        Task {
            do {
                _ = try await repo.reportAttachment(
                    companyId: companyId,
                    attachmentId: target.id
                )
                reporting = nil
                // The point of reporting is that the file leaves everyone's
                // view, so the gallery reloads rather than keeping the thumbnail.
                refreshKey += 1
            } catch {
                reporting = nil
                notify(
                    AppStrings.translate(appLocale, "thread.reportFileFailed")
                )
            }
            reportInFlight = false
        }
    }

    private func loadMore() {
        guard let cursor = nextCursor, !loadingMore else { return }
        loadingMore = true
        Task {
            do {
                let page = try await repo.gallery(
                    companyId: companyId,
                    conversationId: conversationId,
                    cursor: cursor
                )
                nextCursor = page.next_cursor
                if case .ready(let existing) = state {
                    state = .ready(appendPage(existing, page.data) { $0.id })
                }
            } catch {
                notify(error.userMessage)
            }
            loadingMore = false
        }
    }

    private func isVideo(_ item: GalleryItem) -> Bool {
        MediaKind.of(item.content_type) == .video
    }

    private func mediaLabel(_ item: GalleryItem) -> String {
        if let name = item.file_name, !name.isBlank { return name }
        if isGalleryImage(item) { return AppStrings.translate(appLocale, "thread.photo") }
        if isVideo(item) { return AppStrings.translate(appLocale, "thread.videoAttachment") }
        return galleryFileName(item)
    }

    private func mintOriginal(_ item: GalleryItem) async throws -> String {
        try await repo.attachmentUrl(companyId: companyId, attachmentId: item.id, variant: "original").url
    }

    private func open(_ item: GalleryItem) {
        if isGalleryImage(item) || isVideo(item) {
            viewing = item
            return
        }
        guard let url = URL(string: item.url) else {
            notify(AppStrings.translate(appLocale, "thread.fileCantOpen"))
            return
        }
        openURL(url)
    }

    private func notify(_ text: String) {
        noticeText = text
        noticeDismissTask?.cancel()
        noticeDismissTask = Task {
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { noticeText = nil }
        }
    }
}

#Preview("Files list") {
    List {
        ForEach(
            [
                GalleryItem(
                    id: "a",
                    source: "note",
                    kind: "file",
                    file_name: "quote.pdf",
                    content_type: "application/pdf",
                    size_bytes: 48 * 1024,
                    created_at: "2026-07-15T12:00:00Z",
                    url: "https://signed.example/a"
                ),
                GalleryItem(
                    id: "b",
                    source: "mms",
                    kind: "file",
                    file_name: nil,
                    content_type: nil,
                    size_bytes: nil,
                    created_at: "2026-07-14T09:00:00Z",
                    url: "https://signed.example/b"
                ),
            ],
            id: \.id
        ) { item in
            HStack(spacing: 12) {
                Image(systemName: "doc")
                    .foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 1) {
                    Text(galleryFileName(item))
                        .font(.golos(16))
                    Text(gallerySizeLabel(item.size_bytes) ?? "")
                        .font(.golos(12))
                        .foregroundStyle(.secondary)
                }
            }
        }
    }
    .listStyle(.plain)
}
