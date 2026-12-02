# Wave 13: handoff (an Android compile gate in the cloud)

This wave continues the owner's standing instruction of 2026-12-02. The branch is `wave-13`, cut from `wave-12` at 821636a3.

**Why:** Waves 1-12 changed a lot of Kotlin that uses Android, and none of it has been compiled. The container has no Android SDK, and Google Maven (androidx, AGP) is blocked. Maven Central does serve Robolectric's `android-all-instrumented` jars, which hold the whole Android framework API.

## Parts
1. **gate** (`w13/gate`): add a compile-only mode to `tools/jvmcheck`.
   - Compile ALL of a module's main Kotlin against android-all-instrumented from Maven Central, at the API level the apps target or the nearest available one.
   - Use signature-only stand-ins for the androidx classes the modules use (core, work, annotation, appcompat bits, and so on).
   - Use expo-modules-core and React Native Kotlin and Java from node_modules where it is cheap to compile them; otherwise use stand-ins.
   - Report the compile errors per module, and separate stand-in gaps from real errors.
   - If Robolectric itself resolves from Maven Central, try running the dropped tests that need Android. This is optional.
2. **fix** (one builder per group of apps, after the gate lists the errors): fix every real compile error, each in its own commit, until every module compiles in gate mode.

## Rulings
- The same as Waves 7-12.
- Stand-ins never make a real error go away. If an error comes from a missing API, check the real API before changing either the stand-in or the code.

## Current state
- Started 2026-12-02.
- Ledger: `w13-ledger.md` in the scratchpad.

## Done (2026-12-02)

**Wave 13 is DONE.**
- **Gate:** tools/jvmcheck/gate.sh (commits 9008db2f and 9010e81d) compiles 28 projects against Robolectric's android-all API 36, with real expo-modules-core, react-android and the Maven Central libraries. Only Google Maven androidx is replaced by signature-only stand-ins. Those 28 are all 17 Expo modules and all 11 apps' own android/app code, with no files dropped.
- **Errors found:** across everything Waves 1-12 changed, one real compile error, now fixed: efd7a296, where AiHubService passed the Binder instead of the service as its Context. `gate.sh --all` now reports 0 errors in all 28.
- **Gate checks:** deliberate errors in netlens-core (3) and Inflow MainActivity (1) were each caught, then reverted.
- **Robolectric:** 4.18.1 resolves and its API 36 sandbox starts. Its tests still can't run here: they need androidx.test:monitor, which is only on Google Maven. Building it from source isn't possible either, because github.com answers 403 and raw.githubusercontent serves no tags.
- **AGENTS.md** documents gate.sh in its verification commands.

**What this means for the owner:** the Mac Gradle gates should now compile. They remain the authority for resources, manifests, AAPT and R8, and for the tests that need Android.

**Next:** Wave 14 is a second test-and-fix sweep that targets feature areas Wave 7 did not reach, with the compile gate run after every fix.
