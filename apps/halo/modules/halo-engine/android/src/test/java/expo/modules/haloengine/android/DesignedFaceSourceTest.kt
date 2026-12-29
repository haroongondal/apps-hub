package expo.modules.haloengine.android

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Android side of a designed face, which no JVM test can run: read from the source. */
class DesignedFaceSourceTest {
  private fun source(name: String) = File("src/main/java/expo/modules/haloengine/android/$name.kt").readText()
  private val add = source("AddFaceActivity")
  private val aod = source("AodContent")

  @Test fun theFaceIsReadOnlyFromTheAppThatAskedAndSavedOnlyOnATap() {
    val order = listOf("AppLinkActivityCaller.allowed(this)", "granted() ?: return", "openInputStream(").map { add.substringAfter("override fun onCreate(").indexOf(it) }
    assertTrue("$order", order.all { it >= 0 } && order == order.sorted())
    assertTrue(add.substringAfter("private fun granted()").substringBefore("\n  }").contains("uri.takeIf { mine"))
    assertEquals("read in one place", 1, Regex("openInputStream\\(").findAll(add).count())
    assertTrue(add.contains("readAtMost(FaceFile.MAX_BYTES)"))
    assertEquals("saved in one place", 1, Regex("SettingsStore\\.\\w+\\(this, face").findAll(add).count())
    assertFalse(add.contains("SettingsStore.write("))
    val save = source("SettingsStore").substringAfter("fun addFace(").substringBefore("\n  }\n")
    val steps = listOf("Backgrounds.prepare(", "synchronized(this)", "load(ctx)", "Backgrounds.place(", "write(ctx,").map { save.indexOf(it) }
    assertTrue("the slow picture outside the lock, then all that reads and writes the settings inside it: $steps", steps.all { it >= 0 } && steps == steps.sorted())
    assertEquals("only the two buttons save", 2, Regex("setOnClickListener \\{ save\\(").findAll(add).count())
  }

  @Test fun haloStaysWithoutInternet() {
    assertTrue(File("../../../android/app/src/release/AndroidManifest.xml").readText().contains("android.permission.INTERNET\" tools:node=\"remove\""))
    assertFalse(File("src/main/AndroidManifest.xml").readText().contains("INTERNET"))
  }

  @Test fun thePictureMovesWithItsPartsAndAPlainPhotoDriftsToo() {
    val draw = source("FaceView").substringAfter("override fun onDraw(").substringBefore("\n  }\n")
    assertTrue("one shift for both", draw.indexOf("canvas.translate(") in 0 until draw.indexOf("drawBitmap(") && draw.indexOf("drawBitmap(") < draw.indexOf("painter.draw("))
    val burnIn = aod.substringAfter("private val burnIn = object").substringBefore("\n  }\n")
    assertTrue(burnIn.contains("photo.translationX = shift[0]") && burnIn.contains("photo.translationY = shift[1]"))
    assertTrue(aod.contains("BurnIn.cover("))
  }

  @Test fun anOpenHaloHearsOfTheFaceAndCannotWriteItAway() {
    val store = source("SettingsStore")
    assertTrue(store.substringAfter("fun addFace(").substringBefore("\n  }\n").contains("onFaceAdded?.invoke()"))
    assertTrue(store.substringAfter("fun writeFromApp(").substringBefore("\n  }\n").contains("FaceFile.keep("))
    val module = File("src/main/java/expo/modules/haloengine/HaloEngineModule.kt").readText()
    assertTrue(module.contains("Function(\"setSettings\") { json: String -> SettingsStore.writeFromApp(context, json) }"))
    assertTrue(module.contains("Function(\"getSettings\") { SettingsStore.readForApp(context) }"))
    assertTrue(module.contains("SettingsStore.onFaceAdded = { sendEvent(FACE_ADDED_EVENT) }"))
  }

  // Loading, changing and writing in one go: whoever loads before another writes would undo that other change.
  @Test fun everyWriterHoldsTheLockFromLoadToWrite() {
    val store = source("SettingsStore")
    assertTrue("only the store itself can write", store.contains("  private fun write("))
    assertTrue(Regex("@Synchronized\\s+fun change\\(").containsMatchIn(store))
    for (name in listOf("ThemeFiles", "HaloTiles", "Backgrounds")) assertTrue(name, source(name).contains("SettingsStore.change("))
    val import = source("ThemeFiles").substringAfter("fun apply(").substringBefore("\n  }\n")
    assertTrue("photos are made before the lock and only moved inside it", import.indexOf("Backgrounds.prepare(") in 0 until import.indexOf("SettingsStore.change(") && import.indexOf("Backgrounds.place(") > import.indexOf("SettingsStore.change("))
    assertTrue("planned again with the settings of that moment", import.substringAfter("SettingsStore.change(").contains("SettingsFile.plan(now, file)"))
  }

  @Test fun turningThePhoneWhileAddSavesKeepsTheScreen() {
    val activity = File("src/main/AndroidManifest.xml").readText().substringAfter("expo.modules.haloengine.android.AddFaceActivity\"").substringBefore(">")
    val kept = activity.substringAfter("android:configChanges=\"", "").substringBefore('"').split('|')
    assertTrue("$kept", kept.containsAll(listOf("orientation", "screenSize", "smallestScreenSize", "screenLayout", "uiMode")))
  }

  @Test fun theBackupIsMeasuredBeforeAPlaceForItIsAsked() {
    val export = File("src/main/java/expo/modules/haloengine/HaloEngineModule.kt").readText().substringAfter("AsyncFunction(\"exportSettings\")").substringBefore("\n    }\n")
    assertTrue(export.indexOf("ThemeFiles.fileBytes(") in 0 until export.indexOf("saveFile.launch("))
  }

  @Test fun aRestoredDesignKeepsItsSharpness() {
    assertTrue(source("ThemeFiles").contains("Backgrounds.prepare(ctx, bytes, designed = id in designs)"))
  }
}
