package com.loonext.android.features.settings

import com.loonext.android.core.i18n.AppStrings

/** Order matters: most browsers also carry the names of the ones below them. */
private val BROWSERS = listOf(
    Regex("""\bEdg(?:e|A|iOS)?/""") to "Edge",
    Regex("""\bOPR/""") to "Opera",
    Regex("""\bSamsungBrowser/""") to "Samsung Internet",
    Regex("""\b(?:Firefox|FxiOS)/""") to "Firefox",
    Regex("""\b(?:Chrome|CriOS)/""") to "Chrome",
    Regex("""\bVersion/[\d.]+ .*Safari/""") to "Safari",
)

private val SYSTEMS = listOf(
    Regex("""\biPhone\b""") to "iPhone",
    Regex("""\biPad\b""") to "iPad",
    Regex("""\bAndroid\b""") to "Android",
    Regex("""\bCrOS\b""") to "ChromeOS",
    Regex("""\bWindows\b""") to "Windows",
    Regex("""\bMacintosh\b""") to "Mac",
    Regex("""\bLinux\b""") to "Linux",
)

private fun List<Pair<Regex, String>>.nameIn(userAgent: String): String? =
    firstOrNull { (pattern, _) -> pattern.containsMatchIn(userAgent) }?.second

/** "Chrome on Windows" out of a user agent, or null when either is unknown. */
fun browserOnSystem(userAgent: String, locale: String? = null): String? {
    val browser = BROWSERS.nameIn(userAgent) ?: return null
    val system = SYSTEMS.nameIn(userAgent) ?: return null
    return AppStrings.translate(
        locale,
        "settings.deviceBrowserOn",
        mapOf("browser" to browser, "system" to system),
    )
}
