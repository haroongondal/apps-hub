package expo.modules.notchisland.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class MessagePeekTest {
  private val on = MessagePeekSettings(on = true, apps = listOf("com.whatsapp", "com.example.chat"))
  private fun msg(key: String = "k", at: Long = 1_000, line: String = "On my way", pkg: String = "com.whatsapp") = MessageSnapshot(key, pkg, "Sam", line, at)

  @Test fun onlyAllowedNonOngoingMessages() {
    assertTrue(MessagePeek.qualifies("com.example.chat", false, "msg", false, on))
    assertFalse(MessagePeek.qualifies("com.example.chat", true, "msg", false, on))
    assertFalse(MessagePeek.qualifies("com.example.chat", false, "msg", true, on))
    assertFalse(MessagePeek.qualifies("com.other", false, "msg", false, on))
    assertFalse(MessagePeek.qualifies("com.example.chat", false, "msg", false, on.copy(on = false)))
    assertFalse(MessagePeek.qualifies("com.example.chat", false, "email", false, on))
  }

  @Test fun aMissingCategoryCountsOnlyForKnownMessagingApps() {
    assertTrue(MessagePeek.qualifies("com.whatsapp", false, null, false, on))
    assertFalse(MessagePeek.qualifies("com.example.chat", false, null, false, on))
    assertFalse(MessagePeek.qualifies("com.whatsapp", false, "call", false, on))
  }

  @Test fun theDefaultIsOffAndEmpty() {
    assertFalse(MessagePeekSettings().on)
    assertTrue(MessagePeekSettings().apps.isEmpty())
    assertFalse(MessagePeek.qualifies("com.whatsapp", false, "msg", false, MessagePeekSettings()))
  }

  @Test fun theLineIsOneLineOfAtMost60Characters() {
    assertEquals("Hi there how are you", MessagePeek.line("Hi there\n  how\tare you "))
    val long = "a".repeat(100)
    val cut = MessagePeek.line(long)
    assertEquals(60, cut.length)
    assertTrue(cut.endsWith("…"))
    assertEquals("x".repeat(60), MessagePeek.line("x".repeat(60)))
    assertEquals("", MessagePeek.line(null))
  }

  @Test fun theCutNeverSplitsAnEmoji() {
    val smile = "😀"
    assertEquals("a".repeat(58) + "…", MessagePeek.line("a".repeat(58) + smile + "bbbb"))
    assertEquals("a".repeat(57) + smile + "…", MessagePeek.line("a".repeat(57) + smile + "bbbb"))
  }

  @Test fun noSenderNoRow() {
    assertNull(MessagePeek.snapshot("k", "com.whatsapp", "  ", "Hello", 1))
    assertNull(MessagePeek.snapshot("k", "com.whatsapp", null, "Hello", 1))
    assertEquals(MessageSnapshot("k", "com.whatsapp", "Sam", "", 1), MessagePeek.snapshot("k", "com.whatsapp", "Sam", null, 1))
  }

  @Test fun theNewestWinsAndASameRepostKeepsTheFirst() {
    val a = msg("a", 1_000)
    val b = msg("b", 2_000)
    assertSame(a, MessagePeek.next(null, a))
    assertSame(b, MessagePeek.next(a, b))
    assertSame(b, MessagePeek.next(b, a))
    val repost = msg("a", 5_000)
    assertSame(a, MessagePeek.next(a, repost))
    val newer = msg("a", 5_000, line = "Here now")
    assertSame(newer, MessagePeek.next(a, newer))
  }

  @Test fun showsForEightSecondsAfterPosting() {
    val m = msg(at = 10_000)
    assertEquals(8_000, MessagePeek.remainingMs(m, on, 10_000, 0, false))
    assertEquals(3_000, MessagePeek.remainingMs(m, on, 15_000, 0, false))
    assertEquals(0, MessagePeek.remainingMs(m, on, 18_000, 0, false))
    assertEquals(0, MessagePeek.remainingMs(m, on, 30_000, 0, false))
    // A clock set back never stretches it past 8 s.
    assertEquals(8_000, MessagePeek.remainingMs(m, on, 1_000, 0, false))
  }

  @Test fun hiddenOnceThePillClosesAfterThePost() {
    val m = msg(at = 10_000)
    assertEquals(0, MessagePeek.remainingMs(m, on, 12_000, 11_000, false))
    assertEquals(0, MessagePeek.remainingMs(m, on, 12_000, 10_000, false))
    assertEquals(6_000, MessagePeek.remainingMs(m, on, 12_000, 9_999, false))
  }

  @Test fun neverDuringACallOrWhenNotAllowed() {
    val m = msg(at = 10_000)
    assertEquals(0, MessagePeek.remainingMs(m, on, 11_000, 0, true))
    assertEquals(0, MessagePeek.remainingMs(m, on.copy(on = false), 11_000, 0, false))
    assertEquals(0, MessagePeek.remainingMs(m, on.copy(apps = listOf("com.example.chat")), 11_000, 0, false))
    assertEquals(0, MessagePeek.remainingMs(null, on, 11_000, 0, false))
  }

  @Test fun theRowIs64dp() {
    assertEquals(64, PillGeometry.rowDp("message"))
  }

  @Test fun packagePattern() {
    assertTrue(MessagePeek.PACKAGE.matches("org.telegram.messenger"))
    assertTrue(MessagePeek.PACKAGE.matches("com.whats_app2"))
    assertFalse(MessagePeek.PACKAGE.matches(""))
    assertFalse(MessagePeek.PACKAGE.matches("com.evil/app"))
    assertFalse(MessagePeek.PACKAGE.matches("a".repeat(151)))
  }

  // A private message peeked while unlocked kept its full sender and text when the phone locked inside its 8 s.
  @Test fun whileLockedOnlyThePublicVersionShowsAndWithoutOneNothing() {
    val private = MessagePeek.snapshot("k", "com.whatsapp", "Dr Khan", "Your test results are in", 1_000, publicTitle = "WhatsApp", publicText = "1 new message")!!
    assertEquals("Dr Khan", MessagePeek.forLock(private, locked = false)?.sender)
    val locked = MessagePeek.forLock(private, locked = true)!!
    assertEquals("WhatsApp", locked.sender)
    assertEquals("1 new message", locked.line)
    assertEquals(locked, MessagePeek.forLock(private, locked = null))
    val noPublic = MessagePeek.snapshot("k", "com.whatsapp", "Dr Khan", "Your test results are in", 1_000, publicTitle = null, publicText = null)!!
    assertNull(MessagePeek.forLock(noPublic, locked = true))
    assertNull(MessagePeek.forLock(noPublic, locked = null))
    assertEquals("Your test results are in", MessagePeek.forLock(noPublic, locked = false)?.line)
    val open = MessagePeek.snapshot("k", "com.whatsapp", "Sam", "On my way", 1_000)!!
    assertEquals(open, MessagePeek.forLock(open, locked = true))
    assertNull(MessagePeek.forLock(null, locked = false))
  }

  // Another person's text could reorder itself (U+202E) or hide marks in the pill; the same characters as Halo's link cleaner go.
  @Test fun directionAndInvisibleCharactersAreTakenOutOfSenderAndText() {
    val m = MessagePeek.snapshot("k", "com.whatsapp", "BANK\u202Eknab\u2066", "Pay\u200E now\u061C\u2060\uFEFF please\u2069", 1)!!
    assertEquals("BANK knab", m.sender)
    assertEquals("Pay now please", m.line)
    assertEquals("علی", MessagePeek.line("\u202Bعلی\u202C"))
    assertNull(MessagePeek.snapshot("k", "com.whatsapp", "\u202E\u200F\uFEFF", "hi", 1))
    assertEquals("a b", MessagePeek.line("a\u0000\u0007b"))
  }

  // The same message posted again as private kept the earlier public snapshot, and with it the full text for the lock screen.
  @Test fun aRepostThatChangesOnlyTheLockScreenVersionReplacesTheSnapshot() {
    val public = MessagePeek.snapshot("k", "com.whatsapp", "Sam", "Results are in", 1_000)!!
    val private = MessagePeek.snapshot("k", "com.whatsapp", "Sam", "Results are in", 1_000, publicTitle = null, publicText = null)!!
    assertSame(private, MessagePeek.next(public, private))
    assertNull(MessagePeek.forLock(MessagePeek.next(public, private), locked = true))
    val again = MessagePeek.snapshot("k", "com.whatsapp", "Sam", "Results are in", 2_000, publicTitle = null, publicText = null)!!
    assertSame(private, MessagePeek.next(private, again))
  }

  // The row's 500 ms lock check ran forever once the peek ended with the card folded; it now stops when the 8 s are over.
  @Test fun theRowsLockCheckStopsWhenThePeekEnds() {
    val private = MessagePeek.snapshot("k", "com.whatsapp", "Dr Khan", "Results", 1_000, publicTitle = null, publicText = null)!!
    assertEquals(PeekWatch.SHOW, MessagePeek.watch(private, locked = false, now = 1_000))
    assertEquals(PeekWatch.EMPTY, MessagePeek.watch(private, locked = true, now = 1_000))
    assertEquals(PeekWatch.EMPTY, MessagePeek.watch(private, locked = null, now = 8_999))
    assertEquals(PeekWatch.STOP, MessagePeek.watch(private, locked = false, now = 1_000 + MessagePeek.SHOW_MS))
    assertEquals(PeekWatch.STOP, MessagePeek.watch(private, locked = true, now = 100_000))
    assertEquals(PeekWatch.STOP, MessagePeek.watch(null, locked = false, now = 1_000))
  }
}
