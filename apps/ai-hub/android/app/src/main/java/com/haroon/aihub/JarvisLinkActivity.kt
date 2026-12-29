package com.haroon.aihub

import android.app.Activity
import android.content.Intent
import android.os.Bundle

import expo.modules.aihubcore.JarvisCard
import expo.modules.aihubcore.applink.AppLinkActivityCaller
import expo.modules.aihubcore.core.JarvisLinks

/**
 * com.haroon.aihub.action.OPEN_JARVIS, the Jarvis button in Inflow, Deputy and Nexus. Android lets in only apps that hold the link permission, and the
 * app that asks has to be one of those three and signed like this one. The owner just tapped there, so it opens the private card, which listens and
 * sends by itself. It shows nothing and reads nothing that came with the start.
 */
class JarvisLinkActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (!AppLinkActivityCaller.allowed(this)) return finish()
    val from = JarvisLinks.BUTTONS[callingPackage] ?: return finish()
    JarvisCard.turn.askedBy(from)
    // Its own task: in Deputy's, Deputy's own screens would close the card or be closed with it.
    startActivity(Intent(this, JarvisActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    finish()
  }
}
