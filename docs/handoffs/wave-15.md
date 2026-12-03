# Wave 15: handoff (screen-logic races, second pass off Android)

This continues the owner's standing instruction of 2026-12-02. The branch is `wave-15`, cut from `wave-14` at 3c2619cd. It uses the same method as Waves 7 and 14, with the compile gate run after any Kotlin change.

## Parts (one builder each)
- **screens-a** (Inflow, Deputy, Nexus, Strongroom), and **screens-b** (HomeNet, TunnelWall, Halo, Clipboard, Design Editor, AI hub, Store). Sweep the React Native screens and hooks for:
  - races where an older async result overwrites a newer one;
  - state set after unmount;
  - listeners and timers never removed;
  - native events subscribed twice;
  - optimistic updates not rolled back on failure;
  - stale closures in callbacks;
  - double taps starting two native actions;
  - errors swallowed with no message;
  - refetch on focus missing, so a screen keeps showing stale data after returning from another app or a permission screen.

  Pull any decision that needs a test into a small pure helper (for example TunnelWall's `read-order.ts` `acceptResult`), then test it.
- **web-b:** a second pass on Sieve, the Strongroom extension and Autonomous Browsing. It covers the areas Wave 8 did not:
  - Sieve's element picker UI and its stats counters;
  - the extension's popup and options flows and its sync conflict UI;
  - Browsing's chat routine builder and its run report UI.
- **pdf-b:** a second pass on packages/pdf-editor-engine for editing that is not Black out:
  - text edit;
  - form fill and save;
  - page reorder, rotate and delete;
  - merge and split;
  - annotations and signatures;
  - large files.

## Rulings
- As in Wave 14.

## Current state
- Started 2026-12-03.
- Ledger: `w15-ledger.md` in the scratchpad.

## Done (2026-12-03)

**Wave 15 is DONE.** Merged: screens-a, screens-b, web-b and pdf-b. Docs are in 506ab1bc.

Gates on wave-15:
- `pnpm -r test`: 0 failures.
- Typecheck: 0 errors.
- Release tests: 117/0.
- `gate.sh --all`: 28 projects, 0 errors. The rerun after the container restart passed; the first run was killed for lack of memory.
- Harness: strongroom 707/0, inflow 1036/0.

**Most important fixes:**
- **Overlapping reads:** an older read could overwrite a newer one in Nexus (Minutes flipping back), Deputy (apps), AI hub (toggles), the Store (a row stuck on "Downloading") and Design Editor (trim, songs, queue).
- **TunnelWall:**
  - A double tap on Connect started two tunnels.
  - Public IP answers went into the cache under the wrong route.
- **Inflow:** permission prompts locked the app.
- **Strongroom:** a double tap opened two scanners.
- **HomeNet:** a ping result showed on the wrong device.
- **Strongroom extension:** the code refresh kept the vault unlocked.
- **Autonomous Browsing:** `submit: "false"` pressed Enter.
- **Sieve:** incognito picks were written to disk.
- **PDF engine:** saving lost links, bookmarks and forms. An odd /Rotate broke Save, signatures came out sideways, and pictures were duplicated. Pages are now drawn only as they come near the view.

**Incident:** `git stash` is shared by all worktrees. One builder popped another's stash; nothing was lost. Builders are now told never to use it.

**Next: Wave 16.** Fuzz every parser that reads outside data, with fixed seeds, looking for crashes, hangs and memory blowups.
