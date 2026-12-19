package me.petertian.onepku.ui.settings

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import android.app.Application
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import me.petertian.onepku.BuildConfig
import me.petertian.onepku.data.update.AndroidUpdater
import me.petertian.onepku.data.update.RELEASES
import me.petertian.onepku.data.update.Update
import java.io.File

internal data class UpdateState(
    val busy: Boolean = false,
    val message: String = "",
    val options: List<Update> = emptyList(),
    val ready: File? = null,
)

internal class UpdateViewModel(app: Application) : AndroidViewModel(app) {
    val state = MutableStateFlow(UpdateState())

    private fun launch(text: String, task: suspend () -> UpdateState) {
        if (state.value.busy) return
        state.value = UpdateState(true, text)
        viewModelScope.launch {
            state.value = try {
                task()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                UpdateState(message = (e as? IllegalStateException)?.message
                    ?: "无法连接 GitHub。请检查网络，或打开发布页。")
            }
        }
    }

    fun checkNow() = launch("正在检查更新…") {
        val options = AndroidUpdater.check()
        UpdateState(message = if (options.isEmpty()) "没有更新的 Android 版本" else "", options = options)
    }

    fun download(update: Update) = launch("准备下载…") {
        val file = AndroidUpdater.download(getApplication(), update) { progress ->
            state.update { it.copy(message = "正在下载 $progress%") }
        }
        UpdateState(message = update.label + " 已下载，签名验证通过", ready = file)
    }
}

@Composable
internal fun UpdateCard(vm: UpdateViewModel = viewModel()) {
    val context = LocalContext.current
    val ui by vm.state.collectAsState()
    var hint by remember { mutableStateOf("") }
    fun open(intent: Intent) {
        try {
            context.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            hint = "没有找到可以打开此页面的应用"
        } catch (_: SecurityException) {
            hint = "系统未允许打开，请检查安装权限"
        }
    }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text("OnePKU Android", style = MaterialTheme.typography.bodyLarge)
            Text("版本 " + BuildConfig.VERSION_NAME + " · " + BuildConfig.VERSION_CODE,
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (ui.message.isNotBlank()) Text(ui.message, style = MaterialTheme.typography.bodyMedium)
            for (option in ui.options) {
                Button(onClick = { hint = ""; vm.download(option) }) {
                    Text("下载" + option.label + "（" + (option.size / 1_000_000) + " MB）")
                }
            }
            ui.ready?.let { file ->
                Button(onClick = {
                    if (!file.isFile) {
                        hint = "安装包已清理，请重新下载"
                    } else if (!context.packageManager.canRequestPackageInstalls()) {
                        hint = "如需继续，请在系统中允许此来源，返回后再次点安装。"
                        open(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName)))
                    } else {
                        hint = ""
                        val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
                        open(Intent(Intent.ACTION_VIEW)
                            .setDataAndType(uri, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                    }
                }) { Text("安装更新") }
            }
            if (hint.isNotBlank()) Text(hint, style = MaterialTheme.typography.bodySmall)
            Row {
                TextButton(onClick = { hint = ""; vm.checkNow() }, enabled = !ui.busy) { Text("检查更新") }
                TextButton(onClick = { open(Intent(Intent.ACTION_VIEW, Uri.parse(RELEASES))) }) { Text("发布页") }
            }
        }
    }
}
