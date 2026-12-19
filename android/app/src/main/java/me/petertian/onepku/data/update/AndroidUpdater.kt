package me.petertian.onepku.data.update

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import me.petertian.onepku.BuildConfig
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

internal object AndroidUpdater {
    // No campus cookies or session headers go to GitHub.
    private val client = OkHttpClient.Builder()
        .followSslRedirects(false)
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .callTimeout(5, TimeUnit.MINUTES).build()

    suspend fun check() = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(FEED).header("Accept", "application/vnd.github+json").build()
        client.newCall(request).execute().use { response ->
            check(response.isSuccessful) { "GitHub 返回 HTTP " + response.code }
            updates(checkNotNull(response.body).string(), BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE)
        }
    }

    suspend fun download(context: Context, update: Update, onProgress: (Int) -> Unit) =
        withContext(Dispatchers.IO) {
            val directory = File(context.cacheDir, "app-updates").apply { mkdirs() }
            val tmp = File.createTempFile("pending-", ".part", directory)
            try {
                val digest = MessageDigest.getInstance("SHA-256")
                val request = Request.Builder().url(update.url).build()
                client.newCall(request).execute().use { response ->
                    check(response.code == 200) { "下载失败，HTTP " + response.code }
                    val source = checkNotNull(response.body).byteStream()
                    val buf = ByteArray(64 * 1024)
                    var total = 0L
                    var last = -1
                    tmp.outputStream().use { out ->
                        while (true) {
                            ensureActive()
                            val n = source.read(buf)
                            if (n < 0) break
                            total += n
                            check(total <= update.size) { "安装包大小不符" }
                            out.write(buf, 0, n)
                            digest.update(buf, 0, n)
                            val percent = (100 * total / update.size).toInt()
                            if (percent != last) {
                                last = percent
                                onProgress(percent)
                            }
                        }
                    }
                    check(total == update.size) { "下载不完整，请重试" }
                }
                val actual = digest.digest().joinToString("") { "%02x".format(it) }
                check(update.digest == null || update.digest == "sha256:$actual") { "文件校验失败，请重新检查更新" }
                val target = File(directory, "$actual.apk")
                check(tmp.renameTo(target)) { "无法保存下载" }
                try {
                    verify(context, target, update)
                } catch (e: Exception) {
                    target.delete()
                    throw e
                }
                directory.listFiles()?.filter { it != target && it.extension == "apk" }?.forEach { it.delete() }
                target
            } finally {
                tmp.delete()
            }
        }

    @Suppress("DEPRECATION")
    private fun verify(context: Context, apk: File, update: Update) {
        val pm = context.packageManager
        val modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
        val flags = if (modern) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val next = checkNotNull(pm.getPackageArchiveInfo(apk.path, flags)) { "无法读取安装包" }
        val current = pm.getPackageInfo(context.packageName, flags)
        fun signer(pkg: PackageInfo) = if (modern) pkg.signingInfo?.apkContentsSigners?.singleOrNull()
            else pkg.signatures?.singleOrNull()
        check(next.packageName == context.packageName && signer(next) != null && signer(next) == signer(current)) {
            "安装包与本机签名或包名不同，已停止更新。请勿卸载原应用。"
        }
        check(next.versionName == update.version && next.versionCode >= current.versionCode &&
            (update.code == null || next.versionCode == update.code) &&
            (next.versionName != current.versionName || next.versionCode > current.versionCode)) {
            "安装包版本不符，请重新检查更新"
        }
    }
}
