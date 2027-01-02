package com.loonext.android.features.tasks

import com.loonext.android.core.model.Task
import java.net.URLEncoder

/** Google Maps drops anything past this many stops. */
internal const val MAX_ROUTE_STOPS = 9

private fun taskAddress(task: Task): String? {
    if (task.addr_street.isNullOrBlank()) return null
    return listOf(task.addr_street, task.addr_city, task.addr_state, task.addr_postal_code, task.addr_country)
        .filterNot(String?::isNullOrBlank)
        .joinToString(", ")
}

/** Every different address they go to themselves, in the order the tasks are listed. */
internal fun routeStops(tasks: List<Task>): List<String> =
    tasks.filter { it.teammate_visit == null }.mapNotNull(::taskAddress).distinct()

internal fun routeHref(stops: List<String>): String {
    val route = stops.take(MAX_ROUTE_STOPS)
    val waypoints = route.dropLast(1).joinToString("|")
    val query = buildMap {
        put("destination", route.last())
        if (waypoints.isNotEmpty()) put("waypoints", waypoints)
    }
    return query.entries.joinToString("", prefix = "https://www.google.com/maps/dir/?api=1") { (name, value) ->
        "&$name=${URLEncoder.encode(value, "UTF-8")}"
    }
}
