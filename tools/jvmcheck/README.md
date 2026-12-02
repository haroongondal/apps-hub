# jvmcheck

A JVM-only check for the pure Kotlin in an Expo module, for machines with no Android SDK (the claude.ai cloud container: Google Maven is blocked there). On the Mac, use the real Gradle gates in AGENTS.md instead.

Two tools share this folder: `run.sh` runs the pure Kotlin's JUnit tests (below), and `gate.sh` compiles every module's whole `src/main` (see "Compile gate").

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

## Compile gate (`gate.sh`)

A compile-only Android check for this container: it compiles **all** of a module's `src/main` Kotlin and Java, with nothing dropped, so an Android, androidx or Expo API misuse is a compile error here instead of on the Mac.

```bash
/home/user/jvmcheck/gate.sh <module>/android            # one or more modules
/home/user/jvmcheck/gate.sh apps/<app>/android/app       # an app's own code (MainActivity, MainApplication, …)
/home/user/jvmcheck/gate.sh --all <repo root>            # every module and every app's own code
```

An app's own `android/app/src/main` is compiled as the project `app-<app folder>`. It sees:
- react-android, expo-modules-core, and node_modules' `expo` package;
- `expo-splash-screen`, when the app's `package.json` lists it;
- every repo module its `package.json` lists, which is what autolinking gives it;
- what its `build.gradle` declares, including `files("libs/x.aar")` (the aar's classes, plus its R from the aar's `R.txt`).

The gate also generates what the Android and React Native Gradle plugins would:
- the app's `R`;
- its `BuildConfig`, with the plugin's `IS_NEW_ARCHITECTURE_ENABLED`, `IS_HERMES_ENABLED` and `IS_EDGE_TO_EDGE_ENABLED`;
- `PackageList` and `ReactNativeApplicationEntryPoint` (`gate/packagelist.py`), as signatures only.

**Output:**
- One line per compile error, as `<kind> <file>:<line>:<col> <message>`.
  - `module`: the module's own code. Check it against the real API before calling it a bug.
  - `stand-in`: a file in `android-stubs/`.
  - `expo`: expo-modules-core.
  - `generated`: R, BuildConfig or AIDL.
- One `GATE <module> errors=N ok|failed|not compiled` line per module. `not compiled` means something the module needs (a stand-in set, expo-modules-core or a sibling module) failed first.
- The exit code is 0 only when every module asked for compiled.
- The full Gradle log is printed as a path.

**What a module compiles against:**
- **Android:** `org.robolectric:android-all:16-robolectric-13921718-2`, the framework jar at API 36 (Android 16), the level Expo SDK 54 compiles and targets. It is not the `-instrumented` build: Robolectric's instrumentation makes every class non-final and adds its own interfaces as supertypes.
- **Expo:** expo-modules-core from `node_modules` (3.0.30, Compose off), compiled from its own sources. The Module DSL, `Promise`, `AppContext`, records, views and activity-result types are the real ones. It gets a generated `expo.modules.BuildConfig`.
- **React Native:** `com.facebook.react:react-android:0.81.5` (the aar's classes), plus fbjni, SoLoader and the annotation jars it exposes. A module sees React Native only when its `build.gradle` declares it, as with the real `compileOnly(project(':expo-modules-core'))` the Expo plugin adds.
- **Libraries the module declares in `build.gradle`:** these are mapped by `gate/deps-map.txt`. A dependency with no line there stops the gate.
  - Maven Central ones are the real jars, at the declared version: OkHttp, kotlinx, Bouncy Castle, ZXing, Angus Mail, SQLCipher, ONNX Runtime, FFmpegKit, zxing-android-embedded.
  - Google Maven ones (androidx, Media3, CameraX, Health Connect) and Tesseract4Android (JitPack) use the stand-ins in `android-stubs/`.
- **Sibling modules:** `project(':x')` in a module's `build.gradle` (ai-hub-client, notch-island) is compiled as its own Gradle project. `internal` declarations stay private to it, as in the real build.
- **Generated sources,** as AGP would make them:
  - `R` from the module's own `res/` (non-transitive, non-final fields, so `when` on an id fails as it does in a library), by `gate/rgen.py`.
  - `BuildConfig` when `buildConfig true`, by `gate/bcgen.py`.
  - The AIDL interfaces in `src/main/aidl`, by `gate/aidl.py`.

**Jars:** `gate/fetch.sh` downloads `gate/deps.txt` into `/home/user/jvmcheck/cache/gate/lib` and checks each against Central's `.sha1`. It asks Google's mirror of Maven Central (`maven-central.storage-download.googleapis.com`) first: that mirror serves react-android's aar, which `repo.maven.apache.org` only redirects to the blocked `repo.reactnative.dev`, and it does not rate-limit. Gradle resolves the rest from the same mirror, then Central.

**Stand-ins (`android-stubs/<set>/`):** each set is one Gradle project, named for the library it stands in for. Its `api.txt` lists the sets and Maven jars the real library exposes, so a module sees what the real dependency would give it.
- Signatures only. Every body throws, as in android.jar. The gate never runs them.
- **Java classes are generated** by `stubify.py` from the library's own source on GitHub. `android-stubs/generate.sh` lists every file and regenerates them all.
  - Media3 follows `androidx/media` at tag 1.11.1, the pinned version.
  - Tesseract4Android follows its 4.9.0 tag.
  - The androidx libraries follow `androidx/androidx` main, which has no per-release tags.
  - stubify keeps the public and protected API with its nullability annotations; Kotlin reads JSpecify as androidx NonNull/Nullable, which is strict.
  - It leaves out, and lists, members that name a type with no stand-in. Calling one of them is a `stand-in` error, never a silent pass.
  - Regenerate these files; do not edit them by hand.
- **Kotlin APIs are written by hand** from the same sources:
  - lifecycle, activity and activity-result, core's `ComponentActivity` and ktx helpers, work, Health Connect, `ProcessCameraProvider`, the camera2 interop and tracing;
  - sqlite's interfaces, copied with default bodies replaced;
  - annotation, the collection classes, `FragmentActivity` and `AppCompatActivity`.
  
  They declare the members our code and expo-modules-core use, plus the overrides that set nullability for subclasses (`onNewIntent(intent: Intent)`, `onSaveInstanceState(outState: Bundle)`, …).
- `androidx.appcompat.R` is generated from appcompat's `res/values/attrs.xml` (attributes and styleables only).
- When a module error comes from a stand-in, check the real API (source or docs) first:
  - If the member exists, add it to the stand-in (regenerate, or add it by hand for a Kotlin file).
  - If it does not, the error is real. Never add a member, a default value or an overload that the real library lacks.

**Limits:**
- android-all also holds `@hide` framework API, so a hidden-API call compiles here.
- An androidx stand-in that follows main may carry API newer than the pinned version.
- Lint and `@RequiresApi` are not checked: stubify drops `@RequiresApi`, which Kotlin does not enforce either.
- Warnings are not errors.
- Resources from libraries other than appcompat's attributes are not generated.

**Needs:** Gradle 8.14 at `/opt/gradle-8.14.3`, JDK 21, Python 3, and Maven Central or its mirror. The first run downloads about 210 MB, most of it android-all. The gate's Gradle runs with 6 GB of heap and in-process Kotlin (`gate/gradle.properties`): a shared Kotlin daemon ran out of memory on android-all.

**Setup:** copy `gate.sh`, `gate/`, `android-stubs/` and `stubify.py` next to `run.sh` in `/home/user/jvmcheck/`.

**Robolectric:** github.com and codeload.github.com answer 403 here, so androidx.test:monitor cannot be built from a fixed tag. raw.githubusercontent.com serves branches but cannot list tags.
- `org.robolectric:robolectric:4.18.1` resolves from Maven Central, and its SDK 36 sandbox starts.
- Every test then fails with `NoClassDefFoundError: androidx/test/platform/app/InstrumentationRegistry`: Robolectric needs `androidx.test:monitor` at run time, and that comes only from Google Maven.
- So tests that need Android behaviour still need the Mac gates.
