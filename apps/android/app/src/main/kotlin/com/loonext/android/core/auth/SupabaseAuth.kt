package com.loonext.android.core.auth

import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.net.URLEncoder
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

/** GoTrue's refusals that say what to do next, in the reader's language. */
internal val AUTH_REFUSALS = mapOf(
    "invalid_credentials" to "auth.errInvalidCredentials",
    "user_already_exists" to "auth.errEmailTaken",
    "email_exists" to "auth.errEmailTaken",
    "weak_password" to "auth.errWeakPassword",
    "same_password" to "auth.errSamePassword",
    "otp_expired" to "auth.errCodeRefused",
    "reauthentication_not_valid" to "auth.errCodeRefused",
    "over_request_rate_limit" to "auth.errTooManyAttempts",
    "over_email_send_rate_limit" to "auth.errTooManyAttempts",
)

/**
 * #473 — what the server asks this phone to do with a passkey.
 *
 * [optionsJson] is the server's standard passkey options JSON, verbatim. It is a String rather than a parsed object on purpose: this app is
 * a courier between GoTrue and Credential Manager, and every field it re-encodes
 * is a field it can corrupt.
 */
data class WebauthnChallenge(
    val challengeId: String,
    val optionsJson: String,
)

/** Making a passkey, or using one that was made before. */
enum class PasskeyStep(val wire: String) { CREATE("create"), USE("request") }

@Serializable
data class AuthUser(
    val id: String,
    val email: String? = null,
    /** False when two people had signed up with the address, so neither password counts. */
    val has_password: Boolean = true,
)

@Serializable
data class AuthSession(
    val access_token: String,
    val refresh_token: String,
    val expires_in: Long,
    val expires_at: Long? = null,
    val user: AuthUser,
) {
    fun toSession(): Session = Session(
        accessToken = access_token,
        refreshToken = refresh_token,
        expiresAt = expires_at ?: (System.currentTimeMillis() / 1000 + expires_in),
        userId = user.id,
        email = user.email ?: "",
    )
}

/** What an emailed code is for, by GoTrue's name for it. */
enum class EmailCodeType(val wire: String) { SignUp("signup"), Recovery("recovery") }

/** Signup may return a user with no session when email confirmation is on. */
sealed interface SignUpResult {
    data class SignedIn(val session: AuthSession) : SignUpResult
    data object ConfirmationEmailSent : SignUpResult
}

/**
 * Direct GoTrue REST client (no Supabase SDK dependency — the auth surface we
 * use is four endpoints and the official Kotlin SDK would drag in Ktor).
 */
class SupabaseAuth(
    private val client: OkHttpClient,
    private val supabaseUrl: String,
    private val publishableKey: String,
) {
    private val json = Json { ignoreUnknownKeys = true }

    /** /authorize preflight must SEE the 3xx, not follow it to the provider. */
    private val noRedirectClient by lazy {
        client.newBuilder().followRedirects(false).followSslRedirects(false).build()
    }

    suspend fun signInWithPassword(
        email: String,
        password: String,
        captchaToken: String? = null,
    ): AuthSession {
        val body = buildJsonObject {
            put("email", email)
            put("password", password)
            if (captchaToken != null) {
                putJsonObject("gotrue_meta_security") { put("captcha_token", captchaToken) }
            }
        }
        return json.decodeFromString<AuthSession>(
            request("token?grant_type=password", body),
        )
    }

    suspend fun refresh(refreshToken: String): AuthSession {
        val body = buildJsonObject { put("refresh_token", refreshToken) }
        return json.decodeFromString<AuthSession>(
            request("token?grant_type=refresh_token", body),
        )
    }

    /** OAuth PKCE completion (#166): swap the redirect's code for a session. */
    suspend fun exchangePkce(authCode: String, codeVerifier: String): AuthSession {
        val body = buildJsonObject {
            put("auth_code", authCode)
            put("code_verifier", codeVerifier)
        }
        return json.decodeFromString<AuthSession>(
            request("token?grant_type=pkce", body),
        )
    }

    /**
     * Builds the OAuth authorize URL and preflights it (#166). A healthy
     * GoTrue answers /authorize with a 3xx to the provider's consent page;
     * anything else is the provider-not-configured response ("Unsupported
     * provider: provider is not enabled") — caught HERE so the user gets an
     * honest error instead of being dumped on a browser JSON page.
     */
    suspend fun beginOAuthAuthorize(
        provider: String,
        redirectTo: String,
        codeChallenge: String,
    ): String = withContext(Dispatchers.IO) {
        // The challenge is base64url (URL-safe by construction); redirect_to
        // carries a scheme + query and must be encoded.
        val url = "$supabaseUrl/auth/v1/authorize" +
            "?provider=$provider" +
            "&redirect_to=${URLEncoder.encode(redirectTo, "UTF-8")}" +
            "&code_challenge=$codeChallenge" +
            "&code_challenge_method=s256"
        val request = Request.Builder()
            .url(url)
            .header("apikey", publishableKey)
            .get()
            .build()
        val response = try {
            noRedirectClient.newCall(request).await()
        } catch (cause: IOException) {
            throw ApiException(
                ApiErrorCode.NETWORK,
                "Can't reach the sign-in service. Check your connection.",
                0,
                messageKey = "common.errSignInNetwork",
            )
        }
        response.use {
            if (it.code !in 300..399) {
                throw ApiException(
                    "oauth_provider_unavailable",
                    "Google sign-in isn't set up for this app yet.",
                    it.code,
                    messageKey = "common.errGoogleUnavailable",
                )
            }
        }
        url
    }

    suspend fun signUp(
        email: String,
        password: String,
        displayName: String? = null,
        captchaToken: String? = null,
        locale: String = "en",
    ): SignUpResult {
        val body = buildJsonObject {
            put("email", email)
            put("password", password)
            putJsonObject("data") {
                if (!displayName.isNullOrBlank()) put("display_name", displayName)
                put("locale", if (locale == "fr-CA") "fr-CA" else "en")
            }
            if (captchaToken != null) {
                putJsonObject("gotrue_meta_security") { put("captcha_token", captchaToken) }
            }
        }
        val raw = request("signup", body)
        val obj = json.parseToJsonElement(raw) as? JsonObject
        if (obj?.containsKey("access_token") == true) {
            return SignUpResult.SignedIn(json.decodeFromString<AuthSession>(raw))
        }
        // GoTrue emails nothing for an address that has an account, and says so only here.
        if ((obj?.get("identities") as? JsonArray)?.isEmpty() == true) {
            val code = "user_already_exists"
            throw refusal(code, message = code, status = 422)
        }
        return SignUpResult.ConfirmationEmailSent
    }

    suspend fun sendPasswordReset(email: String, captchaToken: String? = null) {
        val body = buildJsonObject {
            put("email", email)
            if (captchaToken != null) {
                putJsonObject("gotrue_meta_security") { put("captcha_token", captchaToken) }
            }
        }
        request("recover", body)
    }

    suspend fun resendSignupConfirmation(email: String, captchaToken: String? = null) {
        request("resend", buildJsonObject {
            put("type", "signup")
            put("email", email)
            if (captchaToken != null) {
                putJsonObject("gotrue_meta_security") { put("captcha_token", captchaToken) }
            }
        })
    }

    /** Trades the code we emailed for a session. */
    suspend fun verifyEmailCode(type: EmailCodeType, email: String, code: String): AuthSession {
        val body = buildJsonObject {
            put("type", type.wire)
            put("email", email)
            put("token", code)
        }
        return json.decodeFromString<AuthSession>(request("verify", body))
    }

    suspend fun setPassword(accessToken: String, password: String) {
        request("user", buildJsonObject { put("password", password) }, bearer = accessToken, method = "PUT")
    }

    /** Best-effort server-side revocation; local sign-out never depends on it. */
    suspend fun signOut(accessToken: String) {
        try {
            request("logout?scope=local", buildJsonObject {}, bearer = accessToken)
        } catch (_: ApiException) {
            // Token already dead server-side — that IS signed out.
        }
    }

    // -- MFA (#314) ---------------------------------------------------------
    //
    // Enrolment talks to GoTrue directly, exactly as sign-in does — the D8
    // boundary. The Worker owns only the parts Supabase does not provide
    // (recovery codes, the workspace policy).

    /**
     * Start enrolling an authenticator app. Returns the shared secret and the
     * `otpauth://` URI.
     *
     * The URI is what matters on a phone: a QR code shown ON the device that
     * would have to scan it is useless, so the app hands the URI to whatever
     * authenticator is installed instead.
     */
    suspend fun enrollTotp(accessToken: String, friendlyName: String): JsonObject {
        removeUnfinishedFactors(accessToken)
        return json.parseToJsonElement(
            request(
                "factors",
                buildJsonObject {
                    put("factor_type", "totp")
                    put("friendly_name", friendlyName)
                },
                bearer = accessToken,
            ),
        ).jsonObject
    }

    /**
     * GoTrue keeps a setup that was started and closed, and refuses a second
     * one with the same name.
     */
    private suspend fun removeUnfinishedFactors(accessToken: String) {
        val user = json.parseToJsonElement(
            request("user", buildJsonObject {}, bearer = accessToken, method = "GET"),
        ).jsonObject
        user["factors"]?.jsonArray.orEmpty()
            .map { it.jsonObject }
            .filter { it["status"]?.jsonPrimitive?.content != "verified" }
            .forEach { unenrollFactor(accessToken, it["id"]!!.jsonPrimitive.content) }
    }

    /** Ask for a challenge to answer with the six-digit code. */
    suspend fun challengeFactor(accessToken: String, factorId: String): String =
        json.parseToJsonElement(
            request("factors/$factorId/challenge", buildJsonObject {}, bearer = accessToken),
        ).jsonObject["id"]!!.jsonPrimitive.content

    /**
     * Answer the challenge. On success GoTrue returns a FRESH SESSION at
     * aal2 — the caller must store it, or the app keeps presenting an aal1
     * token and the workspace gate keeps refusing it.
     */
    suspend fun verifyFactor(
        accessToken: String,
        factorId: String,
        challengeId: String,
        code: String,
    ): AuthSession =
        json.decodeFromString<AuthSession>(
            request(
                "factors/$factorId/verify",
                buildJsonObject {
                    put("challenge_id", challengeId)
                    put("code", code)
                },
                bearer = accessToken,
            ),
        )

    // -- Passkeys (#473) ----------------------------------------------------
    //
    // The same three GoTrue endpoints as TOTP, with a different factor type and
    // a WebAuthn ceremony in the middle instead of six typed digits. Nothing
    // here touches a key: the challenge options go to Credential Manager
    // verbatim and its answer comes back verbatim, both in the standard
    // WebAuthn JSON shapes the spec defines. See PasskeyEnrolment.kt.
    //
    // A SECOND FACTOR, NEVER THE PASSWORD (D125). The credential lives on this
    // handset, so a phone in a skip would otherwise be an account reachable
    // only through the recovery codes — which turns the last resort into the
    // primary key.

    /** Start enrolling a passkey. Returns the factor, whose `id` drives the rest. */
    suspend fun enrollWebauthn(accessToken: String, friendlyName: String): JsonObject {
        removeUnfinishedFactors(accessToken)
        return json.parseToJsonElement(
            request(
                "factors",
                buildJsonObject {
                    put("factor_type", "webauthn")
                    put("friendly_name", friendlyName)
                },
                bearer = accessToken,
            ),
        ).jsonObject
    }

    /**
     * Ask what this device should do with a passkey: make one or use one.
     *
     * `rpOrigins` carries the https origin rather than an `android:apk-key-hash`
     * entry: Credential Manager builds the origin itself from the calling
     * package once Digital Asset Links has associated it with [rpId], and a
     * hand-written origin here would be a claim we cannot verify.
     */
    suspend fun challengeWebauthn(
        accessToken: String,
        factorId: String,
        rpId: String,
        step: PasskeyStep,
    ): WebauthnChallenge {
        val body = json.parseToJsonElement(
            request(
                "factors/$factorId/challenge",
                buildJsonObject {
                    putJsonObject("webauthn") {
                        put("rpId", rpId)
                        putJsonArray("rpOrigins") { add("https://$rpId") }
                    }
                },
                bearer = accessToken,
            ),
        ).jsonObject

        val webauthn = body["webauthn"]?.jsonObject
            ?: throw IllegalStateException("challenge carried no webauthn options")
        // Setting one up asks for a new passkey, signing in for the one they have.
        // Anything else is stopped rather than signed.
        val type = webauthn["type"]?.jsonPrimitive?.content
        if (type != step.wire) throw IllegalStateException("unexpected ceremony: $type")

        return WebauthnChallenge(
            challengeId = body["id"]!!.jsonPrimitive.content,
            // The standard options JSON, exactly as Credential Manager's
            // `requestJson` wants it. Passed through untouched: every
            // base64url field in here is the server's to define.
            optionsJson = webauthn["credential_options"]
                ?.jsonObject
                ?.get("publicKey")
                ?.toString()
                ?: throw IllegalStateException("challenge carried no publicKey"),
        )
    }

    /**
     * Hand the authenticator's answer back. On success GoTrue returns a FRESH
     * SESSION at aal2, exactly as the TOTP path does — the caller must store it.
     */
    suspend fun verifyWebauthn(
        accessToken: String,
        factorId: String,
        challengeId: String,
        rpId: String,
        step: PasskeyStep,
        responseJson: String,
    ): AuthSession =
        json.decodeFromString<AuthSession>(
            request(
                "factors/$factorId/verify",
                buildJsonObject {
                    put("challenge_id", challengeId)
                    putJsonObject("webauthn") {
                        put("rpId", rpId)
                        putJsonArray("rpOrigins") { add("https://$rpId") }
                        put("type", step.wire)
                        // Credential Manager's own response JSON,
                        // re-parsed rather than re-built: re-encoding it by hand
                        // is how a clientDataJSON stops matching its signature.
                        put(
                            "credential_response",
                            json.parseToJsonElement(responseJson),
                        )
                    }
                },
                bearer = accessToken,
            ),
        )

    /** Remove a factor. The account falls back to a password alone. */
    suspend fun unenrollFactor(accessToken: String, factorId: String) {
        request("factors/$factorId", buildJsonObject {}, bearer = accessToken, method = "DELETE")
    }

    private suspend fun request(
        path: String,
        body: JsonObject,
        bearer: String? = null,
        method: String = "POST",
    ): String = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("$supabaseUrl/auth/v1/$path")
            .header("apikey", publishableKey)
            .apply { if (bearer != null) header("Authorization", "Bearer $bearer") }
            .apply {
                when (method) {
                    "GET" -> get()
                    // DELETE carries no body: GoTrue rejects one on /factors/{id},
                    // and OkHttp is happy to send it if asked.
                    "DELETE" -> delete()
                    else -> method(method, body.toString().toRequestBody(JSON_MEDIA))
                }
            }
            .build()
        val answer = try {
            client.newCall(request).awaitText()
        } catch (cause: IOException) {
            throw ApiException(
                ApiErrorCode.NETWORK,
                "Can't reach the sign-in service. Check your connection.",
                0,
                messageKey = "common.errSignInNetwork",
            )
        }
        if (answer.status !in 200..299) throw parseAuthError(answer.text, answer.status)
        answer.text
    }

    /**
     * GoTrue error shapes vary by endpoint/version ({error_code,msg} vs
     * {error,error_description}) — parse defensively and keep the raw code.
     */
    private fun parseAuthError(body: String, status: Int): ApiException {
        val obj = try {
            json.parseToJsonElement(body) as? JsonObject
        } catch (_: Exception) {
            null
        }
        val code = obj?.get("error_code")?.jsonPrimitive?.content
            ?: obj?.get("error")?.jsonPrimitive?.content
            ?: ApiErrorCode.UNAUTHORIZED
        val message = obj?.get("msg")?.jsonPrimitive?.content
            ?: obj?.get("error_description")?.jsonPrimitive?.content
            ?: "Sign-in failed."
        return refusal(code, message, status)
    }

    private fun refusal(code: String, message: String, status: Int) =
        ApiException(code, message, status, messageKey = AUTH_REFUSALS[code])
}

/** A whole answer, once all of it has arrived. */
class TextAnswer(val status: Int, val text: String)

/**
 * The answer with its body. The signal can go while the body is still coming, and that throws
 * the same [IOException] as never getting through, so both belong in one catch. The body is
 * read off the caller's thread, which may be the main one.
 */
suspend fun Call.awaitText(): TextAnswer = await().use { response ->
    withContext(Dispatchers.IO) { TextAnswer(response.code, response.body?.string().orEmpty()) }
}

/** Bridge OkHttp's callback API into coroutines with proper cancellation. */
suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) {
            cont.resume(response)
        }

        override fun onFailure(call: Call, e: IOException) {
            if (!cont.isCancelled) cont.resumeWithException(e)
        }
    })
    cont.invokeOnCancellation {
        try {
            cancel()
        } catch (_: Throwable) {
        }
    }
}
