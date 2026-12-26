package com.loonext.android.core.net

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.MessageLocale
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl

private val RECORD_ID = Regex("(?i)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")

/** The value when it is the id of a record, and null when it is anything else. */
fun String?.asRecordId(): String? = this?.takeIf(RECORD_ID::matches)

/**
 * [value] as one segment of an API path. A slash or a question mark inside it is
 * encoded, so it stays a value.
 */
fun pathSegment(value: String): String {
    val encoded = "https://localhost".toHttpUrl().newBuilder()
        .addPathSegment(value)
        .build()
        .encodedPathSegments
        .last()
    // OkHttp resolves "." and "..", which leaves nothing to look up.
    if (encoded.isEmpty()) throw noSuchRecord()
    return encoded
}

/** The address of [path] on [baseUrl]. The path has to name a route on its own, without a query. */
fun apiUrl(baseUrl: String, path: String, query: Map<String, String?> = emptyMap()): HttpUrl {
    val base = baseUrl.toHttpUrl()
    val url = base.newBuilder()
        .addEncodedPathSegments(path.removePrefix("/"))
        .apply { query.forEach { (name, value) -> if (value != null) addQueryParameter(name, value) } }
        .build()
    if (url.encodedPath != base.encodedPath.trimEnd('/') + path) throw noSuchRecord()
    return url
}

private val NO_SUCH_RECORD = mapOf("status" to "404")

private fun noSuchRecord() = ApiException(
    ApiErrorCode.NOT_FOUND,
    AppStrings.translate(MessageLocale.DEFAULT, "common.errServer", NO_SUCH_RECORD),
    404,
    messageKey = "common.errServer",
    messageVars = NO_SUCH_RECORD,
)
