package com.loonext.android.features.auth

import android.content.Context
import android.provider.Settings
import androidx.test.core.app.ApplicationProvider
import com.loonext.android.core.auth.AppPrefs
import com.loonext.android.core.auth.AuthManager
import com.loonext.android.core.auth.EmailCodeType
import com.loonext.android.core.auth.SessionPreferencesRule
import com.loonext.android.core.auth.SessionStore
import com.loonext.android.core.auth.SupabaseAuth
import com.loonext.android.core.diag.isTestPhone
import java.util.concurrent.TimeUnit
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** Play's robot made a workspace after every upload, and what it was emailed bounced. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TestPhoneTest {
    @get:Rule
    val sessionPreferences = SessionPreferencesRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val server = MockWebServer()
    private lateinit var model: AuthViewModel

    @Before
    fun start() {
        server.start()
        val manager = AuthManager(
            SupabaseAuth(OkHttpClient(), server.url("/").toString().trimEnd('/'), "pk-test"),
            SessionStore(context, preferences = sessionPreferences.dataStore),
            AppPrefs(context),
        )
        model = AuthViewModel(manager, testPhone = true)
    }

    @After
    fun stop() = server.close()

    @Test
    fun `only the setting of Test Lab makes a test phone`() {
        assertFalse(isTestPhone(context))
        Settings.System.putString(context.contentResolver, "firebase.test.lab", "true")
        assertTrue(isTestPhone(context))
    }

    @Test
    fun `a test phone makes no account and has no code sent`() {
        val tries = listOf<() -> Unit>(
            { model.signUp("Sam Sample", EMAIL, "sample-words", "en") },
            { model.sendReset(EMAIL, "en") },
            { model.resendCode(EmailCodeType.SignUp, EMAIL, "en") },
            { model.signInWithGoogle("en") },
        )
        for (attempt in tries) {
            model.resetScreenState()
            attempt()
            ShadowLooper.idleMainLooper()
            assertEquals(AuthError.Ours("auth.testPhone"), model.state.value.error)
            assertFalse(model.state.value.busy)
        }
        assertNull(server.takeRequest(200, TimeUnit.MILLISECONDS))
    }

    @Test
    fun `an app reviewer on a test phone still signs in`() {
        server.enqueue(MockResponse(code = 400, body = "{}"))
        model.signIn(EMAIL, "sample-words", "en")
        ShadowLooper.idleMainLooper()
        assertEquals("/auth/v1/token", server.takeRequest(5, TimeUnit.SECONDS)?.url?.encodedPath)
    }

    private companion object {
        const val EMAIL = "sam@example.com"
    }
}
