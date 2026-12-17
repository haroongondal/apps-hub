package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FakeTextFile : TextFile {
  var text: String? = null
  override fun read(): String? = text
  override fun write(text: String) {
    this.text = text
  }
}

class QueueStoreTest {
  private val jobs = decodeJobs(fixtureText("job-examples.json"))

  @Test
  fun loadsAnEmptyQueueWhenNothingWasSaved() {
    assertEquals(emptyList<Job>(), QueueStore(FakeTextFile()).load())
  }

  @Test
  fun savesAndLoadsTheSameJobs() {
    val store = QueueStore(FakeTextFile())
    store.save(jobs)
    assertEquals(jobs, store.load())
  }

  @Test
  fun aRunningJobComesBackInterruptedAndIsNotRestarted() {
    val file = FakeTextFile()
    val store = QueueStore(file)
    store.save(listOf(jobs[1]))
    store.save(reduce(store.load(), QueueEvent.Interrupt))
    val reloaded = store.load()
    assertEquals(JobState.INTERRUPTED, reloaded[0].state)
    assertNull(nextRunnable(reloaded))
    assertEquals(reloaded, QueueStore(file).load())
  }

  @Test
  fun aFileThatDoesNotParseReadsAsAnEmptyQueue() {
    for (text in listOf("", "{", "not json", "{\"jobs\":[]}", "null")) {
      val file = FakeTextFile().apply { this.text = text }
      assertEquals(text, emptyList<Job>(), QueueStore(file).load())
    }
  }

  @Test
  fun aRowFromAnotherBuildIsLeftOutAndTheRestStillLoad() {
    val file = FakeTextFile()
    QueueStore(file).save(jobs)
    val good = kotlinx.serialization.json.Json.parseToJsonElement(file.text!!) as kotlinx.serialization.json.JsonArray
    val unknownTool = kotlinx.serialization.json.Json.parseToJsonElement(
      """{"id":"x1","inputId":"content://m/1","inputName":"a.mp4","plan":{"tool":"teleport"},"state":"queued","progress":0,"attempt":1}""",
    )
    val unknownState = kotlinx.serialization.json.Json.parseToJsonElement(
      """{"id":"x2","inputId":"content://m/1","inputName":"a.mp4","plan":{"tool":"photo-index"},"state":"warping","progress":0,"attempt":1}""",
    )
    file.text = kotlinx.serialization.json.JsonArray(listOf(unknownTool) + good + unknownState + kotlinx.serialization.json.JsonPrimitive(3)).toString()
    val loaded = QueueStore(file).load()
    assertEquals(jobs, loaded)
    // the service's start-up step saves the cleaned list, so the bad rows do not come back
    QueueStore(file).save(reduce(loaded, QueueEvent.Interrupt))
    assertEquals(jobs.size, QueueStore(file).load().size)
  }

  @Test
  fun unreadableEncoderStatsReadAsNoneAndRecordingStillWorks() {
    for (text in listOf("garbage", "[1,2]", "{\"hw-h264/cbr\":\"x\",\"x264/cbr\":[1.1,\"y\"],\"hw-hevc/cbr\":[0.9]}")) {
      val file = FakeTextFile().apply { this.text = text }
      val stats = EncoderStatsStore(file)
      val before = stats.all()
      org.junit.Assert.assertTrue(text, before.keys.all { it == "hw-hevc/cbr" })
      stats.record("hw-h264/cbr", 1.2)
      assertEquals(listOf(1.2), stats.all()["hw-h264/cbr"])
    }
  }
}
