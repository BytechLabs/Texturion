import Foundation

/// How the bytes of a contacts file become text and lines: the copy of
/// `packages/shared/src/contact-files.ts`, which says why. The server refuses an import whose
/// declared columns or properties are not the ones it reads itself.
/// `packages/shared/vectors/contact-files.json` holds the cases both run.
enum ContactFile {
    /// Bytes 80 to 9F in Windows-1252. The other bytes are the same as in Unicode.
    private static let windows1252 = Array(
        "€\u{81}‚ƒ„…†‡ˆ‰Š‹Œ\u{8D}Ž\u{8F}\u{90}‘’“”•–—˜™š›œ\u{9D}žŸ".unicodeScalars
    )

    /// The file as text, without a byte-order mark: UTF-8, or else Windows-1252, as Excel saves it.
    static func text(_ bytes: Data) -> String {
        var scalars = (utf8(bytes) ?? windowsText(bytes)).unicodeScalars
        if scalars.first?.value == 0xFEFF { scalars.removeFirst() }
        return String(scalars)
    }

    private static func utf8(_ bytes: Data) -> String? {
        // Unlike String(decoding:as:), this refuses what is not UTF-8.
        if let text = String(data: bytes, encoding: .utf8) { return text }
        // Other accented letters that did arrive make it UTF-8 with a damaged spot.
        let damaged = String(decoding: bytes, as: UTF8.self)
        return damaged.unicodeScalars.contains { $0.value > 0x7F && $0.value != 0xFFFD } ? damaged : nil
    }

    private static func windowsText(_ bytes: Data) -> String {
        var scalars = String.UnicodeScalarView()
        for byte in bytes {
            scalars.append(0x80 ... 0x9F ~= byte ? windows1252[Int(byte) - 0x80] : Unicode.Scalar(byte))
        }
        return String(scalars)
    }

    /// What separates the columns: whichever of the three the heading row uses most, outside quotes.
    static func delimiter(_ text: String) -> Unicode.Scalar {
        // The first of these wins a tie: a heading may hold a comma, but not a tab.
        let choices: [Unicode.Scalar] = ["\t", ",", ";"]
        var counts = [0, 0, 0]
        var quoted = false
        var started = false
        for scalar in text.unicodeScalars {
            if scalar == "\"" {
                quoted.toggle()
                started = true
            } else if quoted {
                continue
            } else if let choice = choices.firstIndex(of: scalar) {
                counts[choice] += 1
            } else if scalar != "\n", scalar != "\r" {
                started = started || !scalar.properties.isWhitespace
            } else if started {
                break
            }
        }
        let most = counts.max() ?? 0
        return most > 0 ? choices[counts.firstIndex(of: most) ?? 1] : ","
    }

    /// The lines of a vCard, with the ones that were cut in two joined again. A line starting with a
    /// space or tab continues the one before it. In a quoted-printable value, which is how Android
    /// writes accented letters in a vCard 2.1, a line ending in `=` continues on the next.
    static func vcardLines(_ text: String) -> [String] {
        let normalized = text
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
        var lines: [String] = []
        var encoded = false
        var open = false
        for raw in normalized.components(separatedBy: "\n") {
            let folded = raw.hasPrefix(" ") || raw.hasPrefix("\t")
            let continues = !lines.isEmpty && (folded || (open && !isDelimiter(raw)))
            if !continues { encoded = isQuotedPrintable(raw) }
            // After an `=` the space belongs to the value.
            var piece = continues && !open ? String(raw.dropFirst()) : raw
            open = encoded && piece.hasSuffix("=")
            if open { piece.removeLast() }
            if continues {
                lines[lines.count - 1] += piece
            } else {
                lines.append(piece)
            }
        }
        return lines
    }

    /// A line's value in ordinary letters. What was encoded comes back in the escaped form the rest
    /// of a vCard uses, so an encoded `;` is not taken for the end of a part.
    static func vcardValue(_ line: String, _ value: String) -> String {
        guard isQuotedPrintable(line) else { return value }
        let source = Array(value.utf8)
        var read = ""
        var plain: [UInt8] = []
        var index = 0
        while index < source.count {
            var codes = Data()
            while let byte = code(source, at: index) {
                codes.append(byte)
                index += 3
            }
            if codes.isEmpty {
                plain.append(source[index])
                index += 1
            } else {
                read += String(decoding: plain, as: UTF8.self) + escaped(text(codes))
                plain.removeAll()
            }
        }
        return read + String(decoding: plain, as: UTF8.self)
    }

    /// The byte that `=C3` stands for, or nil when there is no code at `index`.
    private static func code(_ source: [UInt8], at index: Int) -> UInt8? {
        guard index + 2 < source.count, source[index] == UInt8(ascii: "="),
              let high = Character(Unicode.Scalar(source[index + 1])).hexDigitValue,
              let low = Character(Unicode.Scalar(source[index + 2])).hexDigitValue
        else { return nil }
        return UInt8(high * 16 + low)
    }

    private static func escaped(_ text: String) -> String {
        let oneLine = text
            .replacingOccurrences(of: "\0", with: "")
            .replacingOccurrences(of: "\r\n", with: "\\n")
            .replacingOccurrences(of: "\r", with: "\\n")
            .replacingOccurrences(of: "\n", with: "\\n")
        var escaped = ""
        var afterBackslash = false
        for char in oneLine {
            if char == ";", !afterBackslash { escaped += "\\" }
            escaped.append(char)
            afterBackslash = char == "\\" && !afterBackslash
        }
        return escaped
    }

    private static func isDelimiter(_ line: String) -> Bool {
        let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
        return VCardProperties.isBoundary(trimmed, "BEGIN") || VCardProperties.isBoundary(trimmed, "END")
    }

    private static func isQuotedPrintable(_ line: String) -> Bool {
        guard let colon = line.firstIndex(of: ":") else { return false }
        return line[..<colon].split(separator: ";", omittingEmptySubsequences: false).dropFirst().contains {
            let said = $0.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
            return said == "QUOTED-PRINTABLE" || said == "ENCODING=QUOTED-PRINTABLE"
        }
    }
}
