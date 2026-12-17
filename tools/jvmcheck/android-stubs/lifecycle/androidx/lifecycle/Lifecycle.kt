// Stand-ins for androidx.lifecycle (lifecycle-common/-runtime 2.6+, Kotlin sources): signatures only.
package androidx.lifecycle

import androidx.annotation.MainThread

public abstract class Lifecycle {
  @MainThread public abstract fun addObserver(observer: LifecycleObserver)
  @MainThread public abstract fun removeObserver(observer: LifecycleObserver)
  @get:MainThread public abstract val currentState: State

  public enum class Event {
    ON_CREATE, ON_START, ON_RESUME, ON_PAUSE, ON_STOP, ON_DESTROY, ON_ANY;
    public val targetState: State get() = TODO("stand-in")
    public companion object {
      @JvmStatic public fun downFrom(state: State): Event? = TODO("stand-in")
      @JvmStatic public fun downTo(state: State): Event? = TODO("stand-in")
      @JvmStatic public fun upFrom(state: State): Event? = TODO("stand-in")
      @JvmStatic public fun upTo(state: State): Event? = TODO("stand-in")
    }
  }

  public enum class State {
    DESTROYED, INITIALIZED, CREATED, STARTED, RESUMED;
    public fun isAtLeast(state: State): Boolean = TODO("stand-in")
  }
}

public interface LifecycleObserver

public fun interface LifecycleEventObserver : LifecycleObserver {
  public fun onStateChanged(source: LifecycleOwner, event: Lifecycle.Event)
}

public interface DefaultLifecycleObserver : LifecycleObserver {
  public fun onCreate(owner: LifecycleOwner) {}
  public fun onStart(owner: LifecycleOwner) {}
  public fun onResume(owner: LifecycleOwner) {}
  public fun onPause(owner: LifecycleOwner) {}
  public fun onStop(owner: LifecycleOwner) {}
  public fun onDestroy(owner: LifecycleOwner) {}
}

public interface LifecycleOwner {
  public val lifecycle: Lifecycle
}

// lifecycle-livedata-core
public fun interface Observer<T> {
  public fun onChanged(value: T)
}

// lifecycle-runtime(-ktx): coroutine scopes
public abstract class LifecycleCoroutineScope internal constructor() : kotlinx.coroutines.CoroutineScope
public val Lifecycle.coroutineScope: LifecycleCoroutineScope get() = TODO("stand-in")
public val LifecycleOwner.lifecycleScope: LifecycleCoroutineScope get() = TODO("stand-in")
