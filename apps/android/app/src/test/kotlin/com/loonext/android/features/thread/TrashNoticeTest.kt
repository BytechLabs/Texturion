package com.loonext.android.features.thread

import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.ui.common.TrashSnackbarVisuals
import com.loonext.android.ui.common.snackbarActionLabels
import org.junit.Assert.assertEquals
import org.junit.Test

class TrashNoticeTest {
    @Test
    fun theTrashIsNamedInBothLanguages() {
        assertEquals("View Trash", AppStrings.translate("en", "trash.viewTrash", emptyMap()))
        assertEquals("Voir la corbeille", AppStrings.translate(MessageLocale.FR_CA, "trash.viewTrash", emptyMap()))
    }

    @Test
    fun aDeleteNoticeCarriesUndoThenViewTrash() {
        val visuals = TrashSnackbarVisuals("Conversation moved to Trash", "Undo", "View Trash")
        assertEquals(listOf("Undo", "View Trash"), snackbarActionLabels(visuals))
    }
}
