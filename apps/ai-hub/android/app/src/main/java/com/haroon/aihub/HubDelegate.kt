package com.haroon.aihub

import com.facebook.react.ReactActivity
import com.facebook.react.ReactApplication
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.aihubcore.core.FrontScreen

/** For every React screen of AI hub: FrontScreen decides what their one React host hears. */
open class HubDelegate(activity: ReactActivity, component: String) : DefaultReactActivityDelegate(activity, component, fabricEnabled) {
  override fun onResume() {
    front.resumed(reactActivity)
    // The host knows by now; this hands over a permission answer that waited for the screen.
    super.onResume()
  }

  override fun onPause() = front.paused(reactActivity)

  override fun onDestroy() {
    front.paused(reactActivity)
    // Stops this screen's own view. The host ignores the rest unless this one is still its current screen.
    super.onDestroy()
  }

  companion object {
    val front = FrontScreen<ReactActivity>(
      pause = { host(it)?.onHostPause(it) },
      resume = { host(it)?.onHostResume(it, it) },
    )

    private fun host(screen: ReactActivity) = (screen.application as ReactApplication).reactHost
  }
}
