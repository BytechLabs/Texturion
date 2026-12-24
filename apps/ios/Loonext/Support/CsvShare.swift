import SwiftUI
import UIKit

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

/// The real system share sheet: AirDrop, Messages, Mail and Save to Files, where
/// `fileExporter` could only save.
struct CsvShareSheet: UIViewControllerRepresentable {
    let url: URL
    let onFinish: @MainActor (_ completed: Bool) -> Void

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let controller = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        let onFinish = onFinish
        controller.completionWithItemsHandler = { _, completed, _, _ in
            // UIKit calls this on the main thread.
            MainActor.assumeIsolated { onFinish(completed) }
        }
        return controller
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
