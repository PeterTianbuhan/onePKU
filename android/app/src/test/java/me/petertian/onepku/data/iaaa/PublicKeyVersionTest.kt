package me.petertian.onepku.data.iaaa

import kotlinx.serialization.json.Json
import okhttp3.FormBody
import org.junit.Assert.assertEquals
import org.junit.Test

class PublicKeyVersionTest {
    @Test
    fun usesOnlyTheVersionOfTheCurrentResponse() {
        fun fields(json: String): List<Pair<String, String>> {
            val response = Json.decodeFromString(IaaaApi.PublicKeyResp.serializer(), json)
            val form = FormBody.Builder().also { response.appendVersion(it) }.build()
            return (0 until form.size).map { form.name(it) to form.value(it) }
        }
        for (version in listOf("0002+A", "other")) {
            val fields = fields("""{"success":true,"key":"test","version":"$version"}""")
            assertEquals(listOf("keyVersion" to version), fields)
        }
        assertEquals(0, fields("""{"success":true,"key":"test"}""").size)
        assertEquals(0, fields("""{"success":true,"key":"test","version":""}""").size)
    }
}
