package me.petertian.onepku.data.auth

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import me.petertian.onepku.data.iaaa.IaaaRejectedException

/** 各服务共用一个统一认证账号。只串行登录，读取已有会话仍可并发。 */
internal class LoginGuard(
    private val paused: () -> Boolean,
    private val setPaused: (Boolean) -> Unit,
) {
    private val mutex = Mutex()

    suspend fun run(manual: Boolean, login: suspend () -> Unit) = mutex.withLock {
        if (!manual && paused()) throw IaaaRejectedException()
        try {
            login()
        } catch (rejected: IaaaRejectedException) {
            setPaused(true)
            throw rejected
        }
        if (manual && paused()) setPaused(false)
    }
}
