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
    val files = listOf("a.apk.part" to 10L, "b.apk.part" to 10L, "c.apk.part" to DownloadResume.STALE_MS + 1, "d.apk" to 10L)
    assertEquals(listOf("b.apk.part", "c.apk.part"), DownloadResume.partsToDelete(files, "a.apk.part"))
    assertEquals(listOf("a.apk.part", "b.apk.part", "c.apk.part"), DownloadResume.partsToDelete(files, "x.apk.part"))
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
}
