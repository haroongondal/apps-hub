package expo.modules.storeinstaller

import expo.modules.storeinstaller.DownloadResume.Reply
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DownloadResumeTest {
  @Test fun asksForTheRestOfAKeptPartialFile() {
    assertEquals(40_000_000L, DownloadResume.startOffset(40_000_000, 60_000))
  }

  @Test fun startsAtZeroWithNoPartialFileOrAStaleOne() {
    assertEquals(0L, DownloadResume.startOffset(0, 0))
    assertEquals(0L, DownloadResume.startOffset(5, DownloadResume.STALE_MS + 1))
    assertEquals(0L, DownloadResume.startOffset(5, -1))
  }

  @Test fun a206ForTheAskedOffsetAppends() {
    assertEquals(Reply.Append(100), DownloadResume.reply(206, 40, "bytes 40-99/100", 60))
  }

  @Test fun a206WithoutATotalUsesTheLength() {
    assertEquals(Reply.Append(100), DownloadResume.reply(206, 40, "bytes 40-99/*", 60))
  }

  @Test fun a206ForAnotherOffsetFails() {
    assertTrue(DownloadResume.reply(206, 40, "bytes 0-99/100", 100) is Reply.Fail)
    assertTrue(DownloadResume.reply(206, 40, null, 60) is Reply.Fail)
  }

  @Test fun aWrongPartDropsThePartialSoTheNextTryStartsClean() {
    assertTrue((DownloadResume.reply(206, 40, "bytes 0-99/100", 100) as Reply.Fail).dropPart)
    assertTrue(!(DownloadResume.reply(403, 0, null, 0) as Reply.Fail).dropPart)
  }

  @Test fun deletesPartsOfOtherReleasesAndStaleOnes() {
    val idle = DownloadResume.BUSY_MS + 1
    val files = listOf("a.apk.part" to 10L, "b.apk.part" to idle, "c.apk.part" to DownloadResume.STALE_MS + 1, "d.apk" to idle)
    assertEquals(listOf("b.apk.part", "c.apk.part"), DownloadResume.partsToDelete(files, "a.apk.part"))
    assertEquals(listOf("b.apk.part", "c.apk.part"), DownloadResume.partsToDelete(files, "x.apk.part"))
  }

  // Two apps downloading at once (Install tapped on both rows): the second start must not delete the first one's part,
  // or the first fails after its whole download when it renames the part it was writing.
  @Test fun leavesAnotherDownloadsLivePartAlone() {
    val files = listOf("a.apk.part" to 1_000L, "b.apk.part" to 0L, "c.apk.part" to DownloadResume.BUSY_MS - 1)
    assertEquals(emptyList<String>(), DownloadResume.partsToDelete(files, "b.apk.part"))
    assertEquals(listOf("a.apk.part"), DownloadResume.partsToDelete(listOf("a.apk.part" to DownloadResume.BUSY_MS), "b.apk.part"))
    // A part with a time in the future (clock moved) is not trusted as busy.
    assertEquals(listOf("a.apk.part"), DownloadResume.partsToDelete(listOf("a.apk.part" to -5L), "b.apk.part"))
  }

  @Test fun anInstallClearsItsOwnFileAndIdleOnesButNotAnotherAppsDownload() {
    val idle = DownloadResume.BUSY_MS + 1
    val files = listOf("a.apk" to 5L, "b.apk.part" to 5L, "c.apk" to 5L, "d.apk.part" to idle, "e.apk" to idle)
    assertEquals(listOf("a.apk", "d.apk.part", "e.apk"), DownloadResume.filesToClearAfterInstall(files, "a.apk"))
    // An older Store's install result names no file: only idle files go.
    assertEquals(listOf("d.apk.part", "e.apk"), DownloadResume.filesToClearAfterInstall(files, null))
  }

  @Test fun a200MeansTheServerIgnoredRangeSoRestart() {
    assertEquals(Reply.Restart(100), DownloadResume.reply(200, 40, null, 100))
    assertEquals(Reply.Restart(-1), DownloadResume.reply(200, 0, null, -1))
  }

  @Test fun a416DropsThePartialAndRetriesOnce() {
    assertEquals(Reply.DropAndRetry, DownloadResume.reply(416, 40, "bytes */40", 0))
    assertTrue(DownloadResume.reply(416, 0, null, 0) is Reply.Fail)
  }

  @Test fun otherCodesFailWithTheStatus() {
    val r = DownloadResume.reply(403, 0, null, 0) as Reply.Fail
    assertTrue(r.message.contains("HTTP 403"))
  }

  @Test fun parsesContentRange() {
    assertEquals(DownloadResume.ContentRange(1, 9, 10), DownloadResume.parseContentRange("bytes 1-9/10"))
    assertNull(DownloadResume.parseContentRange("bytes 9-1/10"))
    assertNull(DownloadResume.parseContentRange("items 1-9/10"))
    assertNull(DownloadResume.parseContentRange(null))
  }

  @Test fun contentRangeEdges() {
    assertEquals(DownloadResume.ContentRange(0, 0, 1), DownloadResume.parseContentRange("  bytes 0-0/1 "))
    assertEquals(DownloadResume.ContentRange(5, 9, null), DownloadResume.parseContentRange("bytes 5-9/*"))
    // Too big for a Long, other digit scripts, a missing part and two ranges are not read.
    assertNull(DownloadResume.parseContentRange("bytes 99999999999999999999-1/2"))
    assertNull(DownloadResume.parseContentRange("bytes ٤-٩/١٠"))
    assertNull(DownloadResume.parseContentRange("bytes -9/10"))
    assertNull(DownloadResume.parseContentRange("bytes 0-1/2, 4-5/6"))
    assertNull(DownloadResume.parseContentRange(""))
  }

  @Test fun aBigFileResumesPastFourGigabytes() {
    val offset = 5_000_000_000L
    assertEquals(offset, DownloadResume.startOffset(offset, 0))
    assertEquals(Reply.Append(6_000_000_000L), DownloadResume.reply(206, offset, "bytes $offset-5999999999/6000000000", 1_000_000_000L))
    assertEquals(Reply.Append(-1L), DownloadResume.reply(206, offset, "bytes $offset-5999999999/*", -1L))
  }

  @Test fun theStaleLimitIsInclusiveAndAFutureTimeIsNotTrusted() {
    assertEquals(7L, DownloadResume.startOffset(7, DownloadResume.STALE_MS))
    assertEquals(0L, DownloadResume.startOffset(7, DownloadResume.STALE_MS + 1))
    assertEquals(listOf("a.part"), DownloadResume.partsToDelete(listOf("a.part" to -1L), "a.part"))
    assertEquals(emptyList<String>(), DownloadResume.partsToDelete(listOf("a.part" to DownloadResume.STALE_MS, "a.apk" to 0L), "a.part"))
  }

  // A part kept 40 minutes ago is resumed, but its first new write can be 75 s away. Unless it is marked busy at the
  // start, another app's download starting in that gap sees it as idle and deletes it.
  @Test fun aResumedOldPartIsMarkedBusyBeforeItsFirstWrite() {
    val forty = 40L * 60 * 1000
    val s = DownloadResume.start(1_000, forty)
    assertEquals(DownloadResume.Start(1_000, markPartBusy = true), s)
    assertEquals(listOf("a.apk.part"), DownloadResume.partsToDelete(listOf("a.apk.part" to forty), "b.apk.part"))
    assertEquals(emptyList<String>(), DownloadResume.partsToDelete(listOf("a.apk.part" to 0L), "b.apk.part"))
    // Nothing to keep, or too old to trust: there is no part to mark.
    assertEquals(DownloadResume.Start(0, markPartBusy = false), DownloadResume.start(0, 0))
    assertEquals(DownloadResume.Start(0, markPartBusy = false), DownloadResume.start(5, DownloadResume.STALE_MS + 1))
  }

  @Test fun busyIsTheLastThirtyMinutesAndNeverAFutureTime() {
    assertTrue(DownloadResume.isBusy(0))
    assertTrue(DownloadResume.isBusy(DownloadResume.BUSY_MS - 1))
    assertTrue(!DownloadResume.isBusy(DownloadResume.BUSY_MS))
    assertTrue(!DownloadResume.isBusy(-1))
  }
}
