package com.loonext.android.features.tasks

import com.loonext.android.core.model.Task
import com.loonext.android.core.model.TeammateVisit
import java.net.URI
import java.net.URLDecoder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same cases as the web's `task-route.test.ts`. */
class TaskRouteTest {

    private fun task(street: String?, city: String? = null) = Task(
        id = "t", company_id = "c1", title = "t", addr_street = street, addr_city = city,
        created_by_user_id = "u1", created_at = "2026-12-01T00:00:00Z", updated_at = "2026-12-01T00:00:00Z",
    )

    private fun paramsOf(stops: List<String>): Map<String, String> =
        URI(routeHref(stops)).rawQuery.split("&").associate {
            val (name, value) = it.split("=")
            name to URLDecoder.decode(value, "UTF-8")
        }

    @Test
    fun `each address is one stop, in list order`() {
        assertEquals(
            listOf("9 Mill Rd, Napa", "88 Alder St"),
            routeStops(listOf(task("9 Mill Rd", "Napa"), task(null, "Napa"), task("88 Alder St"), task("9 Mill Rd", "Napa"))),
        )
    }

    @Test
    fun `the door a colleague goes to is left out`() {
        val colleagues = task("88 Alder St").copy(teammate_visit = TeammateVisit("Dana", "2026-12-28T16:00:00Z"))
        assertEquals(listOf("9 Mill Rd"), routeStops(listOf(task("9 Mill Rd"), colleagues)))
    }

    @Test
    fun `the last stop is the destination`() {
        assertNull(paramsOf(listOf("9 Mill Rd"))["waypoints"])
        val params = paramsOf(listOf("1 A St", "2 B St", "3 C St"))
        assertEquals("1", params["api"])
        assertEquals("1 A St|2 B St", params["waypoints"])
        assertEquals("3 C St", params["destination"])
    }

    @Test
    fun `a long day keeps the first stops the map app takes`() {
        val params = paramsOf((1..12).map { "$it Main St" })
        assertEquals("9 Main St", params["destination"])
        assertEquals(8, params.getValue("waypoints").split("|").size)
    }
}
