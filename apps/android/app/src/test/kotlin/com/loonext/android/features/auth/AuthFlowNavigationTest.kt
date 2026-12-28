package com.loonext.android.features.auth

import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.AnnotatedString
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.loonext.android.core.auth.AppPrefs
import com.loonext.android.core.auth.AuthManager
import com.loonext.android.core.auth.PendingOAuth
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.auth.SessionStore
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.ui.theme.LoonextTheme
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

private const val EMAIL = "first@example.com"
private const val SESSION =
    """{"access_token":"a","refresh_token":"r","expires_in":3600,"user":{"id":"u1","email":"$EMAIL"}}"""

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en-rUS-w360dp-h1400dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class AuthFlowNavigationTest {
    @get:Rule(order = 0)
    val sessionPreferences = SessionPreferencesRule()

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val server = MockWebServer()
    private val answers = ConcurrentHashMap<String, MockResponse>()
    private val sent = CopyOnWriteArrayList<String>()
    private lateinit var manager: AuthManager
    private lateinit var sessions: SessionStore
    private lateinit var model: AuthViewModel

    @Before
    fun show() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.url.encodedPath.removePrefix("/auth/v1/")
                sent += "$path ${request.body?.utf8().orEmpty()}"
                return answers[path] ?: MockResponse(body = "{}")
            }
        }
        server.start()
        val context = compose.activity.applicationContext
        sessions = SessionStore(context, preferences = sessionPreferences.dataStore)
        manager = AuthManager(
            SupabaseAuth(OkHttpClient(), server.url("/").toString().trimEnd('/'), "pk-test"),
            sessions,
            AppPrefs(context),
        )
        model = ViewModelProvider(
            compose.activity,
            viewModelFactory { initializer { AuthViewModel(manager) } },
        )[AuthViewModel::class]
        compose.setContent {
            CompositionLocalProvider(LocalAppLocale provides MessageLocale.EN) {
                LoonextTheme { AuthFlow(model) }
            }
        }
    }

    @After
    fun stop() = server.close()

    @Test
    fun `a new account is confirmed with the code from the email`() {
        signUp()
        compose.onNodeWithText("We sent a code to $EMAIL.").assertIsDisplayed()
        compose.onNodeWithText("Send a new code in", substring = true).assertIsNotEnabled()

        refuse("verify", 403, "otp_expired", "Token has expired or is invalid")
        type("Code from the email", "11111111")
        awaitText("That code isn't right or has expired. Check it, or send a new one.")
        field("Code from the email").assertTextEquals("")
        assertFalse(signedIn())

        answers["verify"] = MockResponse(body = SESSION)
        // As pasted from the email, space and all.
        type("Code from the email", "1234 5678")
        compose.waitUntil(10_000) { compose.waitForIdle(); signedIn() }
        assertTrue("""verify {"type":"signup","email":"$EMAIL","token":"12345678"}""" in sent)
        assertFalse(manager.choosingPassword.value)
    }

    @Test
    fun `an address two people signed up with asks for a password`() {
        signUp()
        answers["verify"] = MockResponse(body = SESSION.replace(""""user":{""", """"user":{"has_password":false,"""))
        type("Code from the email", "12345678")
        compose.waitUntil(10_000) { compose.waitForIdle(); signedIn() }
        assertTrue(manager.choosingPassword.value)
    }

    @Test
    fun `leaving the code goes back to the form as it was filled in`() {
        signUp()
        compose.onNodeWithContentDescription("Use a different email").performClick()

        field("Your name").assertTextEquals("First owner")
        field("Email").assertTextEquals(EMAIL)
        compose.onAllNodesWithText("Check your email").assertCountEquals(0)

        // Asked again within the minute, so the first code still works.
        refuse("signup", 429, "over_email_send_rate_limit", "Wait 40 seconds")
        compose.onNodeWithText("Create account").performClick()
        awaitText("Check your email")
    }

    @Test
    fun `an email that already has an account is told so at once`() {
        answers["signup"] = MockResponse(body = """{"id":"x","email":"$EMAIL","identities":[]}""")
        fillSignUp()
        awaitText("You already have an account with this email. Sign in instead.")
        compose.onAllNodesWithText("Check your email").assertCountEquals(0)
    }

    @Test
    fun `signing in before confirming sends a new code and asks for it`() {
        refuse("token", 400, "email_not_confirmed", "Email not confirmed")
        type("Email", EMAIL)
        type("Password", "synthetic-password")
        compose.onNodeWithText("Sign in").performClick()

        awaitText("We sent a code to $EMAIL.")
        assertEquals("""resend {"type":"signup","email":"$EMAIL"}""", sent.last())
    }

    @Test
    fun `a reset code signs in and leaves the new password to choose`() {
        type("Email", EMAIL)
        compose.onNodeWithText("Forgot password?").performClick()
        field("Email").assertTextEquals(EMAIL)
        compose.onNodeWithText("Send code").performClick()
        awaitText("If an account exists for $EMAIL, we sent it a code.")

        answers["verify"] = MockResponse(body = SESSION)
        // The six digits of an email sent before codes had eight.
        type("Code from the email", "123456")
        compose.onNodeWithText("Continue").performClick()
        compose.waitUntil(10_000) { compose.waitForIdle(); signedIn() }
        assertTrue(manager.choosingPassword.value)
        assertTrue("""verify {"type":"recovery","email":"$EMAIL","token":"123456"}""" in sent)
    }

    @Test
    fun `looking at the app while Google is still open in the browser doesn't end that sign-in`() {
        val prefs = AppPrefs(compose.activity.applicationContext)
        fun started(ago: Long) = PendingOAuth("state-1", "verifier-1", System.currentTimeMillis() - ago)
        runBlocking { prefs.savePendingOAuth(started(ago = 60_000)) }

        model.onAuthScreenResumed()
        awaitTextAfter("Google sign-in didn't finish. Try again.", seconds = 3)
        assertEquals("verifier-1", runBlocking { prefs.pendingOAuth() }?.verifier)

        answers["token"] = MockResponse(body = SESSION)
        model.onOAuthRedirect(Uri.parse("com.loonext.android://auth-callback?state=state-1&code=code-1"))
        compose.waitUntil(10_000) { compose.waitForIdle(); signedIn() }
        assertTrue("""token {"auth_code":"code-1","code_verifier":"verifier-1"}""" in sent)

        // One too old to finish is thrown away.
        runBlocking { prefs.savePendingOAuth(started(ago = OAUTH_PENDING_TTL_MILLIS + 1)) }
        model.onAuthScreenResumed()
        compose.waitUntil(10_000) {
            ShadowLooper.idleMainLooper(3, TimeUnit.SECONDS)
            runBlocking { prefs.pendingOAuth() } == null
        }
    }

    private fun awaitTextAfter(text: String, seconds: Long) = compose.waitUntil(10_000) {
        ShadowLooper.idleMainLooper(seconds, TimeUnit.SECONDS)
        compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `a new code that could not be sent is not called sent`() {
        signUp()
        ShadowLooper.idleMainLooper(61, TimeUnit.SECONDS)
        awaitText("Send a new code")
        refuse("resend", 429, "over_email_send_rate_limit", "email rate limit exceeded")
        compose.onNodeWithText("Send a new code").performClick()
        awaitText("Too many attempts. Wait a minute and try again.")
        compose.onNodeWithText("No email yet? Check your spam folder.").assertIsDisplayed()

        answers["resend"] = MockResponse(body = "{}")
        compose.onNodeWithText("Send a new code").performClick()
        awaitText("We sent a new code. Only the newest one works.")
    }

    @Test
    fun `the keyboard's Go key signs in once both fields are filled`() {
        type("Email", EMAIL)
        field("Password").performImeAction()
        compose.waitForIdle()
        assertTrue(sent.isEmpty())

        answers["token"] = MockResponse(body = SESSION)
        type("Password", "synthetic-password")
        field("Password").performImeAction()
        compose.waitUntil(10_000) { compose.waitForIdle(); signedIn() }
    }

    @Test
    fun `a password manager knows each field`() {
        assertEquals(ContentType.Password, autofillOf("Password"))

        compose.onNodeWithText("Create account").performClick()
        assertEquals(ContentType.PersonFullName, autofillOf("Your name"))
        assertEquals(ContentType.NewPassword, autofillOf("Password"))
    }

    private fun autofillOf(label: String) =
        field(label).fetchSemanticsNode().config[SemanticsProperties.ContentType]

    private fun signedIn() = runBlocking { withTimeoutOrNull(200) { sessions.current() } } != null

    private fun signUp() {
        fillSignUp()
        awaitText("Check your email")
    }

    private fun fillSignUp() {
        compose.onNodeWithText("Create account").performClick()
        type("Your name", "First owner")
        type("Email", EMAIL)
        type("Password", "synthetic-password")
        compose.onNodeWithText("Create account").performClick()
    }

    private fun refuse(path: String, status: Int, code: String, message: String) {
        answers[path] = MockResponse(code = status, body = """{"error_code":"$code","msg":"$message"}""")
    }

    private fun field(label: String) = compose.onNode(hasContentDescription(label) and hasSetTextAction())

    private fun type(label: String, text: String) {
        field(label).performSemanticsAction(SemanticsActions.SetText) { it(AnnotatedString(text)) }
        compose.waitForIdle()
    }

    private fun awaitText(text: String) {
        compose.waitUntil(timeoutMillis = 10_000) {
            compose.waitForIdle()
            compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
        }
    }
}
