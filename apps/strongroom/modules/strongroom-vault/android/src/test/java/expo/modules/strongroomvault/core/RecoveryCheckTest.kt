package expo.modules.strongroomvault.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RecoveryCheckTest {
  private fun login(name: String) = Entry.Login(name, "me", "pw-$name", emptyList(), emptyList(), "", 0)

  private val card = Entry.Card("Visa", "Sam", "4111111111111111", 1, 2030, "123", "", 0)

  @Test fun countsLeaveOutTombstones() {
    val entries = listOf(login("a"), login("b"), card, Entry.Note("n", "t", 0), Entry.Pass("p", "CODE", PassFormat.QR, "", 0), Entry.Deleted(0))
    assertEquals(EntryCounts(logins = 2, cards = 1, notes = 1, passes = 1), EntryCounts.of(entries))
    assertEquals(EntryCounts(), EntryCounts.of(emptyList()))
  }

  @Test fun theServerCopyCountsWhatOpensAndTellsWhatDoesNot() {
    val box = mapOf("a" to login("Bank"), "b" to login("Mail"), "c" to card, "d" to Entry.Deleted(5))
    val rows = listOf("a" to ByteArray(1), "b" to ByteArray(1), "c" to ByteArray(1), "d" to ByteArray(1), "x" to ByteArray(1), "y" to null)
    val asked = ArrayList<String>()
    val copy = RecoveryCheck.serverCopy(rows, skipped = 2, sameHeader = true) { id, _ ->
      asked += id
      box[id]
    }
    // The deleted entry opens (it proves the key) but is not counted; "x" opens nothing, "y" had no ciphertext, and 2 rows the pull refused.
    assertEquals(ServerCopy(EntryCounts(logins = 2, cards = 1), opened = 4, unreadable = 4, sameHeader = true), copy)
    assertEquals(listOf("a", "b", "c", "d", "x"), asked) // a row without ciphertext is never opened
  }

  @Test fun aCopyFromAnotherVaultOpensNothing() {
    val copy = RecoveryCheck.serverCopy(listOf("a" to ByteArray(1), "b" to ByteArray(1)), skipped = 0, sameHeader = false) { _, _ -> null }
    assertEquals(ServerCopy(EntryCounts(), opened = 0, unreadable = 2, sameHeader = false), copy)
    assertEquals(ServerCopy(EntryCounts(), 0, 0, true), RecoveryCheck.serverCopy(emptyList(), 0, true) { _, _ -> error("nothing to open") })
  }

  @Test fun onlyTheKeyInUseIsProofAndTheUnwrappedCopyIsWiped() {
    val inUse = ByteArray(32) { it.toByte() }
    val same = inUse.copyOf()
    assertTrue(RecoveryCheck.proves(same, inUse))
    assertArrayEquals(ByteArray(32), same)

    val other = ByteArray(32) { 1 }
    assertFalse(RecoveryCheck.proves(other, inUse))
    assertArrayEquals(ByteArray(32), other)

    assertFalse(RecoveryCheck.proves(null, inUse))
    assertFalse(RecoveryCheck.proves(ByteArray(31), inUse))
    assertArrayEquals(ByteArray(32) { it.toByte() }, inUse) // the key in use is left alone
  }
}
