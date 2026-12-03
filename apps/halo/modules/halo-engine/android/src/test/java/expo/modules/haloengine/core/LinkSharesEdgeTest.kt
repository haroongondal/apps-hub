package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 7: rows from other apps that are odd, hostile or in another script. */
class LinkSharesEdgeTest {
  private fun suggestion(vararg over: Pair<String, Any?>): RawRow =
    mapOf<String, Any?>("id" to 1L, "kind" to "reply", "title" to "Reply", "item_id" to 3L, "due_at" to null, "state" to "waiting", "created_at" to 1L, "expires_at" to 2L) + over

  // U+061C is a direction mark like U+200E and U+200F; U+2060 to U+2064 and U+FEFF draw nothing, so a title of only them looked blank.
  @Test fun theArabicLetterMarkAndOtherInvisibleFormatCharactersAreTakenOut() {
    assertEquals("علی کو جواب دیں", LinkShares.clean("علی\u061C کو جواب دیں"))
    assertEquals("a b", LinkShares.clean("a\u2060\uFEFFb"))
    assertNull(LinkShares.clean("\u2060\uFEFF\u061C"))
  }

  // Wave 16: the tag characters U+E0000 to U+E007F can spell text no screen draws, and a lone surrogate is half a character; every
  // other format character (soft hyphen, U+206A to U+206F, the interlinear marks) draws nothing either.
  @Test fun tagCharactersLoneSurrogatesAndEveryOtherFormatCharacterAreTakenOut() {
    assertEquals("Pay now", LinkShares.clean("Pay\uDB40\uDC41\uDB40\uDC42 now\uDB40\uDC7F"))
    assertEquals("a b c", LinkShares.clean("a\uD800b\uDC00c"))
    assertEquals("x y z", LinkShares.clean("x\u00ADy\u206A\uFFF9z"))
    assertNull(LinkShares.clean("\uDB40\uDC41\uD83D"))
    assertEquals("\uD83D\uDE00 ok", LinkShares.clean("\uD83D\uDE00 ok"))
  }

  @Test fun urduAndArabicTextIsKeptAsItIs() {
    val urdu = "امی کو دوائی کا یاد دلائیں"
    assertEquals(urdu, LinkShares.clean(urdu))
    val long = "ب".repeat(100)
    assertEquals(LinkShares.MAX_TEXT, LinkShares.clean(long)!!.length)
  }

  @Test fun numbersThatAreNotWholeSafeIntegersSkipTheRow() {
    for (bad in listOf(Double.NaN, Double.POSITIVE_INFINITY, 1.5, 9007199254740992.0, Long.MAX_VALUE, Long.MIN_VALUE, "1", true)) {
      assertTrue("id $bad", LinkShares.suggestions(listOf(suggestion("id" to bad))).isEmpty())
    }
    assertEquals(7L, LinkShares.suggestions(listOf(suggestion("id" to 7.0))).single().id)
    assertEquals(7L, LinkShares.suggestions(listOf(suggestion("id" to 7))).single().id)
  }

  @Test fun aBadOptionalTimeSkipsTheRowButNullIsFine() {
    assertNull(LinkShares.suggestions(listOf(suggestion("due_at" to null))).single().dueAt)
    assertTrue(LinkShares.suggestions(listOf(suggestion("due_at" to "tomorrow"))).isEmpty())
    assertTrue(LinkShares.suggestions(listOf(suggestion("due_at" to Double.NaN))).isEmpty())
  }

  @Test fun aBriefingLineWithoutAPersonalFlagIsSkippedNotShownAsOpen() {
    val line = mapOf<String, Any?>("line_id" to 1L, "kind" to "medicine", "text" to "Medicine at 9", "at" to null)
    assertTrue(LinkShares.briefing(listOf(line)).isEmpty())
    assertTrue(LinkShares.briefing(listOf(line + ("personal" to null))).isEmpty())
    assertTrue(LinkShares.briefing(listOf(line + ("personal" to 2L))).isEmpty())
    assertTrue(LinkShares.briefing(listOf(line + ("personal" to 1L))).single().personal)
  }

  @Test fun onlyTheFirstShieldRowCountsAndOnlyTunnelWallsOwnHeartbeat() {
    val rows = listOf(mapOf<String, Any?>("on" to 0L, "untrusted_now" to 0L, "since" to 5L), mapOf<String, Any?>("on" to 1L, "untrusted_now" to 1L, "since" to 6L))
    assertEquals(ShieldRow(false, false, 5L), LinkShares.shield(rows))
    val health = listOf(mapOf<String, Any?>("app_id" to "inflow", "last_seen_at" to 9L))
    assertNull(LinkShares.lastSeenAt(health, "open-tunnel"))
    assertNull(LinkShares.lastSeenAt(emptyList(), "open-tunnel"))
  }

  @Test fun anEmptyOrHugeShareNeverThrows() {
    assertTrue(LinkShares.suggestions(emptyList()).isEmpty())
    val many = List(10_000) { suggestion("id" to it.toLong(), "title" to "x".repeat(10_000)) }
    val read = LinkShares.suggestions(many)
    assertEquals(LinkShares.SUGGESTIONS.maxRows, read.size)
    assertTrue(read.all { it.title.length == LinkShares.MAX_TEXT })
  }

  // abs(Long.MIN_VALUE) is negative, so the safe-range check let it through, and a shield row "since" the far past read as fresh.
  @Test fun theSmallestLongIsNotASafeNumberAndCannotRaiseTheRedPulse() {
    val shield = LinkShares.shield(listOf(mapOf<String, Any?>("on" to 1L, "untrusted_now" to 1L, "since" to Long.MIN_VALUE)))
    assertNull(shield)
    val devices = LinkShares.newDevices(listOf(mapOf<String, Any?>("first_seen_at" to Long.MIN_VALUE, "label" to "Phone", "acknowledged" to 0L)))
    assertTrue(devices.isEmpty())
    val snap = LinkSnapshot(shield = ShieldRow(true, false, 1L), newDevices = devices)
    assertEquals(false, LinkSurfaces.shieldAlert(snap, 1_800_000_000_000L))
  }
}
