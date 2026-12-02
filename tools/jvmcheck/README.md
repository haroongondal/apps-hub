# jvmcheck

A JVM-only check for the pure Kotlin in an Expo module, for machines with no Android SDK (the claude.ai cloud container: Google Maven is blocked there). On the Mac, use the real Gradle gates in AGENTS.md instead.

**What it does:**
- Compiles a module's `src/main` and `src/test` Kotlin files that import nothing from Expo or React Native, and from Android or androidx only classes that have a stand-in in `stubs/`.
- Drops any file the compiler can't resolve, and the files listed in `exclude.txt`, then runs the JUnit tests that are left.
- Loads the module's `src/main/resources` and `src/test/resources`.
- Passes the module's own `systemProperty 'x', file('…')` test settings, such as fixture folders.
- Keeps the compile errors of dropped files in the project's `l.errors` (the run prints its path).

**Stand-ins (`stubs/`):**
- Java copies of the few Android and androidx classes that pure code uses only as types, for constants or for exceptions: `Context`, `Intent`, `ComponentName`, `ActivityNotFoundException`, `Uri`, `Bundle`, `ContentResolver`, `Settings`, `NsdManager`, `Build`, `SystemClock`, `Log`, `Base64`, `TextUtils`, `Cursor`, `MatrixCursor`, `ContentValues`, `SharedPreferences`, `PackageManager` and its info classes, `Binder`, `Process`, a bare `Activity`, `@RequiresApi` and `@SuppressLint`.
- Signatures only. Every method and constructor throws `UnsupportedOperationException`, like Android's own unit-test jar ("Method … not mocked"). `Build`'s device fields are not constants and throw when read. Constants carry Android's real values.
- Each call is also noted, with the test that made it, and the run prints `stand-in called: …` lines and `stubcalls=N` on the `RESULT` line. A test that reached a stand-in needs real Android even if it caught the exception: put the file in `exclude.txt`. Kotlin's stdlib probes `Build.VERSION` by reflection; that probe fails as on a plain JVM and is not counted.
- They are written in Java so Kotlin sees them as it sees `android.jar` (platform types, getters as properties, public fields).
- They are their own Gradle source set, on the classpath of the module's code and tests. They are never counted as module files.
- Add a member only when a file whose tests need no Android behaviour fails on it. Never give a stand-in behaviour so that a test passes.

**`exclude.txt`:** one `<module>/android/<file>  # reason` per line, for a file that compiles against the stand-ins but whose test reaches one of them at run time (so it needs real Android). The harness drops it before compiling.

**Needs:**
- Gradle 8.14 at `/opt/gradle-8.14.3`.
- JDK 21.
- Maven Central, for Kotlin 2.1.20, kotlinx-serialization-json 1.8.1, org.json, JUnit 4.13.2 and the libraries in `build.gradle.kts` (OkHttp 4.9.2 among them, the version AI hub and Deputy ship).

**Setup:** copy `run.sh`, `build.gradle.kts`, `settings.gradle.kts`, `exclude.txt` and `stubs/` to `/home/user/jvmcheck/` (or set `JVMCHECK_HOME` to another folder that holds them).

**Run:**

```bash
/home/user/jvmcheck/run.sh <module>/android [TestClass]
```

It prints `compiled: N main, M test files` and `RESULT tests= failures= errors= stubcalls=`. Code that needs Android behaviour (activities, services, providers, manifests) is never run here; it needs the Mac gates.
