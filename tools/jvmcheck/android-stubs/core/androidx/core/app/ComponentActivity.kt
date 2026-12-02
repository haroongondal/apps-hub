// Stand-in for androidx.core.app.ComponentActivity (Kotlin source): signatures only, with the overrides that fix
// nullability for subclasses (onCreate, onSaveInstanceState).
package androidx.core.app

import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner

public open class ComponentActivity : Activity(), LifecycleOwner {
  override fun onCreate(savedInstanceState: Bundle?): Unit = TODO("stand-in")
  override fun onSaveInstanceState(outState: Bundle): Unit = TODO("stand-in")
  override val lifecycle: Lifecycle get() = TODO("stand-in")
  override fun dispatchKeyShortcutEvent(event: KeyEvent): Boolean = TODO("stand-in")
  override fun dispatchKeyEvent(event: KeyEvent): Boolean = TODO("stand-in")
}
