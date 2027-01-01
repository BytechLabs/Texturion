package com.loonext.android

import kotlinx.coroutines.job
import org.robolectric.shadows.ShadowLooper

/**
 * Ends the app's own work at the end of a test, before its server and its files go.
 *
 * A save that outlives its screen finishes on the main thread, which is the thread a test
 * runs on. Waiting for it with `cancelAndJoin` would wait for itself and never end.
 */
internal fun AppGraph.end() {
    val job = appScope.coroutineContext.job
    job.cancel()
    while (!job.isCompleted) {
        ShadowLooper.idleMainLooper()
        Thread.sleep(5)
    }
}
