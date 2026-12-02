package expo.modules.placereminders.core

/**
 * A place reminder's notification words: the same generic words on and off the lock screen; the item title shows in the app,
 * which the tap opens. Android shows a private notification's full content on a secure lock screen unless the owner turned
 * off "Show sensitive content" (on by default), so the title is never in the notification.
 */
object PlaceNotice {
  const val TITLE = "A place reminder"
  const val TEXT = "Tap to see it."
}
