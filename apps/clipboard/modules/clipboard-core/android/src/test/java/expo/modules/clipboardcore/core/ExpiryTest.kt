package expo.modules.clipboardcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ExpiryTest {
  private val day = 86_400_000L
  private val now = 1_000 * day

  @Test fun `text goes after the retention days and not before`() {
    assertFalse(Expiry.expired("text", now - 30 * day + 1, false, now, 30))
    assertTrue(Expiry.expired("text", now - 30 * day, false, now, 30))
    assertFalse(Expiry.expired("image", now - 89 * day, false, now, 90))
    assertTrue(Expiry.expired("secret", now - 8 * day, false, now, 7))
  }

  @Test fun `pinned clips never expire, except a one-time code`() {
    assertFalse(Expiry.expired("text", 0, true, now, 7))
    assertFalse(Expiry.expired("secret", 0, true, now, 7))
    assertFalse(Expiry.expired("code", now - Expiry.CODE_MS + 1, true, now, 7))
    assertTrue(Expiry.expired("code", now - Expiry.CODE_MS, true, now, 7))
  }

  @Test fun `a pin change writes the pin flag and its time, never the newest-clip time`() {
    for (pinned in listOf(true, false)) {
      val cols = Expiry.pinColumns(pinned, now)
      assertEquals(setOf("pinned", "pinned_at"), cols.keys)
      assertEquals(now, cols["pinned_at"])
    }
  }

  // Y is the newest clip (still on the clipboard); X is older. Unpinning X must leave Y the newest, or a restart saves Y again.
  @Test fun `unpinning an older clip leaves the newest clip the newest`() {
    class Row(val id: Long, var at: Long, var pinnedAt: Long?)
    val x = Row(1, now - 40 * day, now - 41 * day)
    val y = Row(2, now - 5 * 60_000L, null)
    Expiry.pinColumns(false, now).forEach { (k, v) -> if (k == "at") x.at = v else if (k == "pinned_at") x.pinnedAt = v }
    assertEquals(y.id, listOf(x, y).maxWith(compareBy<Row> { it.at }.thenBy { it.id }).id)
  }

  @Test fun `an old clip just unpinned is not deleted, and ages from the unpin`() {
    val at = now - 40 * day
    assertTrue(Expiry.expired("text", Expiry.savedAt("text", at, null), false, now, 30))
    val saved = Expiry.savedAt("text", at, now)
    assertEquals(now, saved)
    assertFalse(Expiry.expired("text", saved, false, now, 30))
    assertTrue(Expiry.expired("text", saved, false, now + 30 * day, 30))
  }

  @Test fun `a code ages from when it was copied, not from a pin change`() {
    assertEquals(now - 1, Expiry.savedAt("code", now - 1, now))
    assertTrue(Expiry.expired("code", Expiry.savedAt("code", now - Expiry.CODE_MS, now), false, now, 365))
  }

  @Test fun `codes go after 10 minutes whatever the setting`() {
    assertFalse(Expiry.expired("code", now - Expiry.CODE_MS + 1, false, now, 365))
    assertTrue(Expiry.expired("code", now - Expiry.CODE_MS, false, now, 365))
    assertFalse(Expiry.expired("text", now - Expiry.CODE_MS, false, now, 7))
  }

  @Test fun `unknown saved retention falls back to 30 days`() {
    assertEquals(30, Expiry.days(null))
    assertEquals(30, Expiry.days(0))
    assertEquals(30, Expiry.days(-5))
    assertEquals(90, Expiry.days(90))
  }

  // The clock went back after a code was copied (a wrong time set, then corrected): its age reads negative and it would stay until the clock
  // caught up. A code holds no text, so dropping it early loses nothing; it goes at once.
  @Test fun `a code saved in the future after the clock went back goes at once`() {
    for (ahead in listOf(1L, 60_000L, Expiry.CODE_MS, 365 * day)) {
      assertTrue(ahead.toString(), Expiry.expired("code", now + ahead, false, now, 30))
      assertTrue(ahead.toString(), Expiry.expired("code", now + ahead, true, now, 30))
    }
    assertFalse(Expiry.expired("code", now, false, now, 30))
  }

  // A clip dated in the future (the clock went back) is not deleted on sight, but its times are brought back to now, so it ages from the
  // moment the store saw it and cannot outlive its window by more than the clock jump. Pinned clips keep their rule (never expire).
  @Test fun `a future-dated unpinned clip is clamped to now and then ages normally`() {
    for (kind in listOf("text", "secret", "image", "file")) {
      assertFalse(kind, Expiry.expired(kind, now + 365 * day, false, now, 7))
      val cols = Expiry.clampColumns(kind, now + 365 * day, null, false, now)
      assertEquals(kind, mapOf("at" to now), cols)
      val at = cols.getValue("at")
      assertFalse(kind, Expiry.expired(kind, Expiry.savedAt(kind, at, null), false, now + 7 * day - 1, 7))
      assertTrue(kind, Expiry.expired(kind, Expiry.savedAt(kind, at, null), false, now + 7 * day, 7))
    }
  }

  @Test fun `a future unpin time is clamped too, and past times are left alone`() {
    assertEquals(mapOf("pinned_at" to now), Expiry.clampColumns("text", now - day, now + day, false, now))
    assertEquals(mapOf("at" to now, "pinned_at" to now), Expiry.clampColumns("text", now + 1, now + day, false, now))
    assertEquals(emptyMap<String, Long>(), Expiry.clampColumns("text", now, now, false, now))
    assertEquals(emptyMap<String, Long>(), Expiry.clampColumns("text", now - day, null, false, now))
  }

  // `at` is the newest-clip key: a pinned clip left dated a year ahead stayed the newest, so dedupe and "forget the deleted newest clip"
  // compared against it instead of the clip really copied last.
  @Test fun `a pinned clip's newest-clip time is clamped, its pin time is not, and codes are never clamped`() {
    for (kind in listOf("text", "secret", "image")) {
      assertEquals(kind, mapOf("at" to now), Expiry.clampColumns(kind, now + day, now + day, true, now))
      assertEquals(kind, emptyMap<String, Long>(), Expiry.clampColumns(kind, now, now + day, true, now))
      assertFalse(kind, Expiry.expired(kind, now + day, true, now, 7))
    }
    // A future-dated code is deleted instead (see above), so it is never rewritten.
    assertEquals(emptyMap<String, Long>(), Expiry.clampColumns("code", now + day, null, false, now))
  }

  @Test fun `every retention choice keeps a clip one millisecond short of it and drops it at it`() {
    for (d in Expiry.CHOICES) {
      assertEquals(d, Expiry.days(d))
      assertFalse(d.toString(), Expiry.expired("text", now - d * day + 1, false, now, d))
      assertTrue(d.toString(), Expiry.expired("text", now - d * day, false, now, d))
      assertFalse(d.toString(), Expiry.expired("text", 0, true, Long.MAX_VALUE / 2, d))
    }
    for (bad in listOf(1, 6, 8, 29, 31, 364, 366, Int.MAX_VALUE, Int.MIN_VALUE)) assertEquals(bad.toString(), 30, Expiry.days(bad))
  }

  @Test fun `a code copied at the epoch or with no pin time still ages from its copy`() {
    assertTrue(Expiry.expired("code", Expiry.savedAt("code", 0, null), true, now, 365))
    assertEquals(now - 5, Expiry.savedAt("text", now - 5, null))
    assertEquals(now - 5, Expiry.savedAt("text", now - 5, now - 10))
  }

  @Test fun `the whole store is swept at most once an hour, at start and after the clock went back`() {
    assertTrue(Expiry.fullPruneDue(null, now))
    assertFalse(Expiry.fullPruneDue(now, now))
    assertFalse(Expiry.fullPruneDue(now - Expiry.FULL_PRUNE_MS + 1, now))
    assertTrue(Expiry.fullPruneDue(now - Expiry.FULL_PRUNE_MS, now))
    assertTrue(Expiry.fullPruneDue(now + 1, now))
  }

  @Test fun `between sweeps the indexed code delete takes exactly the codes the full sweep would`() {
    val (atOrBefore, after) = Expiry.codeGoneBounds(now)
    for (at in listOf(0L, now - Expiry.CODE_MS - 1, now - Expiry.CODE_MS, now - Expiry.CODE_MS + 1, now - 1, now, now + 1, now + day)) {
      for (pinned in listOf(true, false)) {
        assertEquals("at=$at pinned=$pinned", Expiry.expired("code", at, pinned, now, 30), at <= atOrBefore || at > after)
      }
    }
  }
}

class ExpirySweepTest {
  private val day = 86_400_000L
  private val now = 1_000 * day

  @Test fun `the sweep deletes what expired, hides an old text code and clamps a future clip`() {
    assertEquals(Expiry.Sweep.Delete, Expiry.sweep("text", "hello", now - 30 * day, false, null, now, 30))
    assertEquals(Expiry.Sweep.Keep(false, emptyMap()), Expiry.sweep("text", "hello", now - 29 * day, false, null, now, 30))
    assertEquals(Expiry.Sweep.Keep(true, emptyMap()), Expiry.sweep("text", "482913", now - 60_000L, true, now, now, 30))
    assertEquals(Expiry.Sweep.Delete, Expiry.sweep("text", "482913", now - Expiry.CODE_MS, true, now, now, 30))
    assertEquals(Expiry.Sweep.Keep(false, mapOf("at" to now)), Expiry.sweep("file", null, now + day, false, null, now, 30))
    assertEquals(Expiry.Sweep.Delete, Expiry.sweep("code", null, now + 1, false, null, now, 30))
  }
}
