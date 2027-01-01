package com.loonext.android.features.settings

import android.content.Context
import com.loonext.android.AppGraph
import com.loonext.android.core.auth.PasskeyStep

/** What this person can prove it's them with: the factor to ask for each way. */
internal data class SecondFactors(val passkey: String? = null, val code: String? = null)

internal suspend fun SettingsRepository.secondFactors(): SecondFactors {
    val factors = mfa().factors
    return SecondFactors(
        passkey = factors.firstOrNull { it.type == FACTOR_PASSKEY }?.id,
        code = factors.firstOrNull { it.type == FACTOR_AUTHENTICATOR }?.id,
    )
}

private suspend fun AppGraph.accessToken(): String =
    api.freshSession()?.accessToken ?: error("signed out")

/** Asks this phone for the passkey. Throws when it proved nothing, and closing the sheet does. */
internal suspend fun AppGraph.proveWithPasskey(
    context: Context,
    factorId: String,
    ask: suspend (Context, String) -> PasskeyResult,
) {
    val token = accessToken()
    val challenge = supabaseAuth.challengeWebauthn(token, factorId, WEBAUTHN_RP_ID, PasskeyStep.USE)
    val answer = (ask(context, challenge.optionsJson) as? PasskeyResult.Answered)?.responseJson
        ?: error("the passkey did not answer")
    val next = supabaseAuth.verifyWebauthn(
        token, factorId, challenge.challengeId, WEBAUTHN_RP_ID, PasskeyStep.USE, answer,
    )
    sessionStore.save(next.toSession())
}
