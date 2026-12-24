package com.loonext.android.features.auth

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.net.ApiException
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** What a reset code opens: they are signed in, and the password is still the one they forgot. */
@Composable
fun NewPasswordScreen(graph: AppGraph, onDone: () -> Unit, onSignOut: () -> Unit) {
    var password by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<AuthError?>(null) }
    var needsFactor by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current

    // Somebody in no workspace gets this far without their authenticator being asked for.
    if (needsFactor) {
        MfaGate(
            graph = graph,
            enrolmentRequired = false,
            onSatisfied = { needsFactor = false },
            onSignOut = onSignOut,
        )
        return
    }

    fun save() {
        saving = true
        error = null
        scope.launch {
            try {
                val session = graph.api.freshSession() ?: return@launch
                graph.supabaseAuth.setPassword(session.accessToken, password)
                onDone()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                when ((cause as? ApiException)?.code) {
                    // They remembered it after all: what they typed is their password.
                    "same_password" -> onDone()
                    "insufficient_aal" -> needsFactor = true
                    else -> error = authError(cause.userMessage(locale), "auth.newPasswordFailed")
                }
            } finally {
                saving = false
            }
        }
    }

    AuthColumn {
        Spacer(Modifier.height(26.dp))
        Headline(title = t("auth.newPasswordTitle"), body = null)
        Spacer(Modifier.height(24.dp))
        AuthField(
            label = t("auth.newPassword"),
            value = password,
            onValueChange = { password = it },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            isPassword = true,
            helper = t("auth.passwordHelper"),
        )
        ErrorLine(error)
        Spacer(Modifier.height(14.dp))
        InkPillButton(
            text = if (saving) t("common.saving") else t("auth.savePassword"),
            enabled = !saving && password.length >= 8,
            onClick = ::save,
        )
        Spacer(Modifier.height(10.dp))
        QuietAction(t("auth.notNow"), enabled = !saving, onClick = onDone)
    }
}
