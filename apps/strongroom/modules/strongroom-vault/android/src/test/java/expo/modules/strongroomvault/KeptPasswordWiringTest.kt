package expo.modules.strongroomvault

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The rules for a kept old password and its waiting login live in the core, where they are tested. These activities and services need a
 * Context, so this pins that they go through those rules, as AutoLockWiringTest does for the auto-lock.
 */
class KeptPasswordWiringTest {
  private fun source(path: String) = File("src/main/java/expo/modules/strongroomvault/$path").also { assertTrue("${it.absolutePath} not found", it.isFile) }.readText()

  private fun String.part(from: String, to: String): String {
    assertTrue("$from not found", from in this)
    return substringAfter(from).substringBefore(to)
  }

  @Test fun autofillTakesItsPasswordsFromTheCoreRules() {
    val respond = source("android/StrongroomAutofillService.kt").part("private fun respond(", "private fun save(")
    assertTrue("NewPasswords.offers(contents, index, requester," in respond)
    assertFalse("a suggestion made here would skip the rule", "PasswordGenerator" in respond)
    assertTrue("val entries = contents?.offered" in respond)
    assertFalse("kept old passwords must not be offered", "contents.entries" in respond || ".all()" in respond)
  }

  @Test fun everySaveGoesThroughTheStoredList() {
    val holder = source("android/VaultHolder.kt")
    assertTrue("Fixes.applySaves(get(context), saves, synchronized(fixesFile) { file(context, FIXES_FILE).readOrNull() })" in holder)
    assertTrue("a save kept while locked", "applySaves(context, plan.apply)" in holder.part("fun applyPending(", "fun passwordUnlock("))
    assertTrue("a save while open", "applySaves(context, listOf(save))" in holder.part("fun keep(", "fun applyPending("))
    assertTrue("VaultHolder.keep(this, save)" in source("android/StrongroomAutofillService.kt"))
    for (f in File("src/main/java").walk().filter { it.name.endsWith(".kt") && it.name != "Fixes.kt" }) assertFalse("${f.name} skips the list", "Saves.apply(" in f.readText().replace("Fixes.applySaves(", ""))
  }

  // Android offers no save on a page that holds only what we filled, so a suggestion that was filled but not kept would be lost.
  @Test fun aSuggestionIsKeptBeforeItIsFilled() {
    val respond = source("android/StrongroomAutofillService.kt").part("private fun respond(", "private fun save(")
    assertTrue("a password made here is filled only if it is saved already", "if (new.username != null) Datasets.suggested(targets, new.password, shown) else Datasets.toMake(" in respond)
    val taken = source("android/SuggestActivity.kt")
    assertTrue(taken.indexOf("if (VaultHolder.keep(this, made))") in 0 until taken.indexOf("Datasets.suggested("))
    assertEquals("one place fills it", 1, taken.split("setResult(RESULT_OK").size - 1)
    val body = source("android/Datasets.kt").part("fun toMake(", "\n  }")
    assertFalse("the password never travels in an intent", "password" in body)
  }

  @Test fun theExportCountsTheNewPasswordsItLacks() {
    val body = source("StrongroomVaultModule.kt").part("AsyncFunction(\"exportAll\")", "AsyncFunction(\"")
    assertTrue("val vault = guard { vault().contents() }" in body && "\"newPasswordsSkipped\" to vault.lostNewPasswords" in body)
  }

  // The address goes to whatever app opens web pages, so nothing else may be in the intent.
  @Test fun openSiteSendsOnlyTheSavedAddress() {
    val body = source("StrongroomVaultModule.kt").part("Function(\"openSite\")", "Function(\"")
    assertTrue("let(Fixes::siteUrl)" in body)
    assertTrue("Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)" in body)
    assertEquals(1, body.split("Intent(Intent.").size - 1)
    for (extra in listOf("putExtra", "ClipData", "setData", "username", "password", "SensitiveClipboard")) assertFalse(extra, extra in body)
  }

  @Test fun theUnlockScreenTiesNothingTheLinkPromptRefuses() {
    val unlock = source("android/UnlockActivity.kt")
    assertTrue("LinkPrompt.build(it, req.requester, who.installedFromFile, kept)" in unlock)
    val prompt = unlock.part("private fun linkPrompt(", "private fun fill(")
    assertTrue(prompt.indexOf("if (prompt.mayTie) {") in 0 until prompt.indexOf("Saves.link("))
    assertEquals("one place ties a login", 1, unlock.split("Saves.link(").size - 1)
    assertTrue("the label, not the stored name", "screen(row.name, null)" in prompt)
  }
}
