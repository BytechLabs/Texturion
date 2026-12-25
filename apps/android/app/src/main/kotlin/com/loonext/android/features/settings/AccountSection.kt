package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.BuildConfig
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.features.auth.AuthField
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.Segment
import com.loonext.android.ui.common.SegmentedControl
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.launch

/** Apple makes the addresses at this domain and forwards them, so nobody can change one. */
private const val APPLE_RELAY_DOMAIN = "@privaterelay.appleid.com"

private const val PASSWORD_MIN = 8

private enum class SigningInForm { Email, Password }

/** Your name and language, how you sign in, your calendar, and leaving. */
@Composable
fun AccountSection(
    scope: SettingsScope,
    workspaceName: String,
    onSignOut: () -> Unit,
    onOpenSetting: (SettingsSection, String) -> Unit,
) {
    val authClient = remember(scope.graph) {
        SettingsAuthClient(
            client = scope.graph.http,
            supabaseUrl = scope.graph.supabaseUrl,
            publishableKey = BuildConfig.SUPABASE_PUBLISHABLE_KEY,
        )
    }
    ProfileCard(scope)
    SigningInCard(scope, authClient)
    CalendarFeedCard(scope)
    LeavingCard(scope, workspaceName, onSignOut, onOpenSetting)
}

@Composable
private fun ProfileCard(scope: SettingsScope) {
    SettingsCard(title = t("account.profileTitle"), anchor = "display-name") {
        NameSetting(scope)
        Spacer(Modifier.height(SETTING_GAP))
        SettingsRowAnchor("your-language") { LanguageSetting(scope) }
        Spacer(Modifier.height(SETTING_GAP))
        SettingsRowAnchor("theme") { ThemeSetting(scope) }
    }
}

@Composable
private fun NameSetting(scope: SettingsScope) {
    var savedName by remember { mutableStateOf(scope.me.display_name) }
    var name by remember { mutableStateOf(savedName) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val trimmed = name.trim()
    val changed = trimmed != savedName
    val valid = trimmed.length in 1..80

    fun save() {
        error = null
        saving = true
        coroutines.launch {
            try {
                scope.graph.meRepo.updateDisplayName(trimmed)
                savedName = trimmed
                scope.reloadMe()
                scope.showMessage(AppStrings.translate(locale, "account.nameSaved"))
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    OutlinedTextField(
        value = name,
        onValueChange = { name = it },
        modifier = Modifier.fillMaxWidth(),
        enabled = !saving,
        label = { Text(t("account.name")) },
        singleLine = true,
        isError = changed && !valid,
        supportingText = if (changed && !valid) {
            { Text(t("settingsMore.nameLength")) }
        } else {
            null
        },
    )
    InlineError(error, Modifier.announcesChanges())
    if (changed && valid) {
        Button(onClick = ::save, enabled = !saving, modifier = Modifier.padding(top = 10.dp)) {
            Text(if (saving) t("common.saving") else t("common.save"))
        }
    }
}

@Composable
private fun LanguageSetting(scope: SettingsScope) {
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    // The setting the whole app reads its language from, so this field and the app always agree.
    val chosen by scope.graph.prefs.uiLocale.collectAsState(initial = null)

    fun choose(value: String?) {
        if (value == chosen) return
        failed = false
        saving = true
        coroutines.launch {
            try {
                // Server first: this phone must not show a language the person's other devices never get.
                scope.graph.meRepo.updateLocale(value)
                scope.graph.prefs.setUiLocale(value)
                haptics.confirm()
            } catch (_: Exception) {
                failed = true
            } finally {
                saving = false
            }
        }
    }

    LabelAndHint(t("account.language"), t("account.languageHint"))
    SelectField(
        // A language this build has not heard of still shows as the chosen one.
        options = (listOf<String?>(null) + MessageLocale.ALL + chosen).distinct().map { value ->
            SelectOption(value, value?.let(MessageLocale::label) ?: t("account.languageSameAsPhone"))
        },
        selected = chosen,
        onSelect = ::choose,
        enabled = !saving,
        label = t("account.language"),
        fillWidth = true,
    )
    InlineError(t("account.languageFailed").takeIf { failed }, Modifier.announcesChanges())
}

@Composable
private fun ThemeSetting(scope: SettingsScope) {
    val theme by scope.graph.prefs.theme.collectAsState(initial = "system")
    val coroutines = rememberCoroutineScope()

    val themes = listOf(
        "system" to t("account.themeSystem"),
        "light" to t("account.themeLight"),
        "dark" to t("account.themeDark"),
    )
    fun choose(value: String) {
        coroutines.launch { scope.graph.prefs.setTheme(value) }
    }

    LabelAndHint(t("account.theme"))
    // Three words don't fit side by side in large text on a narrow phone.
    if (LocalDensity.current.fontScale > 1.3f) {
        SelectField(
            options = themes.map { (value, label) -> SelectOption(value, label) },
            selected = theme,
            onSelect = ::choose,
            label = t("account.theme"),
            fillWidth = true,
        )
    } else {
        SegmentedControl(
            segments = themes.map { (value, label) -> Segment(value, label) },
            selected = theme,
            onSelect = ::choose,
            fill = true,
            labelPadding = 4.dp,
        )
    }
}

/** Only one form is open at a time, so there is only one filled button. */
@Composable
private fun SigningInCard(scope: SettingsScope, authClient: SettingsAuthClient) {
    var openForm by remember { mutableStateOf<SigningInForm?>(null) }

    fun setOpen(form: SigningInForm, open: Boolean) {
        if (open) openForm = form else if (openForm == form) openForm = null
    }

    SettingsCard(title = t("account.signingInTitle"), anchor = "change-email") {
        EmailRow(
            scope,
            authClient,
            editing = openForm == SigningInForm.Email,
            onEditingChange = { setOpen(SigningInForm.Email, it) },
        )
        RowDivider()
        SettingsRowAnchor("change-password") {
            PasswordRow(
                scope,
                authClient,
                editing = openForm == SigningInForm.Password,
                onEditingChange = { setOpen(SigningInForm.Password, it) },
            )
        }
        RowDivider()
        SettingsRowAnchor("two-factor") { TwoFactorRow(scope) }
    }
}

@Composable
private fun EmailRow(
    scope: SettingsScope,
    authClient: SettingsAuthClient,
    editing: Boolean,
    onEditingChange: (Boolean) -> Unit,
) {
    val email by produceState<String?>(initialValue = null) {
        scope.graph.sessionStore.session.collect { value = it?.email }
    }
    val isRelay = email?.endsWith(APPLE_RELAY_DOMAIN, ignoreCase = true) == true
    var newEmail by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    fun submit() {
        val trimmed = newEmail.trim()
        if (!trimmed.contains('@') || trimmed.length < 3) {
            error = AppStrings.translate(locale, "settingsMore.enterNewEmail")
            return
        }
        saving = true
        error = null
        coroutines.launch {
            try {
                authClient.updateEmail(freshAccessToken(scope, locale), trimmed, locale)
                sent = true
                onEditingChange(false)
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    SettingRow(
        label = t("account.email"),
        hint = email?.ifBlank { null },
        control = if (editing || isRelay) {
            null
        } else {
            {
                RowButton(
                    text = t("account.change"),
                    spokenAs = t("account.changeEmail"),
                    onClick = {
                        newEmail = ""
                        sent = false
                        error = null
                        onEditingChange(true)
                    },
                )
            }
        },
    ) {
        if (isRelay) ReadOnlyLine(t("settings.emailRelayNote"))
        if (sent) ReadOnlyLine(t("settingsMore.emailConfirmSent"), Modifier.announcesChanges())
        if (editing) {
            AuthField(
                label = t("settingsMore.newEmail"),
                value = newEmail,
                onValueChange = { newEmail = it },
                autofill = ContentType.EmailAddress,
                modifier = Modifier.focusOnOpen().padding(top = 8.dp),
                keyboardType = KeyboardType.Email,
                onGo = { if (!saving && newEmail.isNotBlank()) submit() },
            )
            InlineError(error, Modifier.announcesChanges())
            FormButtons(
                submitLabel = if (saving) t("settingsMore.sending") else t("account.changeEmail"),
                canSubmit = newEmail.isNotBlank(),
                saving = saving,
                onSubmit = ::submit,
                onCancel = { onEditingChange(false) },
            )
        }
    }
}

@Composable
private fun PasswordRow(
    scope: SettingsScope,
    authClient: SettingsAuthClient,
    editing: Boolean,
    onEditingChange: (Boolean) -> Unit,
) {
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var codeNeeded by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    val hasPassword = scope.me.has_password
    val action = t(if (hasPassword) "account.changePassword" else "account.addPassword")
    val canSubmit = password.isNotEmpty() && (!codeNeeded || code.isNotBlank())

    fun clear() {
        password = ""
        code = ""
        codeNeeded = false
        error = null
    }

    fun close() {
        clear()
        onEditingChange(false)
    }

    suspend fun emailCode() {
        try {
            authClient.requestReauthenticationNonce(freshAccessToken(scope, locale), locale)
            code = ""
            codeNeeded = true
            error = null
        } catch (cause: Exception) {
            error = cause.userMessage(locale)
        }
    }

    fun submit() {
        if (password.length < PASSWORD_MIN) {
            error = AppStrings.translate(locale, "settingsMore.passwordTooShort")
            return
        }
        saving = true
        error = null
        coroutines.launch {
            try {
                authClient.updatePassword(
                    accessToken = freshAccessToken(scope, locale),
                    password = password,
                    nonce = code.trim().ifEmpty { null },
                    locale = locale,
                )
                close()
                scope.showMessage(
                    AppStrings.translate(
                        locale,
                        if (hasPassword) "settingsMore.passwordUpdated" else "settings.passwordSet",
                    ),
                )
                scope.reloadMe()
            } catch (cause: Exception) {
                val reason = (cause as? ApiException)?.code
                if (reason == REAUTHENTICATION_NEEDED && !codeNeeded) {
                    // The server wants a fresh proof of who this is: it emails a code, sent with the next try.
                    emailCode()
                    return@launch
                }
                if (reason == "same_password") {
                    // The server spent the code on this attempt, so the next one asks for another.
                    code = ""
                    codeNeeded = false
                }
                error = cause.userMessage(locale)
            } finally {
                saving = false
            }
        }
    }

    SettingRow(
        label = t("account.password"),
        hint = linkedAccountsName(scope.me.linked_accounts)?.let { accounts ->
            t(if (hasPassword) "account.alsoSignsInWith" else "account.signsInWith", "accounts" to accounts)
        },
        control = if (editing) {
            null
        } else {
            {
                RowButton(
                    text = t(if (hasPassword) "account.change" else "account.add"),
                    spokenAs = action,
                    onClick = {
                        clear()
                        onEditingChange(true)
                    },
                )
            }
        },
    ) {
        if (editing) {
            AuthField(
                label = t("settingsMore.newPassword"),
                value = password,
                onValueChange = { password = it },
                autofill = ContentType.NewPassword,
                modifier = Modifier.focusOnOpen().padding(top = 8.dp),
                keyboardType = KeyboardType.Password,
                isPassword = true,
                helper = t("auth.passwordHelper"),
                onGo = { if (canSubmit && !saving) submit() },
            )
            if (codeNeeded) {
                ReadOnlyLine(
                    t("settingsMore.reauthCodeNote"),
                    Modifier.padding(vertical = 8.dp).announcesChanges(),
                )
                AuthField(
                    label = t("settingsMore.codeFromEmail"),
                    value = code,
                    onValueChange = { code = it },
                    autofill = ContentType.SmsOtpCode,
                    keyboardType = KeyboardType.Number,
                    onGo = { if (canSubmit && !saving) submit() },
                )
            }
            InlineError(error, Modifier.announcesChanges())
            if (codeNeeded) {
                SecondaryButton(
                    onClick = {
                        saving = true
                        coroutines.launch {
                            emailCode()
                            saving = false
                        }
                    },
                    enabled = !saving,
                    modifier = Modifier.padding(top = 8.dp),
                ) { Text(t("auth.codeResend")) }
            }
            FormButtons(
                submitLabel = if (saving) t("common.saving") else action,
                canSubmit = canSubmit,
                saving = saving,
                onSubmit = ::submit,
                onCancel = ::close,
            )
        }
    }
}

private suspend fun freshAccessToken(scope: SettingsScope, locale: String): String =
    scope.graph.api.freshSession()?.accessToken
        ?: throw ApiException(
            ApiErrorCode.UNAUTHORIZED,
            AppStrings.translate(locale, "settingsMore.signedOut"),
            401,
        )

/** Puts the cursor in the field a press has just opened. */
@Composable
private fun Modifier.focusOnOpen(): Modifier {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    return focusRequester(focus)
}

@Composable
private fun FormButtons(
    submitLabel: String,
    canSubmit: Boolean,
    saving: Boolean,
    onSubmit: () -> Unit,
    onCancel: () -> Unit,
) {
    ButtonFlow(Modifier.padding(top = 8.dp)) {
        Button(onClick = onSubmit, enabled = canSubmit && !saving) { Text(submitLabel) }
        SecondaryButton(onClick = onCancel, enabled = !saving) { Text(t("common.cancel")) }
    }
}

/** [spokenAs] says what the button changes, for somebody who hears the button without its row. */
@Composable
private fun RowButton(text: String, spokenAs: String, onClick: () -> Unit) {
    SecondaryButton(
        onClick = onClick,
        modifier = Modifier.semantics { contentDescription = spokenAs },
        compact = true,
    ) { Text(text) }
}

/** "Google", "Google or Apple", or null for somebody who only has a password. */
@Composable
private fun linkedAccountsName(accounts: List<String>): String? {
    val google = "google" in accounts
    val apple = "apple" in accounts
    return when {
        google && apple -> t("settings.signInGoogleOrApple")
        google -> "Google"
        apple -> "Apple"
        else -> null
    }
}

@Composable
private fun LeavingCard(
    scope: SettingsScope,
    workspaceName: String,
    onSignOut: () -> Unit,
    onOpenSetting: (SettingsSection, String) -> Unit,
) {
    var signingOut by remember { mutableStateOf(false) }

    SettingsCard(title = t("account.leavingTitle"), anchor = "sign-out") {
        SettingRow(
            label = t("account.thisPhone"),
            control = {
                SecondaryButton(
                    onClick = {
                        signingOut = true
                        onSignOut()
                    },
                    enabled = !signingOut,
                    compact = true,
                ) { Text(t(if (signingOut) "account.signingOut" else "account.signOut")) }
            },
        )
        // An owner hands the workspace over or closes it instead, so it is never left without one.
        if (scope.role != MemberRole.OWNER) {
            RowDivider()
            SettingsRowAnchor("leave-workspace") {
                LeaveWorkspaceRow(scope, workspaceName, onLeft = onSignOut)
            }
        }
        RowDivider()
        SettingsRowAnchor("delete-account") {
            DeleteAccountRow(scope, onDeleted = onSignOut, onOpenSetting = onOpenSetting)
        }
    }
}
