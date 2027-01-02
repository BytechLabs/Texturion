import CoreImage
import SwiftUI
import UIKit

/// D367: the QR code people scan to text one of this workspace's numbers.
@MainActor
struct TextCodeRow: View {
    let company: CompanyView
    /// The ones that work, oldest first.
    let numbers: [PhoneNumberSummary]

    @Environment(\.appLocale) private var appLocale

    @State private var isOpen = false
    @State private var chosen: String?

    private var number: PhoneNumberSummary? { numbers.first { $0.id == chosen } ?? numbers.first }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsRowAnchor(anchor: "text-code") {
            ItemRow(title: t("settings.textCodeTitle"), onOpen: { isOpen = true })
        }
        .sheet(isPresented: $isOpen) {
            SettingSheet(title: t("settings.textCodeTitle"), message: t("settings.textCodeHint")) {
                if let number, let e164 = number.number_e164 {
                    if numbers.count > 1 {
                        SelectField(
                            options: numbers.map {
                                SelectOption($0.id, title: formatPhone($0.number_e164), copyValue: $0.number_e164)
                            },
                            selected: number.id,
                            label: t("settings.textCodeNumber"),
                            fillsWidth: true,
                            onSelect: { chosen = $0 }
                        )
                        .padding(.bottom, 16)
                    }
                    // Its customers read it, so it speaks the language of the business.
                    TextCodePicture(
                        e164: e164, words: AppStrings.translate(company.locale, "settings.textCodeWords")
                    )
                    .id(e164)
                }
            }
        }
    }
}

/// The picture itself, so what is shared is what was seen.
struct TextCodePicture: View {
    let e164: String
    let words: String

    @Environment(\.appLocale) private var appLocale

    @State private var drawn: (picture: UIImage, file: URL)?

    private var label: String { formatPhone(e164) }

    var body: some View {
        VStack(spacing: 16) {
            if let drawn {
                Image(uiImage: drawn.picture)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: 360)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .accessibilityLabel(
                        AppStrings.translate(appLocale, "settings.textCodeAlt", ["number": label])
                    )
                ShareLink(item: drawn.file) {
                    Text(AppStrings.translate(appLocale, "settings.textCodeShare"))
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.filled)
            }
        }
        .frame(maxWidth: .infinity)
        .task {
            guard let picture = drawTextCode(e164: e164, words: words, label: label) else { return }
            let file = FileManager.default.temporaryDirectory
                .appendingPathComponent("qr-code-\(e164.dropFirst(2)).png")
            guard (try? picture.pngData()?.write(to: file, options: .atomic)) != nil else { return }
            drawn = (picture, file)
        }
    }
}

/// What to do, the code, and the number for whoever would rather type it. Black on white, for paper.
@MainActor
func drawTextCode(e164: String, words: String, label: String) -> UIImage? {
    guard let code = textCode(e164) else { return nil }
    let square: CGFloat = 36
    let margin = 4 * square
    let wordsHeight: CGFloat = 150
    // The system leaves one light square around the 25 of the code.
    let inside = CGFloat(code.width - 2) * square
    let size = CGSize(width: inside + 2 * margin, height: inside + 2 * (margin + wordsHeight))
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    return UIGraphicsImageRenderer(size: size, format: format).image { context in
        UIColor.white.setFill()
        context.fill(CGRect(origin: .zero, size: size))
        // Without this the edges of the squares turn grey.
        context.cgContext.interpolationQuality = .none
        UIImage(cgImage: code).draw(in: CGRect(
            x: margin - square, y: margin + wordsHeight - square, width: inside + 2 * square, height: inside + 2 * square
        ))
        for (line, middle) in [(words, margin), (label, size.height - margin)] {
            let wanted = NSAttributedString(string: line, attributes: [.font: UIFont.golos(88, weight: 600)])
            // French needs smaller letters, never squeezed ones.
            let fits = min(88, 88 * inside / wanted.size().width)
            let text = NSAttributedString(
                string: line,
                attributes: [.font: UIFont.golos(fits, weight: 600), .foregroundColor: UIColor.black]
            )
            let room = text.size()
            text.draw(at: CGPoint(x: (size.width - room.width) / 2, y: middle - room.height / 2))
        }
    }
}

/// The level "Q" still reads with a quarter of it dirty or torn, as on the website and Android.
private func textCode(_ e164: String) -> CGImage? {
    guard let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
    filter.setValue(Data("sms:\(e164)".utf8), forKey: "inputMessage")
    filter.setValue("Q", forKey: "inputCorrectionLevel")
    guard let code = filter.outputImage else { return nil }
    return CIContext().createCGImage(code, from: code.extent)
}
