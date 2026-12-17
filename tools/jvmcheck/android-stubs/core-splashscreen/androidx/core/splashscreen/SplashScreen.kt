// Stand-ins for androidx.core.splashscreen (core-splashscreen, Kotlin sources, androidx/androidx main): signatures only.
package androidx.core.splashscreen

import android.app.Activity
import android.view.View
import androidx.annotation.MainThread

public class SplashScreen private constructor(activity: Activity) {
  public companion object {
    @JvmStatic public fun Activity.installSplashScreen(): SplashScreen = TODO("stand-in")
  }
  public fun setKeepOnScreenCondition(condition: KeepOnScreenCondition): Unit = TODO("stand-in")
  public fun setOnExitAnimationListener(listener: OnExitAnimationListener): Unit = TODO("stand-in")
  public fun interface OnExitAnimationListener {
    @MainThread public fun onSplashScreenExit(splashScreenViewProvider: SplashScreenViewProvider)
  }
  public fun interface KeepOnScreenCondition {
    @MainThread public fun shouldKeepOnScreen(): Boolean
  }
}

public class SplashScreenViewProvider internal constructor(ctx: Activity) {
  public val view: View get() = TODO("stand-in")
  public val iconView: View get() = TODO("stand-in")
  public val iconAnimationStartMillis: Long get() = TODO("stand-in")
  public val iconAnimationDurationMillis: Long get() = TODO("stand-in")
  public fun remove(): Unit = TODO("stand-in")
}
