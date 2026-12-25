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

/// Whose photos and files: one conversation's, or everything a customer has.
struct GalleryScope: Hashable, Sendable {
    let owner: String
    let id: String

    static func conversation(_ id: String) -> GalleryScope {
        GalleryScope(owner: "conversations", id: id)
    }

    static func contact(_ id: String) -> GalleryScope {
        GalleryScope(owner: "contacts", id: id)
    }
}

func isGalleryVideo(_ item: GalleryItem) -> Bool {
    MediaKind.of(item.content_type) == .video
}

/// What an item is called: its file name, or what it is when a text gave it none.
func galleryItemLabel(_ item: GalleryItem, _ locale: String?) -> String {
    if let name = item.file_name, !name.isBlank { return name }
    if isGalleryImage(item) { return AppStrings.translate(locale, "thread.photo") }
    if isGalleryVideo(item) { return AppStrings.translate(locale, "thread.videoAttachment") }
    return AppStrings.translate(locale, "thread.fileAttachment")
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

/// "Photos & files": the gallery of a conversation, or of everything a customer
/// has. MMS photos + note/task files in one newest-first stream, split by an
/// Images | Files toggle. Every visit refetches, which is the per-view
/// signed-URL mint (item URLs are short-lived by design and never cached). Items open externally via the system opener.
@MainActor
struct AttachmentsGalleryView: View {
    let repo: MessagingRepository
    let companyId: String
    let galleryScope: GalleryScope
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
    @State private var reporting: GalleryItem?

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
        .galleryItems(
            repo: repo,
            companyId: companyId,
            viewing: $viewing,
            reporting: $reporting,
            onReported: { refreshKey += 1 },
            onNotice: { notify($0) }
        )
        .task(id: "\(galleryScope.id)|\(refreshKey)") {
            if case .ready = state {} else { state = .loading }
            do {
                let page = try await repo.gallery(
                    companyId: companyId,
                    scope: galleryScope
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
                AppStrings.translate(appLocale, "common.back")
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
                    GalleryPhotoTile(item: item, onOpen: { viewing = item }, onReport: { reporting = item })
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
                GalleryFileRow(
                    item: item,
                    repo: repo,
                    companyId: companyId,
                    onView: { viewing = item },
                    onReport: { reporting = item },
                    onNotice: { notify($0) }
                )
                .listRowBackground(BrandColor.canvas)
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

    private func loadMore() {
        guard let cursor = nextCursor, !loadingMore else { return }
        loadingMore = true
        Task {
            do {
                let page = try await repo.gallery(
                    companyId: companyId,
                    scope: galleryScope,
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

    private func notify(_ text: String) {
        noticeText = text
        noticeDismissTask?.cancel()
        noticeDismissTask = Task {
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { noticeText = nil }
        }
    }
}

// MARK: - One item, wherever it is listed

/// One photo, square. A tap opens it, a long press offers to report it.
@MainActor
struct GalleryPhotoTile: View {
    let item: GalleryItem
    let onOpen: @MainActor () -> Void
    let onReport: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button(action: onOpen) {
            BrandColor.avatarTint
                .overlay(picture)
                .aspectRatio(1, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(galleryItemLabel(item, appLocale))
        .contextMenu { GalleryReportButton(onReport: onReport) }
    }

    private var picture: some View {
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
    }
}

/// One file or video: what it is, how big, when, and a way to save it.
@MainActor
struct GalleryFileRow: View {
    let item: GalleryItem
    let repo: MessagingRepository
    let companyId: String
    /// Plays a video. A file opens in whatever app handles it.
    let onView: @MainActor () -> Void
    let onReport: @MainActor () -> Void
    let onNotice: @MainActor (String) -> Void

    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(spacing: 0) {
            Button {
                open()
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: isGalleryVideo(item) ? "play" : "doc")
                        .foregroundStyle(BrandColor.muted500)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(galleryItemLabel(item, appLocale))
                            .font(.golos(13.5, weight: .semibold))
                            .foregroundStyle(BrandColor.ink)
                            .lineLimit(1)
                        sizeAndTime
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if !isGalleryVideo(item) {
                AttachmentSaveButton(
                    fileName: item.file_name ?? attachmentFileName(item.content_type ?? ""),
                    mintOriginal: {
                        try await repo.attachmentUrl(
                            companyId: companyId, attachmentId: item.id, variant: "original"
                        ).url
                    }
                )
            }
        }
        .contextMenu { GalleryReportButton(onReport: onReport) }
    }

    private var sizeAndTime: some View {
        let meta = timedText(locale: appLocale) { time in
            [gallerySizeLabel(item.size_bytes), time(item.created_at)]
                .compactMap { $0 }
                .filter { !$0.isEmpty }
                .joined(separator: ", ")
        }
        return Text(meta.visible)
            .spokenAs(meta)
            .font(.golos(11))
            .foregroundStyle(BrandColor.muted500)
    }

    private func open() {
        if isGalleryVideo(item) {
            onView()
            return
        }
        guard let url = URL(string: item.url) else {
            onNotice(AppStrings.translate(appLocale, "thread.fileCantOpen"))
            return
        }
        openURL(url)
    }
}

/// #317: the one secondary action a gallery item has. A thumbnail has no room for
/// a button and long-press is what a phone user already reaches for, so the photo
/// and the file behave identically.
private struct GalleryReportButton: View {
    let onReport: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button(role: .destructive, action: onReport) {
            Label(
                AppStrings.translate(appLocale, "thread.reportThisFile"),
                systemImage: "exclamationmark.shield"
            )
        }
    }
}

/// The viewer and the report question behind a list of gallery items.
private struct GalleryItemsModifier: ViewModifier {
    let repo: MessagingRepository
    let companyId: String
    @Binding var viewing: GalleryItem?
    @Binding var reporting: GalleryItem?
    let onReported: @MainActor () -> Void
    let onNotice: @MainActor (String) -> Void

    @State private var reportInFlight = false
    @Environment(\.appLocale) private var appLocale

    func body(content: Content) -> some View {
        content
            .fullScreenCover(isPresented: Binding(
                get: { viewing != nil }, set: { if !$0 { viewing = nil } }
            )) {
                if let item = viewing { viewer(item) }
            }
            // #317: reporting affects EVERYONE, so it asks first.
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
                        ["name": galleryItemLabel(file, appLocale)]
                    )
                },
                confirmLabel: AppStrings.translate(appLocale, "thread.reportFile")
            ) { file in
                report(file)
            }
    }

    private func viewer(_ item: GalleryItem) -> some View {
        AttachmentViewer(
            label: galleryItemLabel(item, appLocale),
            contentType: item.content_type ?? "image/jpeg",
            fileName: item.file_name,
            preview: isGalleryImage(item) ? URL(string: item.url) : nil,
            mintOriginal: {
                try await repo.attachmentUrl(
                    companyId: companyId, attachmentId: item.id, variant: "original"
                ).url
            }
        )
    }

    private func report(_ item: GalleryItem) {
        guard !reportInFlight else { return }
        reportInFlight = true
        Task {
            do {
                _ = try await repo.reportAttachment(companyId: companyId, attachmentId: item.id)
                // The point of reporting is that the file leaves everyone's
                // view, so the list reloads rather than keeping the thumbnail.
                onReported()
            } catch {
                onNotice(AppStrings.translate(appLocale, "thread.reportFileFailed"))
            }
            reportInFlight = false
        }
    }
}

extension View {
    /// Opens and reports the gallery items this view lists.
    func galleryItems(
        repo: MessagingRepository,
        companyId: String,
        viewing: Binding<GalleryItem?>,
        reporting: Binding<GalleryItem?>,
        onReported: @escaping @MainActor () -> Void,
        onNotice: @escaping @MainActor (String) -> Void
    ) -> some View {
        modifier(
            GalleryItemsModifier(
                repo: repo,
                companyId: companyId,
                viewing: viewing,
                reporting: reporting,
                onReported: onReported,
                onNotice: onNotice
            )
        )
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
                    Text(galleryItemLabel(item, nil))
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
