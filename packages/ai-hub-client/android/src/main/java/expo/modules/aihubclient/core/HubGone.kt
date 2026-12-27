package expo.modules.aihubclient.core

// What an app hears when AI hub goes away. With the request handed over, the service may be working on it and billing it, so it is a lost
// connection: calling it a missing hub would send it again with the app's own key, or tell the owner to install an app they have.
object HubGone {
  fun error(handedOver: Boolean): AiHubException =
    if (handedOver) AiHubException(Kinds.DROPPED, "AI hub stopped before the answer came. Try again.")
    else AiHubException(Kinds.HUB_MISSING, "AI hub stopped. Try again, or use this app's own key.")
}
