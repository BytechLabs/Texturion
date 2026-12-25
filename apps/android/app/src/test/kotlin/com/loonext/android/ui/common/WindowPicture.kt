package com.loonext.android.ui.common

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.AndroidComposeTestRule

/**
 * The activity, with any sheet or menu window drawn over it. `captureToImage` reads the
 * activity's window for those too, so they are drawn from their own views.
 */
fun AndroidComposeTestRule<*, out ComponentActivity>.pictureOfAllWindows(): Bitmap {
    val windowOf = onAllNodes(isRoot()).fetchSemanticsNodes().map { (it.root as? View)?.rootView }
    val screen = activity.window.decorView
    val image = onAllNodes(isRoot())[windowOf.indexOf(screen)].captureToImage().asAndroidBitmap()
    val over = windowOf.filterNotNull().distinct().filter { it != screen }
    if (over.isEmpty()) return image
    // A sheet's window also covers the system bars, which the activity's picture leaves out.
    val base = Bitmap.createBitmap(image.width, maxOf(image.height, over.maxOf { it.height }), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(base)
    canvas.drawBitmap(image.copy(Bitmap.Config.ARGB_8888, false), 0f, 0f, null)
    runOnUiThread {
        over.forEach { window ->
            val at = IntArray(2).also(window::getLocationOnScreen)
            canvas.save()
            canvas.translate(at[0].toFloat(), at[1].toFloat())
            window.draw(canvas)
            canvas.restore()
        }
    }
    return base
}
