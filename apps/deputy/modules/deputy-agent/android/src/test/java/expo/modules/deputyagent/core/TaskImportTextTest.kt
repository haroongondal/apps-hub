package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Wave 7: imported task text is shown to the owner and becomes their instruction, so what the screen shows is what the model gets. */
class TaskImportTextTest {
  private fun refusal(json: String): String = try {
    TaskExport.parse(json.toByteArray())
    fail("expected a refusal"); ""
  } catch (e: TaskExport.Refused) {
    e.message!!
  }

  // JSON escapes, so the source shows which invisible characters the file holds.
  @Test fun directionOverridesAndControlCharactersAreDroppedFromImportedText() {
    val json = "{\"format\":\"deputy-tasks\",\"version\":1,\"tasks\":[{\"name\":\"Al\\u202Earm\",\"task\":\"Tell me\\u202E\\u0007 my alarm\\nthen stop\",\"apps\":[]}]," +
      "\"schedules\":[{\"name\":\"Mor\\u2066ning\",\"task\":\"Read\\u200F my alarms\",\"hour\":8,\"minute\":0,\"days\":[1],\"enabled\":true}]}"
    val b = TaskExport.parse(json.toByteArray())
    assertEquals("Alarm" to "Tell me my alarm\nthen stop", b.tasks.single().let { it.name to it.task })
    assertEquals("Morning" to "Read my alarms", b.schedules.single().let { it.name to it.task })
  }

  @Test fun aTaskThatIsOnlyInvisibleCharactersIsDropped() =
    assertTrue(refusal("{\"format\":\"deputy-tasks\",\"version\":1,\"tasks\":[{\"name\":\"x\",\"task\":\"\\u202E\\u200F\",\"apps\":[]}]}").contains("no tasks"))
}
