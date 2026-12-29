package com.haroon.aihub

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.view.WindowManager

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper
import expo.modules.aihubcore.JarvisCard

/**
 * Jarvis's card, see-through around it. This is the private entry: not exported, so only the tile, the app shortcut and AI hub's own row reach it,
 * and it may send what was heard by itself (src/jarvis/entry.ts). Every other app gets JarvisAssistActivity.
 */
open class JarvisActivity : ReactActivity() {
  /** Fixed by the class. Nothing that came with the start is asked, since another app could have written it. */
  protected open val own: Boolean get() = true

  override fun onCreate(savedInstanceState: Bundle?) {
    // Out of screenshots, recordings and casts; the sheet's own window copies the flag.
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    JarvisCard.show(this)
    intent = Intent(this, javaClass)
    super.onCreate(null)
    cover()
  }

  /**
   * Inflow locks when the card opens over it, but React Native draws nothing while it is behind: what Inflow showed would stay readable round the card.
   * So its own button gets a card with a solid background. The tile and the assist gesture can't tell which app is behind, so those stay see-through.
   */
  private fun cover() {
    window.setBackgroundDrawable(ColorDrawable(if (JarvisCard.turn.from(JarvisCard.turn.number) == "inflow") Color.BLACK else Color.TRANSPARENT))
  }

  // Opened again while it is open: an empty card, never the old words or the old answer.
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(Intent(this, javaClass))
    JarvisCard.show(this)
    cover()
    JarvisCard.onRestart?.invoke(own, JarvisCard.turn.number)
  }

  // Out of sight means done: what was asked and answered goes with the card.
  override fun onStop() {
    super.onStop()
    JarvisCard.left(this)
    if (!JarvisCard.waiting && !isChangingConfigurations) finishAndRemoveTask()
  }

  // Two screens side by side are both resumed: the one the person touches is the one in front.
  override fun onTopResumedActivityChanged(isTop: Boolean) {
    if (isTop) HubDelegate.front.resumed(this)
  }

  override fun getMainComponentName(): String = "jarvis"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    ReactActivityDelegateWrapper(
      this,
      BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
      object : HubDelegate(this@JarvisActivity, mainComponentName) {
        override fun getLaunchOptions() = Bundle().apply {
          putBoolean("own", own)
          putInt("card", JarvisCard.turn.number)
        }
      },
    )
}
