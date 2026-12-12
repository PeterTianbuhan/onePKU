package me.petertian.onepku.ui.login

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import me.petertian.onepku.core.session.Service
import me.petertian.onepku.data.auth.AuthManager
import me.petertian.onepku.data.auth.Totp
import me.petertian.onepku.data.iaaa.IaaaRejectedException
import kotlin.coroutines.cancellation.CancellationException
import javax.inject.Inject

@HiltViewModel
class LoginViewModel @Inject constructor(
    private val auth: AuthManager,
) : ViewModel() {

    private val _ui = MutableStateFlow(LoginUiState())
    val ui: StateFlow<LoginUiState> = _ui.asStateFlow()

    init {
        auth.storedUsername()?.let { name -> _ui.update { it.copy(username = name) } }
    }

    fun setUsername(v: String) = _ui.update { it.copy(username = v.trim()) }
    fun setPassword(v: String) = _ui.update { it.copy(password = v) }
    fun setOtp(v: String) = _ui.update { it.copy(otp = v.trim()) }

    fun login(onDone: () -> Unit) {
        val state = _ui.value
        if (state.loggingIn) return
        val typed = state.otp.trim()
        val code = typed.takeIf { it.length in 6..8 && it.all(Char::isDigit) }
        val secret = if (code == null && typed.isNotEmpty()) Totp.parseSecret(typed) else null
        if (typed.isNotEmpty() && code == null && secret == null) {
            _ui.update {
                it.copy(results = listOf(ServiceLoginResult(Service.COURSE, false, "请核对动态口令，密钥可在设置里填写")))
            }
            return
        }
        _ui.update { it.copy(loggingIn = true, results = emptyList(), otp = "") }
        viewModelScope.launch {
            val results = mutableListOf<ServiceLoginResult>()
            for (service in Service.entries) {
                val result = try {
                    auth.login(service, state.username, state.password, code, secret)
                    ServiceLoginResult(service, true, null)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: IaaaRejectedException) {
                    results.add(ServiceLoginResult(service, false, e.message))
                    _ui.update { it.copy(results = results.toList()) }
                    break
                } catch (e: Exception) {
                    ServiceLoginResult(service, false, e.message ?: "登录失败")
                }
                results.add(result)
                _ui.update { it.copy(results = results.toList()) }
            }
            _ui.update { it.copy(loggingIn = false) }
            if (results.any { it.ok }) onDone()
        }
    }
}
