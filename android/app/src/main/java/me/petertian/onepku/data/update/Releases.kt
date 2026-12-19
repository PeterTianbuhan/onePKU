package me.petertian.onepku.data.update

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json

private const val REPO = "PeterTianbuhan/onePKU"
const val RELEASES = "https://github.com/$REPO/releases"
internal const val FEED = "https://api.github.com/repos/$REPO/releases?per_page=30"
private val apkName = Regex("""onepku-android-v(\d+\.\d+\.\d+)(?:-b(\d+))?\.apk""")
private val tagName = Regex("""[a-zA-Z0-9._-]{1,96}""")
private val json = Json { ignoreUnknownKeys = true }

@Serializable
private data class Release(
    @SerialName("tag_name") val tag: String,
    val prerelease: Boolean,
    val draft: Boolean,
    val assets: List<Asset>,
)

@Serializable
private data class Asset(
    val name: String,
    val state: String,
    val size: Long,
    val digest: String? = null,
)

internal data class Update(
    val version: String, val code: Int?, val tag: String, val size: Long,
    val digest: String?, val url: String,
) {
    val nightly get() = tag == "nightly"
    val label get() = (if (nightly) "每日构建 " else "正式版 ") + version + (code?.let { " · $it" } ?: "")
}

private fun versionParts(v: String): List<Int>? {
    val parts = v.split('.').map { it.toIntOrNull() ?: return null }
    return parts.takeIf { it.size == 3 && it.all { n -> n >= 0 } }
}

private fun compareVersion(a: String, b: String): Int {
    val left = requireNotNull(versionParts(a))
    val right = requireNotNull(versionParts(b))
    for (i in left.indices) if (left[i] != right[i]) return left[i].compareTo(right[i])
    return 0
}

// Android and desktop versions are independent. A desktop release may have no APK yet.
internal fun updates(feed: String, installed: String, code: Int): List<Update> {
    val releases = json.decodeFromString(ListSerializer(Release.serializer()), feed)
    val available = releases.flatMap { release ->
        val tag = release.tag
        if (release.draft || !tagName.matches(tag) || tag == "." || tag == ".." ||
            (release.prerelease && tag != "nightly")
        ) return@flatMap emptyList()
        release.assets.mapNotNull { asset ->
            val match = apkName.matchEntire(asset.name) ?: return@mapNotNull null
            val (version, number) = match.destructured
            if (asset.state != "uploaded" || asset.size !in 1L..150_000_000L ||
                versionParts(version) == null
            ) return@mapNotNull null
            val build = if (number.isEmpty()) null else number.toIntOrNull() ?: return@mapNotNull null
            val diff = compareVersion(version, installed)
            if (diff < 0 || (diff == 0 && (build ?: 0) <= code) || (build != null && build < code))
                return@mapNotNull null
            Update(version, build, tag, asset.size, asset.digest,
                "$RELEASES/download/$tag/" + asset.name)
        }
    }
    return available.groupBy { it.nightly }.values.map { channel ->
        channel.maxWith { a, b ->
            val diff = compareVersion(a.version, b.version)
            if (diff != 0) diff else (a.code ?: 0).compareTo(b.code ?: 0)
        }
    }.sortedBy { it.nightly }
}
