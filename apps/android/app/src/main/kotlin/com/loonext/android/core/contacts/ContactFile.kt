package com.loonext.android.core.contacts

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException

/**
 * How the bytes of a contacts file become text and lines: the copy of
 * `packages/shared/src/contact-files.ts`, which says why. The server refuses an import whose
 * declared columns or properties are not the ones it reads itself.
 * `packages/shared/vectors/contact-files.json` holds the cases both run.
 */
object ContactFile {
    /** Bytes 80 to 9F in Windows-1252. The other bytes are the same as in Unicode. */
    private const val WINDOWS_1252 =
        "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ"

    /** The file as text, without a byte-order mark: UTF-8, or else Windows-1252, as Excel saves it. */
    fun text(bytes: ByteArray): String {
        val text = try {
            // Unlike String(bytes), this refuses what is not UTF-8.
            Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString()
        } catch (_: CharacterCodingException) {
            // Other accented letters that did arrive make it UTF-8 with a damaged spot.
            String(bytes, Charsets.UTF_8).takeIf { read -> read.any { it > '\u007F' && it != '\uFFFD' } }
                ?: windowsText(bytes)
        }
        return text.removePrefix("\uFEFF")
    }

    private fun windowsText(bytes: ByteArray): String {
        val text = CharArray(bytes.size) { index ->
            val byte = bytes[index].toInt() and 0xFF
            if (byte in 0x80..0x9F) WINDOWS_1252[byte - 0x80] else byte.toChar()
        }
        return String(text)
    }

    /** What separates the columns: whichever of the three the heading row uses most, outside quotes. */
    fun delimiter(text: String): Char {
        // The first of these wins a tie: a heading may hold a comma, but not a tab.
        val counts = linkedMapOf('\t' to 0, ',' to 0, ';' to 0)
        var quoted = false
        var started = false
        for (char in text) {
            if (char == '"') {
                quoted = !quoted
                started = true
            } else if (!quoted) {
                val count = counts[char]
                if (count != null) {
                    counts[char] = count + 1
                } else if (char != '\n' && char != '\r') {
                    started = started || !char.isWhitespace()
                } else if (started) {
                    break
                }
            }
        }
        return counts.maxBy { it.value }.takeIf { it.value > 0 }?.key ?: ','
    }

    /**
     * The lines of a vCard, with the ones that were cut in two joined again. A line starting with a
     * space or tab continues the one before it. In a quoted-printable value, which is how Android
     * writes accented letters in a vCard 2.1, a line ending in `=` continues on the next.
     */
    fun vcardLines(text: String): List<String> {
        val lines = mutableListOf<StringBuilder>()
        var encoded = false
        var open = false
        for (raw in text.replace("\r\n", "\n").replace('\r', '\n').split('\n')) {
            val folded = raw.startsWith(' ') || raw.startsWith('\t')
            val before = if (folded || (open && !isDelimiter(raw.trim()))) lines.lastOrNull() else null
            if (before == null) encoded = isQuotedPrintable(raw)
            // After an `=` the space belongs to the value.
            val piece = if (before != null && !open) raw.substring(1) else raw
            open = encoded && piece.endsWith('=')
            val kept = if (open) piece.dropLast(1) else piece
            if (before != null) before.append(kept) else lines += StringBuilder(kept)
        }
        return lines.map { it.toString() }
    }

    /**
     * A line's value in ordinary letters. What was encoded comes back in the escaped form the rest
     * of a vCard uses, so an encoded `;` is not taken for the end of a part.
     */
    fun vcardValue(line: String, value: String): String {
        if (!isQuotedPrintable(line)) return value
        return CODES.replace(value) { codes ->
            val bytes = codes.value.substring(1).split('=').map { it.toInt(16).toByte() }.toByteArray()
            val read = text(bytes).replace("\u0000", "").replace(LINE_BREAK) { "\\n" }
            ESCAPE_OR_SEMICOLON.replace(read) { if (it.value == ";") "\\;" else it.value }
        }
    }

    private fun isDelimiter(line: String): Boolean =
        line.equals("BEGIN:VCARD", ignoreCase = true) || line.equals("END:VCARD", ignoreCase = true)

    private fun isQuotedPrintable(line: String): Boolean =
        line.substringBefore(':', "").split(';').drop(1).any { parameter ->
            val said = parameter.trim().uppercase()
            said == "QUOTED-PRINTABLE" || said == "ENCODING=QUOTED-PRINTABLE"
        }

    private val CODES = Regex("(?:=[0-9A-Fa-f]{2})+")
    private val LINE_BREAK = Regex("\r\n?|\n")
    private val ESCAPE_OR_SEMICOLON = Regex("""\\.|;""")
}
