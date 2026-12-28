package com.loonext.android.features.foryou

import android.app.Application
import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.Me
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import kotlinx.serialization.json.Json
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val WAIT_MS = 30_000L
private const val TITLE = "Emergency texts no longer get a reply"
private const val REPLY = "Flagged as urgent - the whole team has been alerted now. Do not wait on us. If anyone is in danger, call 911."

/** The website's `emergency-reply-off.test.tsx` covers the same. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = Application::class, qualifiers = "w390dp-h844dp-xhdpi")
class EmergencyReplyOffCardTest {
    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun told(role: String = "owner"): Me {
        val me = previewMe()
        return me.copy(
            memberships = me.memberships.map { it.copy(role = role) },
            company = me.company?.copy(emergency_reply_went_off = true, emergency_effective_message = REPLY),
        )
    }

    private fun open(me: Me = told(), locale: String = "en", dark: Boolean = false, fontScale: Float = 1f) {
        server.answer("GET /v1/for-you", """{"my_tasks":[{"task_id":"t1","title":"Fit new kitchen faucet","due_on":"2020-01-06","overdue":true}]}""")
        compose.setContent {
            CompositionLocalProvider(
                LocalAppLocale provides locale,
                LocalDensity provides Density(LocalDensity.current.density, fontScale),
            ) {
                LoonextTheme(darkTheme = dark) {
                    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                        ForYouTab(
                            graph = server.graph,
                            companyId = "co_1",
                            me = me,
                            onOpenContacts = {},
                            onOpenSettings = {},
                            onOpenLeadSources = {},
                            onOpenUnanswered = {},
                            onOpenTasks = {},
                            onSwitchWorkspace = {},
                        )
                    }
                }
            }
        }
    }

    private fun waitFor(text: String) = compose.waitUntilAtLeastOneExists(hasText(text), WAIT_MS)

    private fun answers(button: String, on: Boolean, said: String) {
        server.answer(
            "PATCH /v1/company",
            Json.encodeToString(checkNotNull(previewMe().company).copy(emergency_reply_enabled = on)),
        )
        open()
        waitFor(REPLY)
        compose.onNodeWithText(button).performClick()
        compose.waitUntilDoesNotExist(hasText(TITLE), WAIT_MS)
        waitFor(said)
        assertEquals(
            listOf("""PATCH /v1/company {"emergency_reply_enabled":$on}"""),
            server.sent.filter { "/v1/company " in it },
        )
    }

    @Test
    fun `turning it on saves that and takes the card away`() =
        answers("Turn on", true, "Customers get the emergency reply again.")

    @Test
    fun `leaving it off is an answer too, and says where it is`() =
        answers("Leave it off", false, "The reply stays off. You can turn it on in Settings, under Automatic texts.")

    @Test
    fun `it stays when the answer wasn't saved`() {
        open()
        waitFor(TITLE)
        server.refusal = MockResponse(code = 403, body = """{"error":{"code":"forbidden","message":"You can't change this."}}""")
        compose.onNodeWithText("Leave it off").performClick()
        waitFor("You can't change this.")
        waitFor(TITLE)
    }

    @Test
    fun `a member, who can't bring it back, isn't told`() {
        open(told(role = "member"))
        waitFor("Fit new kitchen faucet")
        compose.onNodeWithText(TITLE).assertDoesNotExist()
    }

    private fun shoot(name: String) {
        compose.waitUntilAtLeastOneExists(hasText(REPLY), WAIT_MS)
        waitFor("Fit new kitchen faucet")
        val dir = File("build/screenshots/evidence").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use {
            compose.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test
    fun `picture in English`() {
        open()
        shoot("emergency-reply-off")
    }

    @Test
    fun `picture in the dark, in French, with large text`() {
        open(locale = "fr-CA", dark = true, fontScale = 1.6f)
        shoot("emergency-reply-off-fr-large-dark")
    }
}
