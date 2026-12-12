package me.petertian.onepku.data.auth

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import me.petertian.onepku.core.network.SessionExpiredException
import me.petertian.onepku.data.iaaa.IaaaRejectedException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class LoginGuardTest {
    private var paused = false
    private fun guard() = LoginGuard({ paused }, { paused = it })

    @Test
    fun oneRejectionStopsConcurrentServicesAndSurvivesRestart() = runBlocking {
        val login = guard()
        val refresh = SessionRefresh()
        var attempts = 0
        val failures = listOf("course", "treehole", "campuscard", "portal").map { service ->
            async {
                runCatching {
                    refresh.run(service, {
                        login.run(manual = false) {
                            attempts++
                            yield()
                            throw IaaaRejectedException()
                        }
                    }) { throw SessionExpiredException() }
                }.exceptionOrNull()
            }
        }.awaitAll()
        assertTrue(failures.all { it is IaaaRejectedException })
        assertEquals(1, attempts)
        assertTrue(paused)
        val restarted = guard()
        runCatching { restarted.run(manual = false) { attempts++ } }
        assertEquals(1, attempts)
        runCatching { restarted.run(manual = true) { throw IOException() } }
        assertTrue(paused)
        restarted.run(manual = true) { attempts++ }
        restarted.run(manual = false) { attempts++ }
        assertEquals(3, attempts)
        assertFalse(paused)
    }

    @Test
    fun onlyExplicitRejectionPausesTheAccount() = runBlocking {
        val login = guard()
        runCatching { login.run(manual = false) { throw IOException() } }
        assertFalse(paused)
        login.run(manual = false) {}
        runCatching { login.run(manual = true) { throw IaaaRejectedException() } }
        assertTrue(paused)
    }
}
