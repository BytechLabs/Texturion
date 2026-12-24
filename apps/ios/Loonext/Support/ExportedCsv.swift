import Foundation

/// One finished export, written to disk for the share sheet.
struct ExportedCsv: Identifiable {
    let id = UUID()
    let url: URL

    /// The file gets a folder of its own, so the share sheet offers it under `name`.
    init(_ text: String, name: String) throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        url = folder.appendingPathComponent(name)
        try csvExportData(text).write(to: url)
    }
}
