package expo.modules.deputyagent.core

import java.time.ZoneOffset
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Wave 14: route memory matches tasks by their words, in every script the owner may type in. */
class RouteMemoryWordsTest {
  @get:Rule val tmp = TemporaryFolder()
  private var clock = 1_793_268_900_000L

  private fun RunStore.done(id: String, task: String) {
    start(id, task, "m", "on_demand")
    record(RunEvent.Step(id, 1, "WhatsApp", "Open com.whatsapp", "allow", "Opened WhatsApp.", 0.0))
    record(RunEvent.Finished(id, RunStatus.DONE, "x", 0.0))
    clock += 60_000
  }

  private fun store() = RunStore(tmp.root, { clock }, ZoneOffset.UTC)

  // Devanagari vowel signs and the virama are combining marks: a word must not fall apart at them.
  @Test fun aHindiTaskRecallsTheRouteOfASimilarHindiTask() {
    val s = store()
    s.done("r1", "मम्मी को व्हाट्सएप पर संदेश भेजो")
    val memory = s.recall("मम्मी को व्हाट्सएप पर फोटो भेजो")
    assertNotNull(memory)
    assertTrue(memory!!, memory.contains("Open com.whatsapp"))
  }

  @Test fun anArabicTaskWrittenWithVowelMarksRecallsItsOwnRoute() {
    val s = store()
    s.done("r1", "أَرْسِلْ رِسَالَةً إِلَى أَحْمَد")
    assertNotNull(s.recall("أَرْسِلْ رِسَالَةً إِلَى أَحْمَد الْيَوْم"))
  }

  @Test fun hindiTasksThatShareNoWordsRecallNothing() {
    val s = store()
    s.done("r1", "मम्मी को व्हाट्सएप पर संदेश भेजो")
    assertNull(s.recall("कल सुबह सात बजे का अलार्म लगाओ"))
  }
}
