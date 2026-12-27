package expo.modules.aihubcore.android

import android.os.DeadObjectException
import android.os.IBinder
import java.io.File
import java.lang.reflect.Proxy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CallerWatchTest {
  private val watchers = mutableListOf<IBinder.DeathRecipient>()
  private var alive = true
  private var deaths = 0

  // The calling app's side of the callback, as Android hands it over: linking to one that is already gone throws.
  private val app = Proxy.newProxyInstance(javaClass.classLoader, arrayOf(IBinder::class.java)) { _, method, args ->
    when (method.name) {
      "linkToDeath" -> if (alive) { watchers += args[0] as IBinder.DeathRecipient; null } else throw DeadObjectException()
      "unlinkToDeath" -> if (watchers.remove(args[0])) true else throw NoSuchElementException("Death link does not exist")
      else -> error(method.name)
    }
  } as IBinder

  private fun die() {
    alive = false
    watchers.toList().also { watchers.clear() }.forEach { it.binderDied() }
  }

  @Test fun anAppThatDiesWithItsRequestOpenIsNoticedOnce() {
    val watch = CallerWatch(app) { deaths++ }
    assertTrue(watch.start())
    die()
    assertEquals(1, deaths)
    watch.stop() // the cancel settles the request, and there is no link left to remove
  }

  @Test fun anAnsweredRequestIsNoLongerWatched() {
    val watch = CallerWatch(app) { deaths++ }
    watch.start()
    assertEquals(1, watchers.size)
    watch.stop()
    assertEquals(0, watchers.size)
    die()
    assertEquals(0, deaths)
  }

  @Test fun anAppThatIsAlreadyGoneIsNotServed() {
    alive = false
    assertFalse(CallerWatch(app) { deaths++ }.start())
    assertEquals(0, deaths)
  }

  /** Worker needs Android; the cancel itself (nothing more is sent, nothing is logged) is tested in ProviderTest and OutcomeTest. */
  @Test fun theWorkerCancelsTheRequestOfADeadAppAndStopsWatchingAnAnsweredOne() {
    val worker = File("src/main/java/expo/modules/aihubcore/android/Worker.kt").readText()
    val submit = worker.substringAfter("fun submit(").substringBefore("fun cancel(")
    assertTrue(submit.contains("CallerWatch(callback.asBinder()) { cancel(p) }"))
    assertTrue("watched before it can be sent", submit.indexOf("p.watch.start()") in 0 until submit.indexOf("jobs[key] = p"))
    assertTrue("a refused request is not watched", submit.substringAfter("if (refusal != null) {").substringBefore("}").contains("p.watch.stop()"))
    assertTrue(worker.substringAfter("private fun claim(").substringBefore("private fun send(").contains("p.watch.stop()"))
  }
}
