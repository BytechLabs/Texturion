import SwiftUI

/// #294, D224: gives the customer a page with the photos of their work.
///
/// One press texts it to them. A task without a conversation has nobody to text, so it
/// gets the link alone, through the phone's own share sheet. Once they were texted,
/// the button's place says so, and sending again is behind the dots with the rest. A text
/// that didn't arrive leaves the button, and says that.
struct ShareJobPhotos: View {
    let task: TaskDetail
    @Bindable var model: TaskDetailModel

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        // The customer's page shows what the crew took, so their own photos alone are nothing to send.
        if task.hasCrewPhotos {
            VStack(alignment: .leading, spacing: 6) {
                if task.photo_share?.text == "failed" { notDelivered }
                HStack(spacing: 4) {
                    if task.photo_share?.text == "sent" {
                        texted
                    } else {
                        Button(action: share) {
                            Label(shareLabel, systemImage: canText ? "paperplane" : "square.and.arrow.up")
                        }
                        .buttonStyle(.secondary)
                    }
                    if canText || task.photo_share != nil { rest }
                }
            }
            .disabled(model.photosWait != nil)
            .padding(.top, 6)
            .sheet(isPresented: isSharing) {
                ShareSheet(item: model.photoLink ?? "") { _ in model.photoLink = nil }
            }
        }
    }

    private var notDelivered: some View {
        Label(text("contactsTasks.jobPhotosNotDelivered"), systemImage: "exclamationmark.triangle")
            .font(.golos(14))
            .foregroundStyle(BrandColor.overdueAmber)
    }

    private var texted: some View {
        Label {
            Text(textedLabel)
                .foregroundStyle(BrandColor.muted600)
        } icon: {
            Image(systemName: "checkmark.circle").foregroundStyle(BrandColor.olive)
        }
        .font(.golos(14))
    }

    private var textedLabel: String {
        guard let name = task.contact?.name, !name.isBlank else { return text("contactsTasks.jobPhotosTexted") }
        return text("contactsTasks.jobPhotosTextedTo", ["name": name])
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
            if canText, task.photo_share?.text == "sent" {
                Button(shareLabel, systemImage: "paperplane") { model.sendPhotos() }
            }
            if canText {
                Button(text("contactsTasks.jobPhotosShare"), systemImage: "square.and.arrow.up") { model.linkPhotos() }
            }
            if task.photo_share != nil {
                Button(text("contactsTasks.jobPhotosTurnOff"), systemImage: "xmark") { model.stopSharingPhotos() }
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.scaled(IconSize.standard, inside: 44))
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
