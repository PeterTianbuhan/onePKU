package me.petertian.onepku.data.update

import org.junit.Assert.*
import org.junit.Test

class ReleasesTest {
    private fun release(tag: String, name: String, pre: Boolean = false, draft: Boolean = false) =
        """{"tag_name":"$tag","prerelease":$pre,"draft":$draft,"assets":[{"state":"uploaded","name":"$name","size":30000000}]}"""
    private val daily = release("nightly", "onepku-android-v0.4.3-b22.apk", pre = true)
    private val stable = release("v1.4.0", "onepku-android-v0.4.4-b24.apk")

    @Test fun comparesApkRatherThanDesktopVersion() {
        val desktop = release("v9.0", "OnePKU.app.zip")
        val newer = updates("[$desktop,$daily,$stable]", "0.4.3", 21)
        assertEquals(listOf("v1.4.0", "nightly"), newer.map { it.tag })
        assertTrue(newer.first().url.endsWith("/v1.4.0/onepku-android-v0.4.4-b24.apk"))
        assertTrue(updates("[$daily]", "0.4.3", 22).isEmpty())
        assertTrue(updates("[$daily]", "0.4.3", 23).isEmpty())
        assertTrue(updates("[$daily]", "0.4.4", 21).isEmpty())
    }

    @Test fun skipsDraftsOtherPreviewsAndMalformedAssets() {
        val apk = "onepku-android-v1.2.3-b90.apk"
        val items = listOf(release("rc", apk, true), release("v1", apk, draft = true),
            release("../x", apk), release("v1", "../$apk"), release("v1", apk).replace("uploaded", "starter"),
            release("v1", apk).replace("30000000", "900000000"))
        assertTrue(updates(items.joinToString(",", "[", "]"), "0.4.3", 10).isEmpty())
    }

    @Test fun supportsExistingNamesAndNumericSorting() {
        val a = release("v1", "onepku-android-v0.4.9.apk")
        val b = release("v2", "onepku-android-v0.4.10.apk")
        assertEquals("0.4.10", updates("[$a,$b]", "0.4.2", 8).single().version)
        assertTrue(updates("[$a,$b]", "0.4.10", 8).isEmpty())
    }
}
