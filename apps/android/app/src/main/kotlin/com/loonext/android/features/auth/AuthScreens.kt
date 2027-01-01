package com.loonext.android.features.auth

import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.IconSize
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.core.net.toUri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.loonext.android.core.auth.AuthManager
import com.loonext.android.core.auth.EmailCodeType
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.PreviewHarness
import com.loonext.android.ui.common.ResponsivePreviews
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.FieldLabel
import com.loonext.android.ui.common.contentMaxWidth
import com.loonext.android.ui.common.isCompactHeight
import com.loonext.android.ui.common.loonextWordmark
import com.loonext.android.ui.common.touchTarget
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import com.loonext.android.ui.common.asButton
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion

/** GoTrue refuses a second email to the same address sooner than this. */
private const val RESEND_WAIT_MS = 60_000L

private const val EMAIL_CODE_LENGTH = 8

/** Codes emailed before they had eight digits. */
private const val MIN_EMAIL_CODE_LENGTH = 6

internal const val MIN_PASSWORD_LENGTH = 8

/** Said by the code screen, which clears the box when it sees it. */
private val CodeRefused = AuthError.Ours("auth.errCodeRefused")

data class AuthUiState(
    val busy: Boolean = false,
    val error: AuthError? = null,
    /** A code is in their email, so the screen asks for it. */
    val codeSent: EmailCodeType? = null,
    /** They asked for another one and it went out. */
    val codeResent: Boolean = false,
    val resendInSeconds: Int = 0,
    /** Supabase demanded a captcha — the sheet is up minting a token (#166). */
    val awaitingCaptcha: Boolean = false,
    /** Preflighted Google authorize URL waiting for a browser launch (#166). */
    val googleLaunchUrl: String? = null,
)

/**
 * The password call to replay once the captcha sheet delivers a token —
 * tokens are single-use, so every retry re-runs the ORIGINAL call with a
 * freshly minted token (sign-up keeps its display name through the loop).
 */
private sealed interface PendingAuthAction {
    /**
     * #228: a KEY, not a sentence.
     *
     * This is a plain interface property and `t()` is `@Composable`, so a
     * sentence written here could only ever be written in one language. The
     * key travels to the screen, which has a reader and therefore a language.
     */
    val fallbackKey: String

    /**
     * The code this emails, on the first time of asking. Refused for asking
     * twice in a minute, that earlier code still works.
     */
    val firstCode: EmailCodeType? get() = null

    data class SignIn(val email: String, val password: String) : PendingAuthAction {
        override val fallbackKey get() = "auth.signInFailed"
    }

    data class SignUp(
        val name: String,
        val email: String,
        val password: String,
    ) : PendingAuthAction {
        override val fallbackKey get() = "auth.signUpFailed"
        override val firstCode get() = EmailCodeType.SignUp
    }

    data class SendCode(
        val type: EmailCodeType,
        val email: String,
        val again: Boolean,
    ) : PendingAuthAction {
        override val fallbackKey get() = "auth.codeNotSent"
        override val firstCode get() = type.takeUnless { again }
    }

    data class VerifyCode(
        val type: EmailCodeType,
        val email: String,
        val code: String,
    ) : PendingAuthAction {
        override val fallbackKey get() = "auth.signInFailed"
    }
}

/**
 * #228 — why the screen is showing a red line, in a form that can be translated
 * at the point somebody reads it.
 *
 * Two shapes, because there are two AUTHORS. [Server] is a sentence the API
 * wrote and has already phrased for a person; we would be re-translating
 * somebody else's words to touch it. [Ours] is a key, because the ViewModel
 * that decides it runs outside composition and has no reader — the language
 * only exists on the screen.
 *
 * A single `String?` held both and could distinguish neither, which is why
 * every auth error on this phone was English regardless of the reader.
 */
sealed interface AuthError {
    data class Server(val text: String) : AuthError

    data class Ours(val key: String) : AuthError
}

/**
 * The server's sentence when it wrote one, otherwise our own key.
 *
 * `userMessage(locale)` returns a blank string when the failure carried nothing a
 * person could read — a network drop, a parse error — which is exactly when a
 * screen showing nothing at all is the worst outcome.
 */
internal fun authError(serverMessage: String, fallbackKey: String): AuthError =
    if (serverMessage.isBlank()) {
        AuthError.Ours(fallbackKey)
    } else {
        AuthError.Server(serverMessage)
    }

/**
 * [testPhone]: Google Play's test robot runs this phone. It may sign in to an account that exists,
 * as an app reviewer does, but it makes none and has no email sent.
 */
class AuthViewModel(
    private val authManager: AuthManager,
    private val testPhone: Boolean = false,
) : ViewModel() {
    private val _state = MutableStateFlow(AuthUiState())
    val state: StateFlow<AuthUiState> = _state

    private val google = GoogleSignIn(authManager)

    /** The call awaiting a captcha token (null = no captcha loop running). */
    private data class PendingCaptcha(
        val action: PendingAuthAction,
        val locale: String,
    )

    private var pendingCaptcha: PendingCaptcha? = null
    private var resendCountdown: Job? = null

    fun resetScreenState(): Boolean {
        if (_state.value.busy || _state.value.awaitingCaptcha) return false
        resendCountdown?.cancel()
        _state.value = _state.value.copy(
            error = null,
            codeSent = null,
            codeResent = false,
            resendInSeconds = 0,
        )
        return true
    }

    fun signIn(email: String, password: String, locale: String) =
        attempt(PendingAuthAction.SignIn(email.trim(), password), captchaToken = null, locale)

    fun signUp(name: String, email: String, password: String, locale: String) =
        attempt(
            PendingAuthAction.SignUp(name.trim(), email.trim(), password),
            captchaToken = null,
            locale,
        )

    fun sendReset(email: String, locale: String) =
        attempt(
            PendingAuthAction.SendCode(EmailCodeType.Recovery, email.trim(), again = false),
            captchaToken = null,
            locale,
        )

    fun resendCode(type: EmailCodeType, email: String, locale: String) {
        if (_state.value.resendInSeconds > 0) return
        attempt(PendingAuthAction.SendCode(type, email.trim(), again = true), captchaToken = null, locale)
    }

    fun verifyCode(type: EmailCodeType, email: String, code: String, locale: String) =
        attempt(PendingAuthAction.VerifyCode(type, email.trim(), code), captchaToken = null, locale)

    private fun onCodeSent(type: EmailCodeType, again: Boolean) {
        _state.value = _state.value.copy(codeSent = type, codeResent = again)
        resendCountdown?.cancel()
        // Counted against the clock, because Android pauses the app while they read their email.
        val resendAt = SystemClock.elapsedRealtime() + RESEND_WAIT_MS
        resendCountdown = viewModelScope.launch {
            do {
                val waitMs = (resendAt - SystemClock.elapsedRealtime()).coerceAtLeast(0)
                _state.value = _state.value.copy(resendInSeconds = ((waitMs + 999) / 1_000).toInt())
                delay(1_000)
            } while (waitMs > 0)
        }
    }

    /** Token from the captcha sheet; null = the user dismissed it. */
    fun onCaptchaResult(token: String?) {
        _state.value = _state.value.copy(awaitingCaptcha = false)
        val pending = pendingCaptcha
        if (token == null) {
            pendingCaptcha = null
            _state.value =
                _state.value.copy(error = AuthError.Ours("auth.captchaNeeded"))
            return
        }
        if (pending != null) attempt(pending.action, token, pending.locale)
    }

    fun signInWithGoogle(locale: String) {
        if (_state.value.busy) return
        if (testPhone) return refuseTestPhone()
        _state.value = _state.value.copy(busy = true, error = null)
        viewModelScope.launch {
            try {
                val url = google.begin()
                _state.value = _state.value.copy(busy = false, googleLaunchUrl = url)
            } catch (cause: Exception) {
                _state.value = _state.value.copy(
                    busy = false,
                    error = authError(cause.userMessage(locale), "auth.googleFailed"),
                )
            }
        }
    }

    /** The UI consumed [AuthUiState.googleLaunchUrl] (or found no browser). */
    fun onGoogleLaunched(launched: Boolean) {
        _state.value = _state.value.copy(
            googleLaunchUrl = null,
            error = if (launched) {
                _state.value.error
            } else {
                AuthError.Ours("auth.googleNoBrowser")
            },
        )
    }

    /**
     * Resume-time stranded-handoff check: a pending browser handoff that is
     * >10s old with no redirect delivered means the user is back without a
     * result (cancel, or a redirect that stranded in the browser). The 2s
     * grace lets an in-flight buffered redirect win the race (onNewIntent
     * runs before onResume on singleTask, but delivery hops coroutines).
     *
     * They may still be signing in over there, so this only says so. The handoff
     * stays good until it expires, and finishing in the browser signs them in.
     */
    fun onAuthScreenResumed() {
        viewModelScope.launch {
            kotlinx.coroutines.delay(2_000)
            if (_state.value.busy || _state.value.googleLaunchUrl != null) return@launch
            val pending = authManager.peekPendingOAuth() ?: return@launch
            val age = System.currentTimeMillis() - pending.createdAtMillis
            if (age > 10_000) {
                if (age > OAUTH_PENDING_TTL_MILLIS) authManager.clearPendingOAuth()
                _state.value = _state.value.copy(
                    error = AuthError.Ours("auth.googleUnfinished"),
                )
            }
        }
    }

    /** The com.loonext.android://auth-callback redirect (via AuthCallbacks). */
    fun onOAuthRedirect(uri: Uri) {
        if (_state.value.busy) return
        _state.value = _state.value.copy(busy = true, error = null)
        viewModelScope.launch {
            val failure = google.complete(
                code = uri.getQueryParameter("code"),
                state = uri.getQueryParameter("state"),
                error = uri.getQueryParameter("error"),
                errorDescription = uri.getQueryParameter("error_description"),
            )
            // Success saves the session — Root observes it and unmounts us.
            // Already an AuthError: GoogleSignIn.complete decides whether the
            // reason is the provider's sentence or one of our keys.
            _state.value = _state.value.copy(
                busy = false,
                error = failure,
            )
        }
    }

    private fun refuseTestPhone() {
        _state.value = _state.value.copy(error = AuthError.Ours("auth.testPhone"))
    }

    /**
     * Runs a password-path call. First attempt goes without a token; the
     * structural captcha rejection parks the call in [pendingCaptcha] and
     * raises the sheet. A rejection WITH a token means it expired mid-flight —
     * re-mint (the sheet comes back) rather than failing the user.
     */
    private fun attempt(action: PendingAuthAction, captchaToken: String?, locale: String) {
        if (_state.value.busy) return
        if (testPhone && (action is PendingAuthAction.SignUp || action is PendingAuthAction.SendCode)) {
            return refuseTestPhone()
        }
        _state.value = _state.value.copy(busy = true, error = null)
        viewModelScope.launch {
            try {
                when (action) {
                    is PendingAuthAction.SignIn ->
                        authManager.signIn(action.email, action.password, captchaToken)

                    is PendingAuthAction.SignUp -> {
                        val signedIn = authManager.signUp(
                            action.email, action.password, action.name, captchaToken, locale,
                        )
                        if (!signedIn) onCodeSent(EmailCodeType.SignUp, again = false)
                    }

                    is PendingAuthAction.SendCode -> {
                        when (action.type) {
                            EmailCodeType.SignUp ->
                                authManager.resendSignupConfirmation(action.email, captchaToken)
                            EmailCodeType.Recovery ->
                                authManager.sendPasswordReset(action.email, captchaToken)
                        }
                        onCodeSent(action.type, action.again)
                    }

                    is PendingAuthAction.VerifyCode -> {
                        authManager.verifyEmailCode(action.type, action.email, action.code)
                        _state.value = _state.value.copy(codeSent = null)
                    }
                }
                pendingCaptcha = null
                _state.value = _state.value.copy(busy = false)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                _state.value = _state.value.copy(busy = false)
                pendingCaptcha = null
                val code = (cause as? ApiException)?.code
                val sentEarlier = if (code == "over_email_send_rate_limit") action.firstCode else null
                when {
                    isCaptchaRejection(cause) -> {
                        pendingCaptcha = PendingCaptcha(action, locale)
                        _state.value = _state.value.copy(awaitingCaptcha = true)
                    }

                    // They signed up and left before typing the code.
                    action is PendingAuthAction.SignIn && code == "email_not_confirmed" -> attempt(
                        PendingAuthAction.SendCode(EmailCodeType.SignUp, action.email, again = false),
                        captchaToken = null,
                        locale,
                    )

                    sentEarlier != null -> onCodeSent(sentEarlier, again = false)

                    else -> _state.value = _state.value.copy(
                        error = if (code == "otp_expired") {
                            CodeRefused
                        } else {
                            authError(cause.userMessage(locale), action.fallbackKey)
                        },
                    )
                }
            }
        }
    }
}

/** `internal` so [AuthFrontDoorPreviewBody] can be asked for any of them. */
internal enum class AuthScreen(val codeType: EmailCodeType? = null) {
    Login,
    SignUp,
    Forgot,
    SignUpCode(EmailCodeType.SignUp),
    ResetCode(EmailCodeType.Recovery),
}

/**
 * The signed-out surface: login / signup / forgot-password, one calm column
 * in the paper-&-olive front-door grammar (screens 10–12).
 * Session appearance is observed upstream (Root) — success needs no callback.
 */
@Composable
fun AuthFlow(viewModel: AuthViewModel) {
    var screen by rememberSaveable { mutableStateOf(AuthScreen.Login) }
    // Leaving the code screen goes back to the form that asked for the code.
    var codeOpenedFrom by rememberSaveable { mutableStateOf(AuthScreen.Login) }
    // Held here so the forms share them, and so the code screen still knows the
    // email when Android closed this app while they were reading it.
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val locale = LocalAppLocale.current

    fun showScreen(next: AuthScreen) {
        if (viewModel.resetScreenState()) {
            if (screen.codeType == null) password = ""
            screen = next
        }
    }

    fun goBack() = showScreen(if (screen.codeType == null) AuthScreen.Login else codeOpenedFrom)

    BackHandler(enabled = screen != AuthScreen.Login, onBack = ::goBack)

    LaunchedEffect(state.codeSent) {
        val type = state.codeSent ?: return@LaunchedEffect
        if (screen.codeType == null) codeOpenedFrom = screen
        screen = AuthScreen.entries.first { it.codeType == type }
    }

    // OAuth redirects (buffered across process death by AuthCallbacks) land
    // in the ViewModel while this signed-out surface is mounted.
    DisposableEffect(viewModel) {
        AuthCallbacks.onOAuthRedirect = viewModel::onOAuthRedirect
        onDispose { AuthCallbacks.onOAuthRedirect = null }
    }

    // Hand the preflighted authorize URL to the system browser.
    LaunchedEffect(state.googleLaunchUrl) {
        val url = state.googleLaunchUrl ?: return@LaunchedEffect
        val launched = runCatching {
            context.startActivity(Intent(Intent.ACTION_VIEW, url.toUri()))
        }.isSuccess
        viewModel.onGoogleLaunched(launched)
    }

    // Stranded-handoff guard: the user came back from the browser but no
    // redirect arrived (canceled, or a misconfigured redirect stranded the
    // browser on the website). Surface honest copy instead of silence.
    LifecycleResumeEffect(viewModel) {
        viewModel.onAuthScreenResumed()
        onPauseOrDispose { }
    }

    if (state.awaitingCaptcha) {
        CaptchaSheet(onResult = viewModel::onCaptchaResult)
    }

    AuthColumn {
        when (screen) {
            AuthScreen.Login -> LoginForm(
                busy = state.busy,
                error = state.error,
                email = email,
                onEmail = { email = it },
                password = password,
                onPassword = { password = it },
                onSubmit = { viewModel.signIn(email, password, locale) },
                onGoogle = { viewModel.signInWithGoogle(locale) },
                onForgot = { showScreen(AuthScreen.Forgot) },
                onSignUp = { showScreen(AuthScreen.SignUp) },
            )

            AuthScreen.SignUp -> SignUpForm(
                busy = state.busy,
                error = state.error,
                name = name,
                onName = { name = it },
                email = email,
                onEmail = { email = it },
                password = password,
                onPassword = { password = it },
                onSubmit = { viewModel.signUp(name, email, password, locale) },
                onGoogle = { viewModel.signInWithGoogle(locale) },
                onLogin = ::goBack,
            )

            AuthScreen.Forgot -> ForgotForm(
                busy = state.busy,
                error = state.error,
                email = email,
                onEmail = { email = it },
                onSubmit = { viewModel.sendReset(email, locale) },
                onLogin = ::goBack,
            )

            AuthScreen.SignUpCode, AuthScreen.ResetCode -> screen.codeType?.let { type ->
                CodeForm(
                    type = type,
                    email = email.trim(),
                    busy = state.busy,
                    error = state.error,
                    resent = state.codeResent,
                    resendInSeconds = state.resendInSeconds,
                    onSubmit = { code -> viewModel.verifyCode(type, email, code, locale) },
                    onResend = { viewModel.resendCode(type, email, locale) },
                    onBack = ::goBack,
                )
            }
        }
    }
}

/**
 * The column every signed-out screen sits in.
 *
 * Keyboard: MainActivity's PreShellHost pads the ime for EVERY signed-out
 * surface (#199) - no local imePadding here. The scroll plus foundation's
 * focus relocation brings the focused field above the keyboard.
 * #180: the front door already scrolls at any height; additionally cap +
 * centre the column on wide viewports (tablets, foldables) so the form
 * doesn't stretch, and trim the top gap on short/landscape viewports.
 */
@Composable
internal fun AuthColumn(content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .contentMaxWidth(460.dp)
            .statusBarsPadding()
            .padding(horizontal = 24.dp)
            .padding(top = if (isCompactHeight()) 8.dp else 18.dp, bottom = 24.dp),
        content = content,
    )
}

/** Text wordmark (#206): 'Loonext' with the second o in the accent. */
@Composable
private fun Wordmark() {
    Text(
        loonextWordmark(),
        modifier = Modifier.semantics { heading() },
        style = MaterialTheme.typography.titleLarge.copy(
            fontSize = 32.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = (-0.02).em,
        ),
        color = MaterialTheme.colorScheme.onBackground,
    )
}

/** The Bricolage front-door headline + one muted supporting line. */
@Composable
internal fun Headline(title: String, body: String?) {
    Text(
        title,
        modifier = Modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineMedium.copy(
            fontSize = 28.sp,
            lineHeight = 34.sp,
        ),
        color = MaterialTheme.colorScheme.onBackground,
    )
    if (body != null) {
        Text(
            body,
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.sp, lineHeight = 19.5.sp),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 8.dp),
        )
    }
}

/** 44dp paper circle back button (auth sub-screens). */
@Composable
private fun BackCircle(contentDescription: String, onClick: () -> Unit) {
    PaperIconButton(
        icon = Icons.AutoMirrored.Outlined.ArrowBack,
        contentDescription = contentDescription,
        onClick = onClick,
    )
}

/** SSO above the email form (mirrors the web's §1.7 front-door layout). */
@Composable
private fun SsoBlock(busy: Boolean, onGoogle: () -> Unit) {
    GoogleSignInButton(busy = busy, onClick = onGoogle)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth().padding(vertical = 14.dp),
    ) {
        HorizontalDivider(Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
        Text(
            t("auth.or"),
            style = MaterialTheme.typography.labelSmall.copy(
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
            ),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 10.dp),
        )
        HorizontalDivider(Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
    }
}

/** Paper-pill input: its name over a rounded-16 field. */
@Composable
internal fun AuthField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    autofill: ContentType,
    modifier: Modifier = Modifier,
    keyboardType: KeyboardType = KeyboardType.Text,
    isPassword: Boolean = false,
    helper: String? = null,
    /** What the keyboard's Go key does. Without it the key moves to the next field. */
    onGo: (() -> Unit)? = null,
) {
    var showPassword by rememberSaveable { mutableStateOf(false) }
    Column(modifier.fillMaxWidth()) {
        FieldLabel(
            label,
            modifier = Modifier
                .padding(start = 4.dp, end = 4.dp, bottom = 6.dp)
                // The field below carries this word as its own name, so the screen
                // reader stopped on the same label twice.
                .semantics { hideFromAccessibility() },
        )
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.surfaceContainerHigh),
        ) {
            Row(
                Modifier.padding(start = 15.dp, end = if (isPassword) 3.dp else 15.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    singleLine = true,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(
                        fontSize = 14.sp,
                        color = MaterialTheme.colorScheme.onSurface,
                    ),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.onSurface),
                    keyboardOptions = KeyboardOptions(
                        keyboardType = keyboardType,
                        imeAction = if (onGo == null) ImeAction.Next else ImeAction.Go,
                    ),
                    keyboardActions = KeyboardActions(onGo = { onGo?.invoke() }),
                    visualTransformation = if (isPassword && !showPassword) {
                        PasswordVisualTransformation()
                    } else {
                        VisualTransformation.None
                    },
                    // The label above is a separate Text, so without this a screen
                    // reader lands on an unnamed edit box.
                    modifier = Modifier.weight(1f).semantics {
                        contentDescription = label
                        contentType = autofill
                    },
                    // The padding lives inside the field, so a tap anywhere in the
                    // 46dp pill focuses it. Outside, only the 20dp line took the tap.
                    decorationBox = { field ->
                        Box(Modifier.heightIn(min = 46.dp), contentAlignment = Alignment.CenterStart) {
                            field()
                        }
                    },
                )
                if (isPassword) {
                    // A 48dp target around the 16dp glyph, announced as a button: a bare
                    // clickable icon is read as an image.
                    Box(
                        Modifier
                            .touchTarget()
                            .size(24.dp)
                            .clickable(role = Role.Button) { showPassword = !showPassword },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                            contentDescription =
                                if (showPassword) t("auth.hidePassword") else t("auth.showPassword"),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(IconSize.Default),
                        )
                    }
                }
            }
        }
        if (helper != null) {
            Text(
                helper,
                style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 4.dp, top = 5.dp),
            )
        }
    }
}

/** Ink pill primary button with the lime arrow puck. */
@Composable
internal fun InkPillButton(
    text: String,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        enabled = enabled,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.primary,
        contentColor = MaterialTheme.colorScheme.onPrimary,
        modifier = modifier
            .fillMaxWidth()
            .alpha(if (enabled) 1f else 0.55f)
            .asButton(),
    ) {
        Row(
            Modifier.padding(start = 22.dp, top = 8.dp, bottom = 8.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text,
                style = MaterialTheme.typography.titleMedium.copy(
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                ),
                modifier = Modifier.weight(1f),
            )
            Box(
                Modifier
                    .size(42.dp)
                    .background(MaterialTheme.colorScheme.tertiary, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.AutoMirrored.Outlined.ArrowForward,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onTertiary,
                    modifier = Modifier.size(IconSize.Default),
                )
            }
        }
    }
}

@Composable
private fun LoginForm(
    busy: Boolean,
    error: AuthError?,
    email: String,
    onEmail: (String) -> Unit,
    password: String,
    onPassword: (String) -> Unit,
    onSubmit: () -> Unit,
    onGoogle: () -> Unit,
    onForgot: () -> Unit,
    onSignUp: () -> Unit,
) {
    val canSignIn = !busy && email.isNotBlank() && password.isNotBlank()
    Spacer(Modifier.height(18.dp))
    Wordmark()
    Spacer(Modifier.height(28.dp))
    SsoBlock(busy = busy, onGoogle = onGoogle)
    AuthField(
        label = t("auth.email"),
        value = email,
        onValueChange = onEmail,
        autofill = ContentType.Username + ContentType.EmailAddress,
        keyboardType = KeyboardType.Email,
    )
    Spacer(Modifier.height(12.dp))
    AuthField(
        label = t("auth.password"),
        value = password,
        onValueChange = onPassword,
        autofill = ContentType.Password,
        keyboardType = KeyboardType.Password,
        isPassword = true,
        onGo = { if (canSignIn) onSubmit() },
    )
    ErrorLine(error)
    Spacer(Modifier.height(14.dp))
    InkPillButton(
        text = if (busy) t("auth.signingIn") else t("auth.signIn"),
        enabled = canSignIn,
        onClick = onSubmit,
    )
    Spacer(Modifier.height(10.dp))
    FlowRow(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    ) {
        SecondaryButton(onClick = onForgot, compact = true) { Text(t("auth.forgotPassword")) }
        SecondaryButton(onClick = onSignUp, compact = true) { Text(t("auth.createAccount")) }
    }
}

@Composable
private fun SignUpForm(
    busy: Boolean,
    error: AuthError?,
    name: String,
    onName: (String) -> Unit,
    email: String,
    onEmail: (String) -> Unit,
    password: String,
    onPassword: (String) -> Unit,
    onSubmit: () -> Unit,
    onGoogle: () -> Unit,
    onLogin: () -> Unit,
) {
    val canSignUp = !busy && name.isNotBlank() && email.isNotBlank() && password.length >= MIN_PASSWORD_LENGTH
    BackCircle(contentDescription = t("auth.backToSignIn"), onClick = onLogin)
    Spacer(Modifier.height(26.dp))
    Headline(title = t("auth.signUpTitle"), body = null)
    Spacer(Modifier.height(24.dp))
    SsoBlock(busy = busy, onGoogle = onGoogle)
    AuthField(
        label = t("auth.yourName"),
        value = name,
        onValueChange = onName,
        autofill = ContentType.PersonFullName,
    )
    Spacer(Modifier.height(12.dp))
    AuthField(
        label = t("auth.email"),
        value = email,
        onValueChange = onEmail,
        autofill = ContentType.NewUsername + ContentType.EmailAddress,
        keyboardType = KeyboardType.Email,
    )
    Spacer(Modifier.height(12.dp))
    AuthField(
        label = t("auth.password"),
        value = password,
        onValueChange = onPassword,
        autofill = ContentType.NewPassword,
        keyboardType = KeyboardType.Password,
        isPassword = true,
        helper = t("auth.passwordHelper"),
        onGo = { if (canSignUp) onSubmit() },
    )
    ErrorLine(error)
    Spacer(Modifier.height(14.dp))
    InkPillButton(
        text = if (busy) t("auth.creatingAccount") else t("auth.createAccount"),
        enabled = canSignUp,
        onClick = onSubmit,
    )
    Spacer(Modifier.height(12.dp))
    LegalLine()
}

/** What creating an account agrees to. Each document's name opens it. */
@Composable
private fun LegalLine() {
    val terms = t("auth.legalTerms")
    val usePolicy = t("auth.legalUsePolicy")
    val sentence = t("auth.legal", "terms" to terms, "policy" to usePolicy)
    val underlined = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
    Text(
        buildAnnotatedString {
            append(sentence)
            for ((name, page) in listOf(terms to t("auth.legalTermsPage"), usePolicy to t("auth.legalUsePolicyPage"))) {
                val start = sentence.indexOf(name)
                addLink(LinkAnnotation.Url(page, underlined), start, start + name.length)
            }
        },
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun ForgotForm(
    busy: Boolean,
    error: AuthError?,
    email: String,
    onEmail: (String) -> Unit,
    onSubmit: () -> Unit,
    onLogin: () -> Unit,
) {
    BackCircle(contentDescription = t("auth.backToSignIn"), onClick = onLogin)
    Spacer(Modifier.height(26.dp))
    Headline(
        title = t("auth.resetTitle"),
        body = t("auth.resetBody"),
    )
    Spacer(Modifier.height(24.dp))
    val canSend = !busy && email.isNotBlank()
    AuthField(
        label = t("auth.email"),
        value = email,
        onValueChange = onEmail,
        autofill = ContentType.Username + ContentType.EmailAddress,
        keyboardType = KeyboardType.Email,
        onGo = { if (canSend) onSubmit() },
    )
    ErrorLine(error)
    Spacer(Modifier.height(14.dp))
    InkPillButton(
        text = if (busy) t("auth.sending") else t("auth.sendCode"),
        enabled = canSend,
        onClick = onSubmit,
    )
}

/** The code we emailed, typed here so nobody has to open a link. */
@Composable
private fun CodeForm(
    type: EmailCodeType,
    email: String,
    busy: Boolean,
    error: AuthError?,
    resent: Boolean,
    resendInSeconds: Int,
    onSubmit: (String) -> Unit,
    onResend: () -> Unit,
    onBack: () -> Unit,
) {
    var code by rememberSaveable { mutableStateOf("") }
    val canCheck = !busy && code.length >= MIN_EMAIL_CODE_LENGTH
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    // A refused code leaves an empty box for the next one.
    LaunchedEffect(error) {
        if (error == CodeRefused) code = ""
    }

    BackCircle(contentDescription = t("auth.useAnotherEmail"), onClick = onBack)
    Spacer(Modifier.height(26.dp))
    Headline(
        title = t("auth.codeTitle"),
        body = when (type) {
            EmailCodeType.SignUp -> t("auth.codeSentTo", "email" to email)
            EmailCodeType.Recovery -> t("auth.resetCodeSentTo", "email" to email)
        },
    )
    Spacer(Modifier.height(24.dp))
    AuthField(
        label = t("auth.emailedCodeLabel"),
        modifier = Modifier.focusRequester(focus),
        value = code,
        onValueChange = { typed ->
            val digits = typed.filter(Char::isDigit).take(EMAIL_CODE_LENGTH)
            if (digits != code) {
                code = digits
                if (digits.length == EMAIL_CODE_LENGTH) onSubmit(digits)
            }
        },
        autofill = ContentType.SmsOtpCode,
        keyboardType = KeyboardType.Number,
        onGo = { if (canCheck) onSubmit(code) },
    )
    ErrorLine(error)
    Spacer(Modifier.height(14.dp))
    InkPillButton(
        text = if (busy) t("auth.checking") else t("auth.mfaContinue"),
        enabled = canCheck,
        onClick = { onSubmit(code) },
    )
    Spacer(Modifier.height(18.dp))
    Text(
        if (resent) t("auth.codeResent") else t("auth.codeCheckSpam"),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
    )
    SecondaryButton(
        onClick = onResend,
        enabled = resendInSeconds == 0 && !busy,
        compact = true,
        modifier = Modifier.fillMaxWidth().wrapContentWidth(),
    ) {
        Text(
            if (resendInSeconds > 0) {
                t("auth.codeResendIn", "seconds" to resendInSeconds.toString())
            } else {
                t("auth.codeResend")
            },
        )
    }
}

@Composable
internal fun ErrorLine(error: AuthError?) {
    if (error != null) {
        Spacer(Modifier.height(10.dp))
        Text(
            // Resolved HERE, which is the whole point of the type: this is the
            // first place in the flow that knows who is reading.
            when (error) {
                is AuthError.Server -> error.text
                is AuthError.Ours -> t(error.key)
            },
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
        )
    }
}

/**
 * #180 responsive proof: the real sign-in front door laid out at every ratio
 * (square cover display, small phone, tall 21:9, landscape, tablet). The scroll
 * keeps every control reachable; the max-width cap centres it on wide screens.
 */
@ResponsivePreviews
@Composable
private fun AuthFlowPreview() {
    PreviewHarness { AuthFrontDoorPreviewBody() }
}

/**
 * #218 contrast proof: the signed-out front door in BOTH themes. The founder
 * saw dark ink text on a dark background in light mode because the pre-shell
 * host painted no background of its own (fixed in MainActivity's PreShellHost).
 * PreviewHarness paints the themed background the same way, so a regression in
 * either scheme's text-on-background contrast is visible here at a glance.
 */
@Preview(name = "Auth · light", uiMode = Configuration.UI_MODE_NIGHT_NO, showBackground = true, heightDp = 900)
@Preview(name = "Auth · dark", uiMode = Configuration.UI_MODE_NIGHT_YES, showBackground = true, heightDp = 900)
@Composable
private fun AuthFlowThemePreview() {
    PreviewHarness { AuthFrontDoorPreviewBody() }
}

/**
 * The front door with no ViewModel behind it: one of its screens, in the same
 * column [AuthFlow] puts them in.
 *
 * `internal` rather than private so `AuthFrenchRenderTest` can photograph
 * exactly what the IDE preview draws. A test that built its own column would be
 * a second arrangement of this screen, free to agree with the real one on the
 * day it was written and drift after — and the thing being checked here is
 * whether the words FIT, which is a property of the arrangement.
 */
@Composable
internal fun AuthFrontDoorPreviewBody(screen: AuthScreen = AuthScreen.Login) {
    AuthColumn {
        when (screen) {
            AuthScreen.Login -> LoginForm(
                busy = false,
                error = null,
                email = "",
                onEmail = {},
                password = "",
                onPassword = {},
                onSubmit = {},
                onGoogle = {},
                onForgot = {},
                onSignUp = {},
            )

            AuthScreen.SignUp -> SignUpForm(
                busy = false,
                error = null,
                name = "",
                onName = {},
                email = "",
                onEmail = {},
                password = "",
                onPassword = {},
                onSubmit = {},
                onGoogle = {},
                onLogin = {},
            )

            AuthScreen.Forgot -> ForgotForm(
                busy = false,
                error = null,
                email = "",
                onEmail = {},
                onSubmit = {},
                onLogin = {},
            )

            AuthScreen.SignUpCode, AuthScreen.ResetCode -> CodeForm(
                type = screen.codeType!!,
                email = "sam@harbourpainting.test",
                busy = false,
                error = null,
                resent = false,
                resendInSeconds = 42,
                onSubmit = {},
                onResend = {},
                onBack = {},
            )
        }
    }
}
