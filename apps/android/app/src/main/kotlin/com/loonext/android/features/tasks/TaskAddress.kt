package com.loonext.android.features.tasks

import com.loonext.android.core.model.AddressProvenance
import com.loonext.android.core.model.TaskAddressInput
import com.loonext.android.core.model.TaskDetail

private val POSTAL_CODE = Regex("""\s*\b(\d{5}(?:-\d{4})?|[a-z]\d[a-z]\s?\d[a-z]\d)$""", RegexOption.IGNORE_CASE)
private val UNIT = Regex(
    """^(?:#|(?:unit|unité|apt|apartment|appartement|app|suite|ste|bureau)[\s.#]+)\s*[\w-]+$""",
    RegexOption.IGNORE_CASE,
)
private val COUNTRY = Regex(
    """^(?:usa?|u\.s\.a?\.?|united states(?: of america)?|états-unis|canada)$""",
    RegexOption.IGNORE_CASE,
)
private val STATE_CODE = Regex("^[a-z]{2}$", RegexOption.IGNORE_CASE)

/** "Napa CA" has no comma before the state. */
private val CITY_THEN_STATE = Regex("""^(.+)\s([A-Z]{2})$""")

private val STATES = setOf(
    "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida",
    "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine",
    "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska",
    "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio",
    "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas",
    "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming",
    "alberta", "british columbia", "manitoba", "new brunswick", "newfoundland and labrador", "nova scotia",
    "ontario", "prince edward island", "quebec", "québec", "saskatchewan", "northwest territories", "nunavut",
    "yukon",
)

/** "14 Birch Lane, Unit 2, Napa, CA 94559" */
internal fun addressLine(address: TaskAddressInput): String {
    val region = listOfNotNull(address.state?.ifBlank { null }, address.postal_code?.ifBlank { null }).joinToString(" ")
    return listOf(address.street, address.unit, address.city, region, address.country)
        .filterNot { it.isNullOrBlank() }
        .joinToString(", ")
}

internal fun taskAddressLine(task: TaskDetail): String = addressLine(
    TaskAddressInput(
        street = task.addr_street,
        unit = task.addr_unit,
        city = task.addr_city,
        state = task.addr_state,
        postal_code = task.addr_postal_code,
        country = task.addr_country,
        provenance = task.addr_provenance.orEmpty(),
    ),
)

/**
 * Splits an address typed on one line, reading from the end. What it can't place
 * stays in the street, so nothing typed is lost.
 */
internal fun readAddress(line: String): TaskAddressInput? {
    val rest = line.split(',', '\n').map(String::trim).filterTo(mutableListOf(), String::isNotEmpty)
    if (rest.isEmpty()) return null
    fun last() = if (rest.size > 1) rest.last() else ""

    val country = if (COUNTRY.matches(last())) rest.removeAt(rest.lastIndex) else null

    val postal = POSTAL_CODE.find(last())
    if (postal != null) {
        val region = last().substring(0, postal.range.first).trim()
        rest.removeAt(rest.lastIndex)
        if (region.isNotEmpty()) rest += region
    }

    // A city can share a state's name, so a full name counts only with a city or postal code beside it.
    val namesState = last().lowercase() in STATES && (rest.size > 2 || postal != null)
    var state: String? = null
    if (STATE_CODE.matches(last()) || namesState) {
        state = rest.removeAt(rest.lastIndex)
    } else {
        CITY_THEN_STATE.find(last())?.let { spaced ->
            state = spaced.groupValues[2]
            rest[rest.lastIndex] = spaced.groupValues[1]
        }
    }

    val city = if (last().isNotEmpty() && !UNIT.matches(last())) rest.removeAt(rest.lastIndex) else null
    val unitAt = rest.indices.firstOrNull { it > 0 && UNIT.matches(rest[it]) }
    val unit = unitAt?.let(rest::removeAt)
    return TaskAddressInput(
        street = rest.joinToString(", "),
        unit = unit,
        city = city,
        state = state,
        postal_code = postal?.groupValues?.get(1),
        country = country,
        provenance = AddressProvenance.MANUAL,
    )
}
