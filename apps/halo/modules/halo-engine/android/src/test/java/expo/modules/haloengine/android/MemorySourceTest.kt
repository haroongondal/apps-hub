package expo.modules.haloengine.android

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What Halo holds while nothing shows; views and the app class cannot run in a JVM test, so the wiring is read from the source. */
class MemorySourceTest {
  private val app = File("../../../android/app/src/main/java/com/haroon/halo")
  private val main = "src/main/java/expo/modules/haloengine/android"

  @Test fun aProcessStartedForTheLightsLoadsNoReactNative() {
    val source = File(app, "MainApplication.kt").readText()
    val onCreate = source.substringAfter("override fun onCreate()", "").substringBefore("\n  }\n")
    assertFalse("boot, a restart and the listener start this process without the app's screen", onCreate.contains("loadReactNative"))
    assertTrue(source.contains("fun startReactNative()"))
    val activity = File(app, "MainActivity.kt").readText().substringAfter("override fun onCreate(").substringBefore("\n  }\n")
    assertTrue("before the activity needs it", activity.indexOf("startReactNative()") in 0 until activity.indexOf("super.onCreate("))
  }

  @Test fun theDelegateDoesNotAskReactNativeBeforeItIsLoaded() {
    // ReactActivity builds its delegate in the constructor, before onCreate loads React Native; its fabricEnabled is still false then.
    val activity = File(app, "MainActivity.kt").readText()
    assertFalse(activity.contains("DefaultNewArchitectureEntryPoint"))
    assertTrue(activity.substringAfter("object : DefaultReactActivityDelegate(").substringBefore("){").contains("BuildConfig.IS_NEW_ARCHITECTURE_ENABLED"))
  }

  @Test fun closingTheScreenFreesReactNative() {
    // In the delegate, not the activity: Expo's wrapper runs the delegate's onDestroy later, after this activity's own.
    val delegate = File(app, "MainActivity.kt").readText().substringAfter("object : DefaultReactActivityDelegate(")
    val onDestroy = delegate.substringAfter("override fun onDestroy() {", "").substringBefore("\n            }\n")
    assertTrue("the surface is unloaded first", onDestroy.trimStart().startsWith("super.onDestroy()"))
    // When it may: ScreenTurnsTest.
    assertTrue(onDestroy.contains("if (screens.mayFree(turn, isFinishing)) reactHost?.destroy("))
  }

  @Test fun theOverlayGivesItsSurfaceBackWhenItStopsMovingOrTheScreenGoesDark() {
    assertTrue(File(main, "EdgeView.kt").readText().substringAfter("looping = false\n        ProbeLog").substringBefore("\n      }").contains("onSettled?.invoke()"))
    assertTrue(File(main, "EdgeOverlay.kt").readText().contains("v.onSettled = p::sync"))
    assertTrue(File(main, "HaloService.kt").readText().substringAfter("private fun syncTap()").substringBefore("\n  }\n").contains("overlay?.setResting(!wanted)"))
  }
}
