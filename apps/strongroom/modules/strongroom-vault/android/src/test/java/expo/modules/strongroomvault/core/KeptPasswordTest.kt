package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeptPasswordTest {
  private val login = Entry.Login("Example", "sam", "made-up-old-1", listOf(Site(true, "example.org")), emptyList(), "", 1)

  @Test fun aKeptPasswordIsNeverTiedToASiteOrAnApp() {
    val app = Requester.App(AppId("com.example.app", "0".repeat(64)), null)
    for (r in listOf(Requester.Web(Site(true, "accounts.example.org")), app)) {
      assertTrue(LinkPrompt.build(login, r, false).mayTie)
      assertFalse(LinkPrompt.build(login, r, false, kept = true).mayTie)
    }
  }

  @Test fun aKeptPasswordIsLabelledWhateverItWasRenamedTo() {
    KdfParams.testFloor = KdfParams(1024, 1, 1)
    try {
      val v = Vault(MemoryRecordStore(), { 5L }, { 0L }).also { it.setUp("correct horse battery staple".toCharArray(), ByteArray(20) { 7 }, KdfParams(1024, 1, 1)) }
      val id = v.put(null, login)
      v.replacePassword(id, "Made-Up-New-Pw-29x")
      val oldId = v.oldPasswordId(id)!!
      v.put(oldId, login.copy(name = "Example"))
      assertEquals(mapOf(id to "Example", oldId to "Example (old password)"), v.rows().associate { it.id to it.name })
      v.put(oldId, login.copy(name = "Example (old password)"))
      assertEquals("Example (old password)", v.rows().single { it.id == oldId }.name)
    } finally {
      KdfParams.testFloor = null
    }
  }
}
