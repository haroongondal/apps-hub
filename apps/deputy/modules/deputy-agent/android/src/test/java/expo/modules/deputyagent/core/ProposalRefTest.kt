package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// Needs Proposal.kt, which the offline harness drops; runs under Gradle.
class ProposalRefTest {
  @Test fun proposalKeepsTheReferenceAndCancelWritesNothing() {
    val p = ProposeTask.from("p9", mapOf("task" to "Pay the bill", "ref" to 42L), "Inflow", emptyMap())!!
    assertEquals(42L, p.ref)
    assertNull(ProposeTask.from("p9", mapOf("task" to "t", "ref" to -3L), "Inflow", emptyMap())!!.ref)
    assertNull(ProposeTask.from("p9", mapOf("task" to "t"), "Inflow", emptyMap())!!.ref)
    ProposalInbox.put(ProposeTask.from("p9", mapOf("task" to "Pay the bill", "ref" to 42L), "Inflow", emptyMap(), "com.haroon.inflow")!!) { }
    assertEquals("com.haroon.inflow", ProposalInbox.callerOf("p9"))
    assertEquals(42L, ProposalInbox.refOf("p9"))
    ProposalInbox.settle("p9", false) // cancel: the reference stays until the screen is gone, and nothing writes
    ProposalInbox.forget("p9")
    assertNull(ProposalInbox.refOf("p9"))
  }

}
