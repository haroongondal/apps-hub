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
