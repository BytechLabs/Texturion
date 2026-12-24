import SwiftUI
import UIKit

/// The system share sheet, for a file or a message: AirDrop, Messages, Mail and
/// Save to Files. `ShareLink` opens the same sheet but can't say whether anything
/// was shared.
struct ShareSheet: UIViewControllerRepresentable {
    let item: Any
    let onFinish: @MainActor (_ completed: Bool) -> Void

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let controller = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        let onFinish = onFinish
        controller.completionWithItemsHandler = { _, completed, _, _ in
            // UIKit calls this on the main thread.
            MainActor.assumeIsolated { onFinish(completed) }
        }
        return controller
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
