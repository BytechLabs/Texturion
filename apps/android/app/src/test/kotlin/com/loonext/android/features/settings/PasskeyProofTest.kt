package com.loonext.android.features.settings

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.ownership.HandoverConfirmation
import com.loonext.android.features.auth.MfaGate
import com.loonext.android.features.tasks.TaskTestServer
import com.loonext.android.ui.common.keepPicture
import com.loonext.android.ui.common.previewMe
import com.loonext.android.ui.theme.LoonextTheme
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val PASSKEY = """{"id":"f-key","type":"webauthn"}"""
private const val APP = """{"id":"f-app","type":"totp"}"""
private const val VERIFY_KEY = "POST /gotrue/auth/v1/factors/f-key/verify"
private const val FRESH = """{"access_token":"token-2","refresh_token":"refresh-2","expires_in":3600,"user":{"id":"usr_1"}}"""
private const val OPTIONS = """{"challenge":"abc","rpId":"app.loonext.com","userVerification":"required"}"""

/** Proving it's you with a passkey, at sign-in and before something that can't be undone. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h720dp")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PasskeyProofTest {

    @get:Rule(order = 0)
    val preferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    internal val server = TaskTestServer(preferences)

    @get:Rule(order = 2)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var answer: PasskeyResult = PasskeyResult.Answered("""{"id":"key"}""")
    private val askedWith = mutableListOf<String>()
    private var letIn = 0
    private val confirmed = mutableListOf<String?>()
    private var wayBack: String? = null
    private var isChecking by mutableStateOf(false)
    private var wasRefused by mutableStateOf(false)

    private fun has(vararg factors: String, ceremony: String = "request") {
        server.answer("GET /v1/mfa", """{"enrolled":true,"factors":[${factors.joinToString(",")}]}""")
        server.answer(
            "POST /gotrue/auth/v1/factors/f-key/challenge",
            """{"id":"ch-1","webauthn":{"type":"$ceremony","credential_options":{"publicKey":$OPTIONS}}}""",
        )
        server.answer("POST /gotrue/auth/v1/factors/f-app/challenge", """{"id":"ch-2"}""")
        server.answer(VERIFY_KEY, FRESH)
    }

    private fun gate(locale: String = MessageLocale.EN, dark: Boolean = false) = compose.setContent {
        CompositionLocalProvider(LocalAppLocale provides locale) {
            LoonextTheme(darkTheme = dark) {
                Surface(Modifier.fillMaxSize()) {
                    MfaGate(
                        server.graph,
                        enrolmentRequired = false,
                        onSatisfied = { letIn++ },
                        onSignOut = {},
                        askForPasskey = { _, options -> askedWith += options; answer },
                    )
                }
            }
        }
    }

    private fun dialog(
        kind: HandoverConfirmation.Kind = HandoverConfirmation.Kind.REPROVE,
        locale: String = MessageLocale.EN,
    ) = compose.setContent {
        CompositionLocalProvider(LocalAppLocale provides locale) {
            LoonextTheme {
                Surface(Modifier.fillMaxSize()) {
                    HandoverConfirmDialog(
                        graph = server.graph,
                        kind = kind,
                        pending = isChecking,
                        rejected = wasRefused,
                        onConfirm = { confirmed += it },
                        onResend = {},
                        onDismiss = {},
                        onNoFactor = { wayBack = it },
                        askForPasskey = { _, options -> askedWith += options; answer },
                    )
                }
            }
        }
    }

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size
    private fun waitFor(text: String) = compose.waitUntil(30_000) { compose.waitForIdle(); count(text) > 0 }
    private fun press(text: String) = compose.onNodeWithText(text).performClick()
    private fun savedToken() = runBlocking { server.graph.sessionStore.current()?.accessToken }

    @Test
    fun `signing in with a passkey opens the app with the fresh session`() {
        has(PASSKEY, APP)
        gate()
        waitFor("Confirm it's you")
        assertEquals("the six digits aren't asked for yet", 0, count("Six-digit code"))
        compose.keepPicture("passkey-gate")
        press("Use my passkey")
        compose.waitUntil(30_000) { compose.waitForIdle(); letIn == 1 }
        assertEquals(listOf(OPTIONS), askedWith)
        val sent = server.sent.single { it.startsWith(VERIFY_KEY) }
        assertTrue(sent, """"type":"request"""" in sent && """"credential_response":{"id":"key"}""" in sent)
        assertEquals("token-2", savedToken())
    }

    @Test
    fun `closing the sheet says it proved nothing and lets them try again`() {
        has(PASSKEY)
        answer = PasskeyResult.Dismissed
        gate()
        waitFor("Use my passkey")
        assertEquals("there is no authenticator app to use", 0, count("Use a code instead"))
        press("Use my passkey")
        waitFor("We couldn't confirm it's you. Try again.")
        compose.keepPicture("passkey-gate-not-used")
        assertEquals(0, letIn)
        assertEquals(0, server.sent.count { it.startsWith(VERIFY_KEY) })
    }

    @Test
    fun `a passkey the server refuses keeps them out and says so`() {
        has(PASSKEY)
        server.answers[VERIFY_KEY] = MockResponse(code = 422, body = """{"error_code":"mfa_verification_failed","msg":"No."}""")
        gate()
        waitFor("Use my passkey")
        press("Use my passkey")
        waitFor("We couldn't confirm it's you. Try again.")
        assertEquals(0, letIn)
        assertEquals("token-1", savedToken())
    }

    @Test
    fun `a request to make a passkey is never answered at sign-in`() {
        has(PASSKEY, ceremony = "create")
        gate()
        waitFor("Use my passkey")
        press("Use my passkey")
        waitFor("We couldn't confirm it's you. Try again.")
        assertEquals(emptyList<String>(), askedWith)
    }

    @Test
    fun `one other way in is offered at a time, and each is within reach`() {
        has(PASSKEY, APP)
        gate()
        waitFor("Use a code instead")
        assertEquals("a code never stands beside a recovery code", 0, count("Use a recovery code"))
        press("Use a code instead")
        waitFor("Enter your code")
        compose.keepPicture("passkey-gate-code")
        press("Use my passkey")
        waitFor("Confirm it's you")
        press("Use a code instead")
        waitFor("Enter your code")
        press("I don't have my authenticator")
        waitFor("Use this code")
        press("Use my passkey")
        waitFor("Confirm it's you")
    }

    @Test
    fun `when we can't find out what they have, it says so and tries again`() {
        server.answers["GET /v1/mfa"] = MockResponse(code = 500, body = "{}")
        gate()
        waitFor("Try again")
        has(APP)
        press("Try again")
        waitFor("Enter your code")
    }

    @Test
    fun `the gate in French and dark`() {
        has(PASSKEY, APP)
        gate(MessageLocale.FR_CA, dark = true)
        waitFor("Utiliser ma clé d'accès")
        compose.keepPicture("passkey-gate-fr-dark")
    }

    @Test
    fun `a passkey confirms what can't be undone, and there is no code to check`() {
        has(PASSKEY, APP)
        dialog()
        waitFor("Use my passkey")
        compose.keepPicture("passkey-confirm")
        press("Use my passkey")
        compose.waitUntil(30_000) { compose.waitForIdle(); confirmed.isNotEmpty() }
        assertEquals(listOf<String?>(null), confirmed)
        assertEquals("token-2", savedToken())
    }

    @Test
    fun `the confirmation in French`() {
        has(PASSKEY, APP)
        dialog(locale = MessageLocale.FR_CA)
        waitFor("Utiliser ma clé d'accès")
        compose.keepPicture("passkey-confirm-fr")
    }

    @Test
    fun `a passkey that doesn't work confirms nothing`() {
        has(PASSKEY)
        answer = PasskeyResult.Failed(message = null, domainNotAssociated = false)
        dialog()
        waitFor("Use my passkey")
        press("Use my passkey")
        waitFor("We couldn't confirm it's you. Try again.")
        compose.keepPicture("passkey-confirm-only")
        assertEquals(emptyList<String?>(), confirmed)
    }

    @Test
    fun `a question that can't find out what they have says so and looks again`() {
        server.answers["GET /v1/mfa"] = MockResponse(code = 500, body = "{}")
        dialog()
        waitFor("Try again")
        compose.keepPicture("passkey-confirm-offline")
        has(PASSKEY)
        press("Try again")
        waitFor("Use my passkey")
    }

    @Test
    fun `somebody with both can go to the code and back`() {
        has(PASSKEY, APP)
        dialog()
        waitFor("Use a code instead")
        val window = WindowReader(compose)
        window.press("Use a code instead")
        window.waitUntil("the code is asked for") { window.shows("I don't have my authenticator") }
        window.keepPicture("passkey-confirm-code")
        window.press("Use my passkey")
        window.waitUntil("the passkey is asked for") { window.canPress("Use a code instead") }
    }

    @Test
    fun `what was refused one way isn't said about the other`() {
        has(PASSKEY, APP)
        wasRefused = true
        dialog()
        val window = WindowReader(compose)
        fun saysPasskey() = window.shows("We couldn't confirm it's you. Try again.")
        fun saysCode() = window.shows("That code didn't work", partly = true)
        window.waitUntil("the refusal") { saysPasskey() }
        window.press("Use a code instead")
        window.waitUntil("the code is asked for") { window.shows("I don't have my authenticator") }
        assertFalse("no code was refused yet", saysCode())
        isChecking = true
        window.waitUntil("the code is being checked") { !window.canPress("I don't have my authenticator") }
        isChecking = false
        window.waitUntil("this one was refused") { saysCode() }
        window.press("Use my passkey")
        window.waitUntil("the passkey is asked for") { window.canPress("Use a code instead") }
        assertFalse("nobody used the passkey yet", saysPasskey())
    }

    @Test
    fun `without the passkey there is a recovery code, and a way back to it`() {
        has(PASSKEY)
        dialog()
        waitFor("Use my passkey")
        assertEquals("there is no authenticator app to use", 0, count("Use a code instead"))
        press("Use a recovery code")
        assertEquals("auth.mfaUsePasskey", wayBack)
    }
}
