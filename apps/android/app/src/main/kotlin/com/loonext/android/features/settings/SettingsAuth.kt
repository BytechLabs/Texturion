package com.loonext.android.features.settings

import com.loonext.android.core.auth.AUTH_REFUSALS
import com.loonext.android.core.auth.awaitText
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

/** GoTrue's structural code for "confirm it's you before this change". */
const val REAUTHENTICATION_NEEDED = "reauthentication_needed"

/**
 * The account changes the settings need beyond core/auth/SupabaseAuth (which owns
 * sign-in/up/out/refresh): PUT /auth/v1/user for the email address and the password. Same
 * direct-REST posture as SupabaseAuth: defensive error parsing, structural codes only.
 *
 * Links go to both the old and the new address, and nothing changes until both are confirmed.
 */
class SettingsAuthClient(
    private val client: OkHttpClient,
    private val supabaseUrl: String,
    private val publishableKey: String,
) {
    private val json = Json { ignoreUnknownKeys = true }

    suspend fun updateEmail(accessToken: String, newEmail: String, locale: String? = null) {
        request(
            method = "PUT",
            path = "user",
            body = buildJsonObject {
                put("email", newEmail)
                if (locale != null) {
                    putJsonObject("data") { put("locale", if (locale == "fr-CA") "fr-CA" else "en") }
                }
            },
            bearer = accessToken,
            locale = locale,
        )
    }

    /** Changes the password, or adds a first one for somebody who signs in with Google or Apple. */
    suspend fun updatePassword(accessToken: String, password: String, locale: String? = null) {
        request(
            method = "PUT",
            path = "user",
            body = buildJsonObject { put("password", password) },
            bearer = accessToken,
            locale = locale,
        )
    }

    /**
     * [locale] is the READER's, carried in rather than read here: this class is
     * not a composable and the two sentences below are ours rather than
     * GoTrue's. Defaulted to null — the English table — so a caller that has no
     * composition to read one from still gets a sentence rather than a key.
     */
    private suspend fun request(
        method: String,
        path: String,
        body: JsonObject?,
        bearer: String,
        locale: String? = null,
    ): String = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("$supabaseUrl/auth/v1/$path")
            .header("apikey", publishableKey)
            .header("Authorization", "Bearer $bearer")
            .method(method, body?.toString()?.toRequestBody(JSON_MEDIA))
            .build()
        val answer = try {
            client.newCall(request).awaitText()
        } catch (_: IOException) {
            throw ApiException(
                ApiErrorCode.NETWORK,
                AppStrings.translate(locale, "settingsMore.cantReachSignIn"),
                0,
            )
        }
        if (answer.status !in 200..299) throw parseAuthError(answer.text, answer.status, locale)
        answer.text
    }

    /** GoTrue error shapes vary ({error_code,msg} vs {error,error_description}). */
    private fun parseAuthError(body: String, status: Int, locale: String?): ApiException {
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
            ?: AppStrings.translate(locale, "common.somethingWentWrong")
        return ApiException(code, message, status, messageKey = AUTH_REFUSALS[code])
    }
}
