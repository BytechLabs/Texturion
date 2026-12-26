import SwiftUI
import UniformTypeIdentifiers

/// What each upload route takes.
enum DocumentRules: Sendable {
    case transfer
    /// The carrier takes nothing but PDFs for adding texting to a landline.
    case landline

    var contentTypes: [UTType] {
        switch self {
        case .transfer: [.pdf, .png, .jpeg]
        case .landline: [.pdf]
        }
    }

    var maxBytes: Int {
        switch self {
        case .transfer: 10 * 1024 * 1024
        case .landline: 5 * 1024 * 1024
        }
    }
}

/// One tap target that opens the system file importer for a single multipart
/// field (LOA / carrier invoice / bill) and hands back a `DocumentUpload` that
/// fits `accepts` (the server enforces the same), bytes read off the main thread.
struct DocumentPickButton: View {
    let label: String
    /// Says which file it is for, where a form has two buttons that read the same.
    var spokenLabel: String?
    let fieldName: String
    let accepts: DocumentRules
    var disabled: Bool = false
    let onPicked: @MainActor (DocumentUpload) -> Void
    let onError: @MainActor (String) -> Void

    @State private var importing = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        // Both failure sentences are resolved HERE, in `body`, and captured by
        // value — for the same reason `fieldName` is copied into `field` below.
        // The importer's callback runs after this view has been handed off, and
        // the `Task` inside it would otherwise capture `self` to reach `t`.
        let wrongKind = accepts == .landline ? t("settings.docNotPdf") : t("settings.docWrongKind")
        let unreadable = t("settings.docUnreadable")
        return Button(label) { importing = true }
            .buttonStyle(.secondary)
            .controlSize(.small)
            .disabled(disabled)
            .accessibilityLabel(spokenLabel ?? label)
            .fileImporter(
                isPresented: $importing,
                allowedContentTypes: accepts.contentTypes
            ) { result in
                switch result {
                case .success(let url):
                    let field = fieldName
                    let rules = accepts
                    Task {
                        let upload = await Task.detached(priority: .userInitiated) {
                            readDocument(url: url, fieldName: field, accepts: rules)
                        }.value
                        if let upload {
                            onPicked(upload)
                        } else {
                            onError(wrongKind)
                        }
                    }
                case .failure:
                    onError(unreadable)
                }
            }
    }
}

/// Read + validate a picked document. Nil when `accepts` rules it out or the file is empty.
func readDocument(url: URL, fieldName: String, accepts: DocumentRules) -> DocumentUpload? {
    let scoped = url.startAccessingSecurityScopedResource()
    defer {
        if scoped { url.stopAccessingSecurityScopedResource() }
    }
    guard let type = UTType(filenameExtension: url.pathExtension),
          accepts.contentTypes.contains(where: { type.conforms(to: $0) }) else { return nil }
    let mime: String
    let fallbackExtension: String
    if type.conforms(to: .pdf) {
        mime = "application/pdf"
        fallbackExtension = "pdf"
    } else if type.conforms(to: .png) {
        mime = "image/png"
        fallbackExtension = "png"
    } else if type.conforms(to: .jpeg) {
        mime = "image/jpeg"
        fallbackExtension = "jpg"
    } else {
        return nil
    }
    guard let data = try? Data(contentsOf: url), !data.isEmpty, data.count <= accepts.maxBytes else {
        return nil
    }
    let name = url.lastPathComponent
    return DocumentUpload(
        fieldName: fieldName,
        fileName: name.isEmpty ? "\(fieldName).\(fallbackExtension)" : name,
        mimeType: mime,
        bytes: data
    )
}
