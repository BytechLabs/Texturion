package com.loonext.android.features.compose

import org.junit.Assert.assertEquals
import org.junit.Test

/** What an attachment is called in the inbox, in the reader's language. */
class AttachmentLabelTest {
    @Test
    fun `one is named and several are counted`() {
        assertEquals("Audio message", attachmentLabel(MmsKind.Audio, 1, "en"))
        assertEquals("Photo", attachmentLabel(MmsKind.Image, 0, "en"))
        assertEquals("2 photos", attachmentLabel(MmsKind.Image, 2, "en"))
        assertEquals("4 attachments", attachmentLabel(null, 4, "en"))
    }

    @Test
    fun `a French reader gets French`() {
        assertEquals("Message audio", attachmentLabel(MmsKind.Audio, 1, "fr-CA"))
        assertEquals("2 photos", attachmentLabel(MmsKind.Image, 2, "fr-CA"))
        assertEquals("2 fiches de contact", attachmentLabel(MmsKind.Contact, 2, "fr-CA"))
        assertEquals("3 pièces jointes", attachmentLabel(null, 3, "fr-CA"))
    }
}
