package com.loonext.android

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Test
import org.w3c.dom.Element

class BackupRulesTest {
    private val onThisDeviceOnly = setOf("file:datastore", "file:outbox-media", "sharedpref:loonext_push.xml")

    @Test
    fun `sessions, drafts, waiting photos and the push registration stay on the device`() {
        assertEquals(onThisDeviceOnly, excluded("backup_rules.xml", "full-backup-content"))
        assertEquals(onThisDeviceOnly, excluded("data_extraction_rules.xml", "cloud-backup"))
        assertEquals(onThisDeviceOnly, excluded("data_extraction_rules.xml", "device-transfer"))
    }

    private fun excluded(file: String, section: String): Set<String> {
        val dir = listOf("src/main/res/xml", "app/src/main/res/xml", "apps/android/app/src/main/res/xml")
            .first { File(it).isDirectory }
        val document = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File(dir, file))
        val rules = (document.getElementsByTagName(section).item(0) as Element).getElementsByTagName("exclude")
        return (0 until rules.length).map { rules.item(it) as Element }
            .map { "${it.getAttribute("domain")}:${it.getAttribute("path")}" }
            .toSet()
    }
}
