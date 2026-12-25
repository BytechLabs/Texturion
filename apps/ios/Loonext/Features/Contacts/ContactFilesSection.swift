import SwiftUI

private let contactPhotosPerRow = 3
private let contactPhotoCap = 2 * contactPhotosPerRow

/// #740: the customer's newest photos and files, from every conversation and task
/// they have. The gallery, one press away, holds the rest. The Android twin is
/// `ContactFilesSection.kt`.
@MainActor
struct ContactFilesSection: View {
    let companyId: String
    let contactId: String
    let contactName: String

    private let repo: MessagingRepository

    @State private var state: LoadState<Page<GalleryItem>> = .loading
    @State private var refreshKey = 0
    @State private var viewing: GalleryItem?
    @State private var reporting: GalleryItem?
    @State private var galleryOpen = false

    @Environment(\.appLocale) private var appLocale

    init(graph: AppGraph, companyId: String, contactId: String, contactName: String) {
        self.companyId = companyId
        self.contactId = contactId
        self.contactName = contactName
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
        // Signed URLs expire, so every visit reads a fresh page rather than a cache.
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
            HStack {
                Spacer()
                ProgressView().controlSize(.small)
                Spacer()
            }
            .padding(.vertical, 12)
        case .failed(let message):
            LoadError(message: message, variant: .inline) { refreshKey += 1 }
                .padding(.horizontal, 6)
        case .ready(let page):
            if page.data.isEmpty {
                empty
            } else {
                newest(page)
            }
        }
    }

    private var empty: some View {
        EmptyState(
            title: AppStrings.translate(appLocale, "contactsTasks.noFilesYet"),
            description: AppStrings.translate(appLocale, "contactsTasks.noFilesYetDetail"),
            systemImage: "photo.on.rectangle",
            size: .panel
        )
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
        PaperCard {
            ForEach(files, id: \.id) { item in
                fileRow(item)
                if item.id != files.last?.id {
                    RowDivider()
                }
            }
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
        .padding(.horizontal, 15)
        .frame(minHeight: 48)
    }

    private func load() async {
        do {
            state = .ready(try await repo.gallery(companyId: companyId, scope: .contact(contactId)))
        } catch {
            if case .ready = state {
                // Keep the stale list on a quiet refetch failure.
            } else {
                state = .failed(error.userMessage)
            }
        }
    }
}
