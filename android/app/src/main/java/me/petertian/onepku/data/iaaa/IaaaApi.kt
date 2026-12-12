package me.petertian.onepku.data.iaaa

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import me.petertian.onepku.core.network.HttpFactory
import me.petertian.onepku.core.network.requireBody
import me.petertian.onepku.core.network.Ua
import okhttp3.FormBody
import okhttp3.Request
import java.security.KeyFactory
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.inject.Inject

class IaaaException(message: String) : Exception(message)

class IaaaRejectedException : Exception(
    "统一认证拒绝了登录，已暂停自动登录。请核对账号和手机令牌，确认账号可用后手动登录或在设置里重连。",
)

/** PKU IAAA 统一身份认证(密码登录,RSA 加密)。 */
class IaaaApi @Inject constructor(private val httpFactory: HttpFactory) {

    private val json = Json { ignoreUnknownKeys = true }

    @Serializable
    internal data class PublicKeyResp(
        val success: Boolean = false,
        val key: String? = null,
        val version: String? = null,
    ) {
        fun appendVersion(form: FormBody.Builder) {
            if (!version.isNullOrBlank()) form.add("keyVersion", version)
        }
    }

    @Serializable
    private data class LoginResp(val success: Boolean? = null, val token: String? = null)

    /**
     * @return iaaa_token
     * @param mobileUa 校园卡链路要求移动端 UA + PKUAndroid 头
     */
    suspend fun login(
        appId: String,
        redirectUrl: String,
        username: String,
        password: String,
        otpCode: String? = null,
        mobileUa: Boolean = false,
    ): String = withContext(Dispatchers.IO) {
        val client = httpFactory.client(
            ua = if (mobileUa) Ua.MOBILE_CARD else Ua.DESKTOP,
            headers = if (mobileUa) mapOf("x-requested-with" to "cn.edu.pku.PKUAndroid") else emptyMap(),
        )

        // 1. RSA 公钥
        val pkResp = client.newCall(
            Request.Builder()
                .url("$IAAA_BASE/getPublicKey.do")
                .header("x-requested-with", "XMLHttpRequest")
                .header("referer", "$IAAA_BASE/oauth.jsp")
                .build()
        ).execute().use { resp ->
            if (!resp.isSuccessful) throw IaaaException("获取公钥失败: HTTP ${resp.code}")
            json.decodeFromString(PublicKeyResp.serializer(), resp.requireBody().string())
        }
        val pem = pkResp.key?.takeIf { pkResp.success } ?: throw IaaaException("获取公钥失败")

        // 2. RSA PKCS#1 v1.5 加密密码
        val encrypted = encryptPassword(pem, password)

        // 3. 登录
        val form = FormBody.Builder()
            .add("appid", appId)
            .add("userName", username)
            .add("password", encrypted)
            .add("randCode", "")
            .add("smsCode", "")
            .add("otpCode", otpCode ?: "")
            .add("redirUrl", redirectUrl)
            .apply { pkResp.appendVersion(this) }
            .build()
        val loginResp = client.newCall(
            Request.Builder()
                .url("$IAAA_BASE/oauthlogin.do")
                .header("x-requested-with", "XMLHttpRequest")
                .header("referer", "$IAAA_BASE/oauth.jsp")
                .post(form)
                .build()
        ).execute().use { resp ->
            if (resp.code == 401 || resp.code == 403 || resp.code == 429) throw IaaaRejectedException()
            if (!resp.isSuccessful) throw IaaaException("登录请求失败: HTTP ${resp.code}")
            json.decodeFromString(LoginResp.serializer(), resp.requireBody().string())
        }

        if (loginResp.success == false) throw IaaaRejectedException()
        if (loginResp.success != true || loginResp.token.isNullOrBlank()) {
            throw IaaaException("统一认证响应不完整")
        }
        loginResp.token
    }

    private fun encryptPassword(pem: String, password: String): String {
        val body = pem
            .replace("-----BEGIN PUBLIC KEY-----", "")
            .replace("-----END PUBLIC KEY-----", "")
            .replace("\\s".toRegex(), "")
        val keySpec = X509EncodedKeySpec(Base64.getDecoder().decode(body))
        val publicKey = KeyFactory.getInstance("RSA").generatePublic(keySpec)
        val cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding")
        cipher.init(Cipher.ENCRYPT_MODE, publicKey)
        return Base64.getEncoder().encodeToString(cipher.doFinal(password.toByteArray(Charsets.UTF_8)))
    }

    companion object {
        const val IAAA_BASE = "https://iaaa.pku.edu.cn/iaaa"
    }
}
