package com.loonext.android.features.tasks

import com.loonext.android.core.model.AddressProvenance
import com.loonext.android.core.model.TaskAddressInput
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same cases as the web's `task-address.test.ts`. */
class TaskAddressTest {

    private fun parts(
        street: String,
        unit: String? = null,
        city: String? = null,
        state: String? = null,
        postal: String? = null,
        country: String? = null,
    ) = TaskAddressInput(street, unit, city, state, postal, country, AddressProvenance.MANUAL)

    @Test
    fun `an address on one line is read into its parts`() {
        val read = mapOf(
            "14 Birch Lane" to parts("14 Birch Lane"),
            "14 Birch Lane, Napa" to parts("14 Birch Lane", city = "Napa"),
            "14 Birch Lane, Napa, CA 94559" to parts("14 Birch Lane", city = "Napa", state = "CA", postal = "94559"),
            "14 Birch Lane, Napa CA 94559" to parts("14 Birch Lane", city = "Napa", state = "CA", postal = "94559"),
            "88 Alder St, Apt 4B, Toronto, ON M5V 2T6, Canada" to
                parts("88 Alder St", "Apt 4B", "Toronto", "ON", "M5V 2T6", "Canada"),
            "12 rue Principale, bureau 3, Montréal, Québec H2X 1Y4" to
                parts("12 rue Principale", "bureau 3", "Montréal", "Québec", "H2X 1Y4"),
            "1 Main St, Washington, DC 20001" to parts("1 Main St", city = "Washington", state = "DC", postal = "20001"),
            "5 Fifth Ave, New York" to parts("5 Fifth Ave", city = "New York"),
            "Gate 3, 88 Alder St, Napa" to parts("Gate 3, 88 Alder St", city = "Napa"),
            "14 Birch Lane\nNapa, CA" to parts("14 Birch Lane", city = "Napa", state = "CA"),
        )
        for ((line, expected) in read) assertEquals(line, expected, readAddress(line))
    }

    @Test
    fun `a blank line is no address`() {
        assertNull(readAddress(" , "))
    }

    @Test
    fun `what it shows reads back the same`() {
        for (line in listOf("14 Birch Lane, Napa, CA 94559", "88 Alder St, Apt 4B, Toronto, ON M5V 2T6, Canada")) {
            assertEquals(line, addressLine(readAddress(line)!!))
        }
    }
}
