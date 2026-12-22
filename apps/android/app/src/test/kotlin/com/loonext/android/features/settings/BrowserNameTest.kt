package com.loonext.android.features.settings

import com.loonext.android.core.model.MessageLocale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private const val WEBKIT = "AppleWebKit/537.36 (KHTML, like Gecko)"
private const val WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
private const val MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"
private const val IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"
private const val ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S918B)"

/** The same user agents as the web's `browser-name.test.ts`. */
class BrowserNameTest {
    @Test
    fun `names the browser and the system it runs on`() {
        val named = listOf(
            "$WINDOWS $WEBKIT Chrome/140.0.0.0 Safari/537.36" to
                "Chrome on Windows",
            "$WINDOWS $WEBKIT Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0" to
                "Edge on Windows",
            "$MAC AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15" to
                "Safari on Mac",
            "$IPHONE AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" to
                "Safari on iPhone",
            "$IPHONE AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1" to
                "Chrome on iPhone",
            "$ANDROID $WEBKIT SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36" to
                "Samsung Internet on Android",
            "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0" to
                "Firefox on Linux",
        )
        for ((userAgent, name) in named) assertEquals(name, browserOnSystem(userAgent))
        assertEquals("Chrome sur Windows", browserOnSystem(named.first().first, MessageLocale.FR_CA))
    }

    @Test
    fun `names nothing it cannot read`() {
        assertNull(browserOnSystem("curl/8.5.0"))
        assertNull(browserOnSystem(""))
    }
}
