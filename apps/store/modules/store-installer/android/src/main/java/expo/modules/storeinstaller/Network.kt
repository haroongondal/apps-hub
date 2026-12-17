package expo.modules.storeinstaller

import android.content.Context
import android.net.ConnectivityManager

object Network {
  /** Unknown counts as not metered: the question only appears when Android says the network is metered. */
  fun isMetered(context: Context): Boolean = try {
    (context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered
  } catch (e: RuntimeException) {
    false
  }
}
