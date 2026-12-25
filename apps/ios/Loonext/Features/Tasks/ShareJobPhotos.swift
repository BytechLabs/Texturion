import SwiftUI

/// #294, D222: gives the customer a page with the photos of their work.
///
/// One press texts it to them. A task without a conversation has nobody to text, so it
/// gets the link alone, through the phone's own share sheet. The rest is behind the dots.
/// While a link is live the task says so, and the dots can turn it off.
struct ShareJobPhotos: View {
    let task: TaskDetail
    @Bindable var model: TaskDetailModel

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        // The customer's page shows what the crew took, so their own photos alone are nothing to send.
        if task.hasCrewPhotos {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 4) {
                    Button(action: share) {
                        Label(shareLabel, systemImage: canText ? "paperplane" : "square.and.arrow.up")
                    }
                    .buttonStyle(.secondary)
                    if canText || task.photo_share != nil { rest }
                }
                if let live = task.photo_share {
                    Text(text(
                        "contactsTasks.jobPhotosExpiry",
                        ["when": TimestampFormat.calendarDate(live.expires_at, locale: appLocale)]
                    ))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
                }
            }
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

    private var canText: Bool { task.conversation_id != nil }

    private func share() {
        if canText { model.sendPhotos() } else { model.linkPhotos() }
    }

    private var rest: some View {
        Menu {
            if canText {
                Button(text("contactsTasks.jobPhotosShare"), systemImage: "square.and.arrow.up") { model.linkPhotos() }
            }
            if task.photo_share != nil {
                Button(text("contactsTasks.jobPhotosTurnOff"), systemImage: "xmark") { model.stopSharingPhotos() }
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(text("contactsTasks.jobPhotosMore"))
    }

    private var shareLabel: String {
        if !canText { return text("contactsTasks.jobPhotosShare") }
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
