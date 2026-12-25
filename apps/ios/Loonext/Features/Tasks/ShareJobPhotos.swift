import SwiftUI

/// #294, D222: gives the customer a page with the photos of their work.
///
/// One press texts it to them. A task without a conversation has nobody to text, so it
/// gets the link alone, through the phone's own share sheet. While a link is live, every
/// visit to the task says so and can turn it off.
struct ShareJobPhotos: View {
    let task: TaskDetail
    @Bindable var model: TaskDetailModel

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        // The customer's page shows what the crew took, so their own photos alone are nothing to send.
        if task.hasCrewPhotos {
            VStack(alignment: .leading, spacing: 8) {
                WrappingRows(spacing: 8) {
                    if task.conversation_id != nil {
                        Button { model.sendPhotos() } label: {
                            Label(sendLabel, systemImage: "paperplane")
                        }
                    }
                    Button { model.linkPhotos() } label: {
                        Label(text("contactsTasks.jobPhotosShare"), systemImage: "square.and.arrow.up")
                    }
                }
                if let live = task.photo_share {
                    WrappingRows(spacing: 8) {
                        Text(text(
                            "contactsTasks.jobPhotosExpiry",
                            ["when": TimestampFormat.calendarDate(live.expires_at, locale: appLocale)]
                        ))
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                        Button { model.stopSharingPhotos() } label: {
                            Text(text("contactsTasks.jobPhotosTurnOff"))
                        }
                    }
                }
            }
            .buttonStyle(.secondary)
            .disabled(model.photosWait != nil)
            .padding(.top, 6)
            .sheet(isPresented: isSharing) {
                ShareSheet(item: model.photoLink ?? "") { _ in model.photoLink = nil }
            }
        }
    }

    private var isSharing: Binding<Bool> {
        Binding(get: { model.photoLink != nil }, set: { if !$0 { model.photoLink = nil } })
    }

    private var sendLabel: String {
        if model.photosWait == .sending { return text("contactsTasks.jobPhotosSending") }
        guard let name = task.contact?.name, !name.isBlank else {
            return text("contactsTasks.jobPhotosSendToCustomer")
        }
        return text("contactsTasks.jobPhotosSendTo", ["name": name])
    }

    private func text(_ key: String, _ values: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, values)
    }
}

extension TaskDetail {
    var hasCrewPhotos: Bool {
        attachments.contains { $0.kind == "image" && $0.source == "note" }
    }
}
