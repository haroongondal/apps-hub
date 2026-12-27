package expo.modules.haloengine.android

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Android side of coming back, which no JVM test can run: read from the source. */
class StayOnSourceTest {
  private fun source(name: String) = File("src/main/java/expo/modules/haloengine/$name").readText()
  private val service = source("android/HaloService.kt")
  private val onStart = service.substringAfter("override fun onStartCommand(").substringBefore("\n  }\n")

  @Test fun aRunningServiceIsBroughtBackByAndroid() {
    val end = onStart.substringAfter("running = true")
    assertTrue("Android re-creates only a START_STICKY service: $end", end.trimEnd().endsWith("return START_STICKY"))
    assertFalse(end.contains("START_NOT_STICKY"))
    // The last answer counts, so a second start of a running service must say it too; only a refused start says no.
    assertEquals("a declined restart and a failed startForeground", 2, Regex("return START_NOT_STICKY").findAll(onStart).count())
    // Android 15 refuses mediaPlayback for a service whose start came from BOOT_COMPLETED; specialUse is always allowed.
    assertTrue(onStart.contains("intent?.getIntExtra(EXTRA_TYPE, MEDIA_PLAYBACK) ?: SPECIAL_USE"))
  }

  @Test fun aRestartByAndroidAsksFirst() {
    val before = onStart.substringBefore("startForeground(")
    assertTrue(before.contains("if (intent == null && !running && !Comebacks.mayRestart(this))"))
  }

  @Test fun everyStartWithoutThePersonGoesThroughTheLimit() {
    assertTrue(source("android/HaloListener.kt").contains("Comebacks.comeBack(this, \"listener\")"))
    assertFalse(source("android/HaloListener.kt").contains("HaloService.start("))
    assertTrue(source("android/BootReceiver.kt").contains("Comebacks.comeBack(context, "))
    assertFalse(source("android/BootReceiver.kt").contains("HaloService.start("))
    assertTrue(source("HaloEngineModule.kt").contains("!HaloService.running && !Comebacks.stopped(context) && SettingsStore.serviceWanted(context)"))
    assertTrue(source("android/SettingsStore.kt").contains("s.serviceWanted && !HaloService.running && !Comebacks.stopped(ctx)"))
  }

  @Test fun theCheckIsDeclaredForTheSystemOnly() {
    val manifest = File("src/main/AndroidManifest.xml").readText()
    val job = manifest.substringAfter("expo.modules.haloengine.android.ComebackJob\"", "").substringBefore("/>")
    assertTrue(job.contains("android:exported=\"false\""))
    assertTrue(job.contains("android:permission=\"android.permission.BIND_JOB_SERVICE\""))
  }

  @Test fun theNoticeIsQuietAndHasOneButton() {
    val notice = source("android/Comebacks.kt").substringAfter("fun tell(").substringBefore("\n  }\n")
    assertEquals(1, Regex("addAction\\(").findAll(notice).count())
    assertTrue(notice.contains("IMPORTANCE_LOW"))
  }
}
