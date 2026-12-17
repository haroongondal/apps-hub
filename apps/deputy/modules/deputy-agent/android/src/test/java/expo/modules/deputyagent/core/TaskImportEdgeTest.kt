package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Wave 7: import files that are odd but not Deputy's own export. */
class TaskImportEdgeTest {
  private fun refusal(json: String): String = try {
    TaskExport.parse(json.toByteArray())
    fail("expected a refusal"); ""
  } catch (e: TaskExport.Refused) {
    e.message!!
  } catch (e: Exception) {
    fail("expected a refusal the owner can read, got ${e::class.simpleName}"); ""
  }

  private val one = """"version":1,"tasks":[{"name":"Alarm","task":"Tell me my next alarm","apps":[]}]"""

  @Test fun aFormatThatIsNotTextIsRefusedInPlainWords() {
    for (format in listOf("{}", "[\"deputy-tasks\"]")) {
      assertTrue(refusal("""{"format":$format,$one}""").contains("not a Deputy tasks file"))
    }
  }

  @Test fun aFileSavedWithAByteOrderMarkStillImports() {
    val bundle = TaskExport.parse(("\uFEFF{\"format\":\"deputy-tasks\",$one}").toByteArray())
    assertEquals(listOf("Alarm"), bundle.tasks.map { it.name })
  }

  @Test fun malformedAppNamesKeepTheTaskLimitedRatherThanFreeingIt() {
    // Dropping them would turn a limited task into one that may use any app.
    val b = TaskExport.parse("""{"format":"deputy-tasks","version":1,"tasks":[{"name":"x","task":"t","apps":["not a package"]}]}""".toByteArray())
    assertEquals(setOf("not a package"), SavedTask.allowList(b.tasks.single().apps))
  }
}
