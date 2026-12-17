package expo.modules.strongroomvault.android

import expo.modules.strongroomvault.core.ExpiryShareLock
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ExpiryShareTest {
  @Test fun noIndexIsWrittenOnceTheSwitchIsOff() {
    var writes = 0
    ExpiryShareLock.writeIfStillOn({ false }, { writes++ }, {})
    assertEquals(0, writes)
  }

  @Test fun theIndexIsWrittenWhileTheSwitchIsOn() {
    var writes = 0
    ExpiryShareLock.writeIfStillOn({ true }, { writes++ }, {})
    assertEquals(1, writes)
  }

  @Test fun aFailedWriteDeletesTheIndex() {
    var discarded = 0
    ExpiryShareLock.writeIfStillOn({ true }, { error("disk full") }, { discarded++ })
    assertEquals(1, discarded)
  }

  // Real threads: the state machine interleaves steps on one thread, so only these see the lock itself.
  private fun holdsOut(holder: (inside: CountDownLatch, release: CountDownLatch) -> Unit, other: (ran: AtomicBoolean) -> Unit) {
    val inside = CountDownLatch(1)
    val release = CountDownLatch(1)
    val ran = AtomicBoolean(false)
    val a = Thread { holder(inside, release) }.apply { start() }
    assertTrue(inside.await(5, TimeUnit.SECONDS))
    val b = Thread { other(ran) }.apply { start() }
    b.join(300)
    assertFalse("ran while the other thread held the lock", ran.get())
    release.countDown()
    a.join(5000)
    b.join(5000)
    assertTrue(ran.get())
  }

  @Test fun aDeleteWaitsForAWriteInFlight() = holdsOut(
    { inside, release -> ExpiryShareLock.writeIfStillOn({ true }, { inside.countDown(); release.await(5, TimeUnit.SECONDS) }, {}) },
    { ran -> ExpiryShareLock.locked { ran.set(true) } },
  )

  @Test fun aWriteWaitsForADeleteInFlight() = holdsOut(
    { inside, release -> ExpiryShareLock.locked { inside.countDown(); release.await(5, TimeUnit.SECONDS) } },
    { ran -> ExpiryShareLock.writeIfStillOn({ true }, { ran.set(true) }, {}) },
  )
}
