package com.loonext.android.features.settings

import android.content.ClipboardManager
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.ReferralMoment
import com.loonext.android.core.model.ReferralRow
import com.loonext.android.core.model.ReferralsView
import com.loonext.android.features.foryou.ReferralAskCard
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val LINK = "https://loonext.com/?ref=ABCD2345"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ReferralCardTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var copies = 0
    private var answers = 0

    private fun showCard(view: ReferralsView, locale: String = MessageLocale.EN) {
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(LocalAppLocale provides locale) {
                    ReferralCard(view, onCopied = { copies++ })
                }
            }
        }
    }

    private fun showAsk(moment: ReferralMoment, referrals: ReferralsView?) {
        compose.setContent {
            LoonextTheme {
                ReferralAskCard(moment, referrals, onAnswered = { answers++ })
            }
        }
    }

    private fun shared(): String? = compose.runOnIdle {
        shadowOf(compose.activity).nextStartedActivity
            ?.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
            ?.getStringExtra(Intent.EXTRA_TEXT)
    }

    @Test
    fun `a French owner shares a French message`() {
        showCard(ReferralsView(code = "ABCD2345", link = LINK), MessageLocale.FR_CA)
        compose.onNodeWithText("Recommander Loonext").assertIsDisplayed()
        compose.onNodeWithText("Partager votre lien").performClick()
        val note = AppStrings.translate(MessageLocale.FR_CA, "domain.referralNote")
        assertEquals("$note\n\n$LINK", shared())
    }

    @Test
    fun `copying takes only the link`() {
        showCard(ReferralsView(code = "ABCD2345", link = LINK))
        compose.onNodeWithText("Copy link").performClick()
        compose.runOnIdle {
            val clipboard = compose.activity.getSystemService(ClipboardManager::class.java)
            assertEquals(LINK, clipboard.primaryClip?.getItemAt(0)?.text.toString())
            assertEquals(1, copies)
        }
    }

    @Test
    fun `without a link the code is shared and there is nothing to copy`() {
        showCard(ReferralsView(code = "ABCD2345"))
        compose.onNodeWithText("Copy link").assertDoesNotExist()
        compose.onNodeWithText("Share your link").performClick()
        assertEquals(true, shared()?.endsWith("Use my code ABCD2345 when you sign up."))
    }

    @Test
    fun `what has come of the link is listed with readable dates`() {
        showCard(
            ReferralsView(
                code = "ABCD2345",
                link = LINK,
                referrals = listOf(ReferralRow(stage = "rewarded", created_at = "2024-11-21T18:00:00Z")),
                rewarded_this_year = 1,
            ),
        )
        compose.onNodeWithText("Free month applied").assertIsDisplayed()
        compose.onNodeWithContentDescription("Nov 21, 2024", substring = true).assertIsDisplayed()
        compose.onNodeWithText("1 free month earned so far.").assertIsDisplayed()
    }

    @Test
    fun `sharing from the ask answers it`() {
        showAsk(ReferralMoment(ask = true, customers = 37), ReferralsView(code = "ABCD2345", link = LINK))
        compose.onNodeWithText("You replied to 37 customers this month.").assertIsDisplayed()
        compose.onNodeWithText("Share your link").performClick()
        assertEquals(true, shared()?.endsWith(LINK))
        compose.runOnIdle { assertEquals(1, answers) }
    }

    @Test
    fun `not now answers it without sharing`() {
        showAsk(ReferralMoment(ask = true, customers = 37), ReferralsView(code = "ABCD2345", link = LINK))
        compose.onNodeWithText("Not now").performClick()
        assertNull(shared())
        compose.runOnIdle { assertEquals(1, answers) }
    }

    @Test
    fun `the ask waits for the link, so its button works on the first press`() {
        showAsk(ReferralMoment(ask = true, customers = 37), referrals = null)
        compose.onNodeWithText("Not now").assertDoesNotExist()
    }
}
