package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class SubmittedTest {
  private fun page(vararg tokens: String) = FormDetector.detect(
    tokens.mapIndexed { i, t -> FieldNode(i, listOf(t).filter { it.isNotEmpty() }, 0, if (t == "username" || t == "email") "text" else "password", null, null, null, null, "shop.example") },
  )

  private fun saved(form: DetectedForm, vararg values: String?) = Submitted.of(form, values.toList())?.let { Triple(it.username, it.password, it.current) }

  // Every form here used to save its first password box, on a change form the old password.
  @Test fun aChangeFormSavesTheNewPassword() {
    assertEquals(Triple("sam", "made-up-new", "made-up-old"), saved(page("username", "current-password", "new-password", "new-password"), "sam", "made-up-old", "made-up-new", "made-up-new"))
    assertEquals(Triple("", "made-up-new", "made-up-old"), saved(page("", "", ""), "made-up-old", "made-up-new", "made-up-new"))
    assertEquals(Triple("", "made-up-new", "made-up-old"), saved(page("current-password", ""), "made-up-old", "made-up-new"))
  }

  @Test fun aSignUpAndASignInSaveTheirOnePassword() {
    assertEquals(Triple("sam@shop.example", "made-up-1", null), saved(page("email", "", ""), "sam@shop.example", "made-up-1", "made-up-1"))
    assertEquals(Triple("sam@shop.example", "made-up-1", null), saved(page("email", "new-password", ""), "sam@shop.example", "made-up-1", "made-up-1"))
    assertEquals(Triple("sam", "made-up-1", null), saved(page("username", "current-password"), "sam", "made-up-1"))
    assertEquals(Triple("", "made-up-1", null), saved(page(""), "made-up-1"))
  }

  // A page with both forms on it: the person signed in with the first box and left the new ones empty.
  @Test fun emptyNewPasswordBoxesLeaveTheOneThatWasTyped() {
    assertEquals(Triple("sam", "made-up-1", null), saved(page("username", "current-password", "new-password"), "sam", "made-up-1", ""))
    assertEquals(Triple("sam", "made-up-1", null), saved(page("username", "current-password", "new-password"), "sam", "made-up-1", null))
  }

  @Test fun nothingTypedSavesNothing() {
    assertNull(saved(page("username", "current-password"), "sam", ""))
    assertNull(saved(page("username", ""), null, null))
    assertNull(saved(page("username"), "sam"))
  }

  // Android asks to save only when a box it was told of has changed; a filled suggestion counts as unchanged, the current password typed beside it doesn't.
  @Test fun androidWatchesTheUsernameAndTheCurrentPasswordBesideTheOneItSaves() {
    val change = page("username", "current-password", "new-password", "new-password")
    assertEquals(2 to listOf(0, 1), Submitted.box(change) to Submitted.beside(change))
    val signUp = page("email", "", "")
    assertEquals(1 to listOf(0), Submitted.box(signUp) to Submitted.beside(signUp))
    assertEquals(0 to emptyList<Int>(), Submitted.box(page("")) to Submitted.beside(page("")))
    assertNull(Submitted.box(page("username")))
  }

  @Test fun itNeverPrintsAPassword() {
    val text = Submitted.of(page("current-password", "new-password"), listOf("made-up-old", "made-up-new")).toString()
    assertFalse(text, "made-up" in text)
  }
}
