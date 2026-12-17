package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Needs Gate.kt, which the offline harness drops; runs under Gradle.
class GatesHookTest {
  @Test fun gatesCallTheHookWhenOpenAndWhenClosed() {
    var calls = 0
    val gates = Gates({ 0L }) { calls++ }
    val g = gates.open("r1", GateKind.CONFIRM, "App", "send")
    assertEquals(1, calls)
    gates.resolve(g.id, true, null)
    kotlinx.coroutines.runBlocking { gates.await(g) }
    assertEquals(2, calls)
  }

  @Test fun aThrowingHookNeverBreaksTheGate() {
    val gates = Gates({ 0L }) { error("boom") }
    assertTrue(gates.open("r1", GateKind.CONFIRM, "App", "send").id.isNotEmpty())
  }

}
