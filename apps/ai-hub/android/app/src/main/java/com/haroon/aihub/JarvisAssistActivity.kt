package com.haroon.aihub

/** The assist gesture's entry. It is exported, so any app can start it: it never sends by itself, and the owner taps Ask. */
class JarvisAssistActivity : JarvisActivity() {
  override val own: Boolean get() = false
}
