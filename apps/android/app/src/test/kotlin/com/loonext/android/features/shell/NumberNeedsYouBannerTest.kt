package com.loonext.android.features.shell

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.NumberNeed
import com.loonext.android.ui.common.previewCompany
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class NumberNeedsYouBannerTest {
    @get:Rule
    val compose = createComposeRule()

    private val opened = mutableListOf<NumberNeed>()

    private fun show(need: NumberNeed?, locale: String = "en") = compose.setContent {
        CompositionLocalProvider(LocalAppLocale provides locale) {
            LoonextTheme { NumberNeedsYouBanner(need) { opened += it } }
        }
    }

    @Test
    fun `names the number and opens what fixes it`() {
        val need = NumberNeed("transfer_rejected", "+14155550123")
        show(need)
        compose.onNodeWithText("(415) 555-0123 can't move yet").assertExists()
        compose.onNodeWithText("Fix it").performClick()
        assertEquals(listOf(need), opened)
    }

    @Test
    fun `a payment that didn't go through is named to somebody who can pay it, before a number`() {
        val unpaid = previewCompany().copy(subscription_status = "past_due")
        val need = NumberNeed("transfer_rejected")
        assertNull(whatNeedsYou(previewCompany(), "owner"))
        assertEquals(PAYMENT_FAILED, whatNeedsYou(unpaid, "owner")?.kind)
        assertNull(whatNeedsYou(unpaid, "member"))
        assertEquals(PAYMENT_FAILED, whatNeedsYou(unpaid.copy(needs_you = need), "owner")?.kind)
        assertEquals(need, whatNeedsYou(unpaid.copy(needs_you = need), "member"))

        show(whatNeedsYou(unpaid, "owner"))
        compose.onNodeWithText("Payment failed, texts are paused").assertExists()
        compose.onNodeWithText("Update card").performClick()
        assertEquals(PAYMENT_FAILED, opened.single().kind)
    }

    @Test
    fun `speaks French`() {
        show(NumberNeed("registration_code"), "fr-CA")
        compose.onNodeWithText("Vos textos vers les États-Unis attendent un code").assertExists()
        compose.onNodeWithText("Entrer le code").assertExists()
    }

    @Test
    fun `stays quiet for something this version has no words for`() {
        show(NumberNeed("something_new"))
        compose.onNodeWithText("Fix it").assertDoesNotExist()
        compose.onNodeWithText("See more").assertDoesNotExist()
    }
}
