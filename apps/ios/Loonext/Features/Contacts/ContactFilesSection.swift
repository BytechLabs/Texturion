import SwiftUI

private let contactPhotosPerRow = 3
private let contactPhotoCap = 2 * contactPhotosPerRow

/// The customer's newest photos and files, from every conversation and task they have, behind
/// one line. The gallery, one press away, holds the rest.
struct ContactFilesSection: View {
    let companyId: String
    let contactId: String
    let contactName: String
    @Binding var isOpen: Bool
    let onReady: @MainActor () -> Void

    private let repo: MessagingRepository

    @State private var state: LoadState<Page<GalleryItem>> = .loading
    @State private var refreshKey = 0
    @State private var viewing: GalleryItem?
    @State private var reporting: GalleryItem?
    @State private var galleryOpen = false

    @Environment(\.appLocale) private var appLocale

    init(
        graph: AppGraph, companyId: String, contactId: String, contactName: String,
        isOpen: Binding<Bool>, onReady: @escaping @MainActor () -> Void
    ) {
        self.companyId = companyId
        self.contactId = contactId
        self.contactName = contactName
        _isOpen = isOpen
        self.onReady = onReady
        repo = MessagingRepository(api: graph.api)
    }

    var body: some View {
        // The gallery covers the outer view and an opened photo the inner one: one
        // view can hold only one of them.
        VStack(spacing: 0) {
            content
                .galleryItems(
                    repo: repo,
                    companyId: companyId,
                    viewing: $viewing,
                    reporting: $reporting,
                    onReported: { refreshKey += 1 },
                    onNotice: { AppRouter.shared.say($0) }
                )
        }
        .frame(maxWidth: .infinity)
        // Signed URLs expire, so opening it reads a fresh page.
        .onChange(of: isOpen) { if isOpen { refreshKey += 1 } }
        .task(id: "\(contactId)|\(refreshKey)") { await load() }
        .fullScreenCover(isPresented: $galleryOpen, onDismiss: { refreshKey += 1 }) {
            AttachmentsGalleryView(
                repo: repo,
                companyId: companyId,
                galleryScope: .contact(contactId),
                contactName: contactName,
                onBack: { galleryOpen = false }
            )
        }
    }

    @ViewBuilder
    private var content: some View {
        switch state {
        case .loading:
            // Nothing yet says there is anything to open.
            EmptyView()
        case .failed(let message):
            fold { LoadError(message: message, variant: .inline) { refreshKey += 1 } }
        case .ready(let page):
            if !page.data.isEmpty { fold { newest(page) } }
        }
    }

    private func fold(@ViewBuilder _ list: @escaping () -> some View) -> some View {
        ContactFold(title: AppStrings.translate(appLocale, "thread.photosAndFiles"), isOpen: $isOpen, content: list)
    }

    private func newest(_ page: Page<GalleryItem>) -> some View {
        let photos = Array(galleryItemsFor(.images, page.data).prefix(contactPhotoCap))
        let files = cappedContactRows(galleryItemsFor(.files, page.data), showAll: false)
        let more = page.next_cursor != nil || photos.count + files.count < page.data.count
        return VStack(alignment: .leading, spacing: 12) {
            if !photos.isEmpty { photoGrid(photos) }
            if !files.isEmpty { fileList(files) }
            if more {
                Button(AppStrings.translate(appLocale, "contactsTasks.seeAllFiles")) {
                    galleryOpen = true
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
                .frame(minHeight: 44)
            }
        }
    }

    private func photoGrid(_ photos: [GalleryItem]) -> some View {
        LazyVGrid(
            columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: contactPhotosPerRow),
            spacing: 4
        ) {
            ForEach(photos, id: \.id) { item in
                GalleryPhotoTile(item: item, onOpen: { viewing = item }, onReport: { reporting = item })
            }
        }
    }

    private func fileList(_ files: [GalleryItem]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(files, id: \.id) { fileRow($0) }
        }
    }

    private func fileRow(_ item: GalleryItem) -> some View {
        GalleryFileRow(
            item: item,
            repo: repo,
            companyId: companyId,
            onView: { viewing = item },
            onReport: { reporting = item },
            onNotice: { AppRouter.shared.say($0) }
        )
        .frame(minHeight: 48)
    }

    private func load() async {
        do {
            let page = try await repo.gallery(companyId: companyId, scope: .contact(contactId))
            var isFirst = true
            if case .ready = state { isFirst = false }
            state = .ready(page)
            if isFirst { onReady() }
        } catch {
            if case .ready = state {
                // Keep the stale list on a quiet refetch failure.
            } else {
                state = .failed(error.userMessage)
            }
        }
    }
}
