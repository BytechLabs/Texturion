import SwiftUI

/// The photos and files on a task, by the visit they came in on.
struct TaskFilesSection: View {
    let task: TaskDetail
    let mutations: TaskMutations
    let companyId: String
    let nameOf: (String?) -> String?
    let onError: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            TaskSectionTitle(text: AppStrings.translate(appLocale, "contactsTasks.files"))
            ForEach(groupJobPhotos(task.attachments)) { group in
                PhotoGroupHeader(
                    phase: group.workPhase,
                    at: group.at,
                    addedByUserId: group.addedByUserId,
                    fromCustomer: group.noteId == nil,
                    nameOf: nameOf
                )
                TaskFileRow(files: group.items, mutations: mutations, companyId: companyId, onError: onError)
                    .padding(.bottom, 6)
            }
            if task.allowed_actions?.contains("share_photos") == true {
                ShareJobPhotos(
                    taskId: task.id,
                    photoCount: task.attachments.filter { $0.kind == "image" }.count,
                    mutations: mutations,
                    companyId: companyId,
                    onError: onError
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Files side by side, scrolling sideways when there are many.
struct TaskFileRow: View {
    let files: [TaskAttachmentItem]
    let mutations: TaskMutations
    let companyId: String
    let onError: @MainActor (String) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(files, id: \.id) { file in
                    TaskFileCell(item: file, mutations: mutations, companyId: companyId, onError: onError)
                }
            }
        }
    }
}

/// One file. Its address only works for a short time, so it is asked for each time it's shown or opened.
@MainActor
struct TaskFileCell: View {
    let item: TaskAttachmentItem
    let mutations: TaskMutations
    let companyId: String
    let onError: @MainActor (String) -> Void

    @State private var url: URL?
    @State private var failed = false
    @Environment(\.openURL) private var openURL
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button(action: open) {
            if item.kind == "image" {
                photo
            } else {
                file
            }
        }
        .buttonStyle(.plain)
    }

    private var photo: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 12)
                .fill(BrandColor.inset)
            if let url {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .success(let image):
                        image.resizable().scaledToFill()
                    case .failure:
                        couldNotLoad
                    default:
                        ProgressView()
                    }
                }
            } else if failed {
                couldNotLoad
            }
        }
        .frame(width: 96, height: 96)
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .contentShape(Rectangle())
        .task(id: item.id) {
            do {
                url = try await address(variant: "preview")
            } catch {
                failed = !(error is CancellationError)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.file_name ?? AppStrings.translate(appLocale, "contactsTasks.photo"))
    }

    private var couldNotLoad: some View {
        Text(AppStrings.translate(appLocale, "contactsTasks.couldntLoad"))
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
            .padding(4)
    }

    private var file: some View {
        HStack(spacing: 8) {
            Image(systemName: "doc")
                .foregroundStyle(BrandColor.muted600)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.file_name ?? AppStrings.translate(appLocale, "contactsTasks.file"))
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(1)
                Text(formatBytes(item.size_bytes))
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
            }
        }
        .padding(10)
        .frame(width: TypeScale.scaledValue(for: 180), alignment: .leading)
        .frame(minHeight: 44)
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 12))
        .contentShape(Rectangle())
    }

    private func address(variant: String) async throws -> URL? {
        let minted = try await mutations.attachmentUrl(companyId: companyId, attachmentId: item.id, variant: variant)
        return URL(string: minted.url)
    }

    /// The address on screen may have run out, so opening asks for a new one.
    private func open() {
        Task {
            do {
                if let fresh = try await address(variant: "original") { openURL(fresh) }
            } catch {
                onError(error.userMessage)
            }
        }
    }
}
