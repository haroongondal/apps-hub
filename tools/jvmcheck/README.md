# jvmcheck

A JVM-only check for the pure Kotlin in an Expo module, for machines with no Android SDK (the claude.ai cloud container: Google Maven is blocked there). On the Mac, use the real Gradle gates in AGENTS.md instead.

**What it does:**
- Compiles a module's `src/main` and `src/test` Kotlin files that import nothing from Android, androidx, Expo or React Native.
- Drops any file the compiler can't resolve, then runs the JUnit tests that are left.
- Loads the module's `src/main/resources` and `src/test/resources`.
- Passes the module's own `systemProperty 'x', file('…')` test settings, such as fixture folders.

**Needs:**
- Gradle 8.14 at `/opt/gradle-8.14.3`.
- JDK 21.
- Maven Central, for Kotlin 2.1.20, kotlinx-serialization-json 1.8.1, org.json and JUnit 4.13.2.

**Setup:** copy the three files to `/home/user/jvmcheck/`.

**Run:**

```bash
/home/user/jvmcheck/run.sh <module>/android [TestClass]
```

It prints `compiled: N main, M test files` and `RESULT tests= failures= errors=`. Code that uses Android (activities, services, providers, manifests) is never compiled here; it needs the Mac gates.
