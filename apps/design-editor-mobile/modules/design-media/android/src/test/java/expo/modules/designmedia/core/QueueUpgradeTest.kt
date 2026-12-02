package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Test

// A queue file as an earlier build left it: a compose job from before music, volume, stills and the clip frame rate, and a
// finished size job from before attempts were kept. Every job loads, with the fields added since at their defaults.
class QueueUpgradeTest {
  private val stage2 = """[
    {"id":"j1","inputId":"content://media/external/video/media/41","inputName":"شادی.mp4","state":"queued","progress":0,"attempt":1,"outputs":[],
     "plan":{"tool":"compose","clips":[{"uri":"content://media/external/video/media/41","name":"شادی.mp4","inS":0,"outS":12.5,"hasAudio":true},
       {"uri":"content://media/external/video/media/42","name":"b.mp4","inS":3,"outS":9,"hasAudio":false}],
       "width":1080,"height":1920,"fps":30,"videoBps":6000000,"plannedBytes":9000000,"ext":"mp4"}},
    {"id":"j2","inputId":"content://media/external/video/media/7","inputName":"clip.mp4","state":"done","progress":1,"attempt":2,
     "startedAt":1764000000000,"finishedAt":1764000060000,"outputs":[],
     "plan":{"tool":"photo-index"}}
  ]"""

  @Test fun everyJobFromTheEarlierBuildLoadsWithTheNewFieldsAtTheirDefaults() {
    val file = FakeTextFile().apply { text = stage2 }
    val jobs = QueueStore(file).load()
    assertEquals(listOf("j1", "j2"), jobs.map { it.id })
    val plan = jobs[0].plan as ComposePlan
    assertEquals(listOf(1.0, 1.0), plan.clips.map { it.volume })
    assertEquals(listOf(false, false), plan.clips.map { it.still })
    assertEquals(listOf(0.0, 0.0), plan.clips.map { it.fps })
    assertEquals(emptyList<ComposeMusic>(), plan.music)
    assertEquals("شادی.mp4", jobs[0].inputName)
    assertEquals(JobState.DONE, jobs[1].state)
    assertEquals(emptyList<Any>(), jobs[1].attempts)
    // The next save writes them back in today's shape, and they load the same.
    QueueStore(file).save(jobs)
    assertEquals(jobs, QueueStore(file).load())
  }
}
