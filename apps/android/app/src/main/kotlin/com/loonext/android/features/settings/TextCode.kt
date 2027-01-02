package com.loonext.android.features.settings

import kotlin.math.abs
import kotlin.math.max

internal const val TEXT_CODE_SIZE = 25
private const val DATA_BYTES = 22
private const val CHECK_BYTES = 22

/** The level "Q" with each of the eight masks, as the standard writes them. */
private val FORMATS = intArrayOf(0x355F, 0x3068, 0x3F31, 0x3A06, 0x24B4, 0x2183, 0x2EDA, 0x2BED)
private val MASKS: List<(row: Int, column: Int) -> Boolean> = listOf(
    { row, column -> (row + column) % 2 == 0 },
    { row, _ -> row % 2 == 0 },
    { _, column -> column % 3 == 0 },
    { row, column -> (row + column) % 3 == 0 },
    { row, column -> (row / 2 + column / 3) % 2 == 0 },
    { row, column -> (row * column) % 2 + (row * column) % 3 == 0 },
    { row, column -> ((row * column) % 2 + (row * column) % 3) % 2 == 0 },
    { row, column -> ((row + column) % 2 + (row * column) % 3) % 2 == 0 },
)
private val OUR_NUMBER = Regex("""\+1\d{10}""")

private typealias Grid = Array<BooleanArray>

/**
 * The QR code that starts a text to [e164] (D367), row by row, or null for a number
 * that isn't "+1" and ten digits. A port of `packages/shared/src/text-code.ts`, which
 * says why one size is enough; `vectors/text-code.json` keeps the two the same.
 */
internal fun textCode(e164: String): Array<BooleanArray>? {
    if (!OUR_NUMBER.matches(e164)) return null
    val (grid, isFixed) = emptyCode()
    placeBits(grid, isFixed, codewords("sms:$e164"))
    return MASKS.indices.map { masked(grid, isFixed, it) }.minBy(::hardToRead)
}

private fun codewords(text: String): List<Int> {
    // Four bits "bytes", eight bits how many, the bytes, four bits "end".
    val bytes = listOf(text.length) + text.map { it.code }
    val halves = listOf(0x4) + bytes.flatMap { listOf(it shr 4, it and 15) } + 0
    val data = halves.chunked(2) { (high, low) -> (high shl 4) or low }
    val padding = generateSequence(0xEC) { it xor 0xEC xor 0x11 }.take(DATA_BYTES - data.size)
    return (data + padding).let { it + checkBytes(it) }
}

/** Multiplies in the field the standard counts in, 256 values over 0x11D. */
private fun times(a: Int, b: Int): Int = (7 downTo 0).fold(0) { product, bit ->
    val doubled = (product shl 1) xor ((product shr 7) * 0x11D)
    if ((b shr bit) and 1 == 1) doubled xor a else doubled
}

/** What lets a torn code be read: Reed and Solomon's remainder. */
private fun checkBytes(data: List<Int>): List<Int> {
    val divisor = IntArray(CHECK_BYTES).also { it[CHECK_BYTES - 1] = 1 }
    var root = 1
    repeat(CHECK_BYTES) {
        for (at in divisor.indices) divisor[at] = times(divisor[at], root) xor divisor.getOrElse(at + 1) { 0 }
        root = times(root, 2)
    }
    return data.fold(List(CHECK_BYTES) { 0 }) { rest, byte ->
        val factor = byte xor rest.first()
        (rest.drop(1) + 0).mapIndexed { at, value -> value xor times(divisor[at], factor) }
    }
}

private fun blank(): Grid = Array(TEXT_CODE_SIZE) { BooleanArray(TEXT_CODE_SIZE) }

/** The three big squares, the small one and the dotted lines. What they cover holds no data. */
private fun emptyCode(): Pair<Grid, Grid> {
    val grid = blank()
    val isFixed = blank()
    val set = { row: Int, column: Int, isDark: Boolean ->
        if (row in grid.indices && column in grid.indices) {
            grid[row][column] = isDark
            isFixed[row][column] = true
        }
    }
    for (at in grid.indices) {
        set(6, at, at % 2 == 0)
        set(at, 6, at % 2 == 0)
    }
    fun square(row: Int, column: Int, reach: Int, lightRings: Set<Int>) {
        for (down in -reach..reach) {
            for (across in -reach..reach) {
                set(row + down, column + across, max(abs(down), abs(across)) !in lightRings)
            }
        }
    }
    square(3, 3, 4, setOf(2, 4))
    square(3, TEXT_CODE_SIZE - 4, 4, setOf(2, 4))
    square(TEXT_CODE_SIZE - 4, 3, 4, setOf(2, 4))
    square(TEXT_CODE_SIZE - 7, TEXT_CODE_SIZE - 7, 2, setOf(1))
    placeFormat(0, set)
    return grid to isFixed
}

/** Where the mask is written down, twice, and the one square that is always dark. */
private fun placeFormat(format: Int, set: (row: Int, column: Int, isDark: Boolean) -> Unit) {
    for (bit in 0 until 15) {
        val isDark = (format shr bit) and 1 == 1
        if (bit < 8) {
            set(if (bit < 6) bit else bit + 1, 8, isDark)
            set(8, TEXT_CODE_SIZE - 1 - bit, isDark)
        } else {
            set(8, if (bit == 8) 7 else 14 - bit, isDark)
            set(TEXT_CODE_SIZE - 15 + bit, 8, isDark)
        }
    }
    set(TEXT_CODE_SIZE - 8, 8, true)
}

/** Two columns at a time from the right, up and then down. */
private fun placeBits(grid: Grid, isFixed: Grid, bytes: List<Int>) {
    var bit = 0
    // The dotted line stands in the seventh column, so the pairs left of it move over by one.
    for (pair in TEXT_CODE_SIZE / 2 downTo 1) {
        val right = if (pair > 3) pair * 2 else pair * 2 - 1
        for (step in grid.indices) {
            val row = if (pair % 2 == 0) TEXT_CODE_SIZE - 1 - step else step
            for (column in listOf(right, right - 1)) {
                if (isFixed[row][column]) continue
                grid[row][column] = (bytes.getOrElse(bit / 8) { 0 } shr (7 - bit % 8)) and 1 == 1
                bit++
            }
        }
    }
}

private fun masked(grid: Grid, isFixed: Grid, mask: Int): Grid {
    val next = Array(TEXT_CODE_SIZE) { row ->
        BooleanArray(TEXT_CODE_SIZE) { column ->
            grid[row][column] != (!isFixed[row][column] && MASKS[mask](row, column))
        }
    }
    placeFormat(FORMATS[mask]) { row, column, isDark -> next[row][column] = isDark }
    return next
}

private val RUNS = Regex("0{5,}|1{5,}")
private val FALSE_CORNERS = setOf("10111010000", "00001011101")

/** The standard's points for what confuses a camera: long runs, blocks, and false corners. */
private fun hardToRead(code: Grid): Int {
    val rows = code.map { row -> row.joinToString("") { if (it) "1" else "0" } }
    val columns = rows.indices.map { column -> rows.map { it[column] }.joinToString("") }
    val lines = (rows + columns).sumOf { line ->
        RUNS.findAll(line).sumOf { it.value.length - 2 } + 40 * line.windowed(11).count { it in FALSE_CORNERS }
    }
    val blocks = rows.zipWithNext().sumOf { (above, below) ->
        3 * (1 until TEXT_CODE_SIZE).count { setOf(above[it - 1], above[it], below[it - 1], below[it]).size == 1 }
    }
    val dark = code.sumOf { row -> row.count { it } }
    return lines + blocks + abs(dark * 20 - 10 * TEXT_CODE_SIZE * TEXT_CODE_SIZE) / (TEXT_CODE_SIZE * TEXT_CODE_SIZE) * 10
}
