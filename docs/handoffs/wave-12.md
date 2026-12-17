# Wave 12: handoff (desktop, iOS parity, AGENTS.md consistency)

This continues the owner's standing instruction of 2026-12-02. The branch is `wave-12`, cut from `wave-11` at 680aa8a9.

## Parts (one builder each: worktree `/home/user/apps-hub-wt/w12-<part>`, branch `w12/<part>`)
- **desktop:** the Electron main processes and preload of `apps/design-editor` (Mac) and `apps/pdf-editor-desktop`. No Electron run: unit-test the pure modules only. Check:
  - contextIsolation, nodeIntegration and sandbox settings;
  - IPC sender and input validation;
  - file dialogs and paths;
  - the Mac Design Editor's own AI key storage (safeStorage, not plain text);
  - shell.openExternal limits;
  - navigation and new windows;
  - CSP;
  - the auto-update or download paths.
- **ios:** a read-only parity review of the Swift sides against the Kotlin sides and the hard rules in AGENTS.md. Cover:
  - HomeNet: RST means alive; only timeout or unreachable means offline; the pool of 64 workers; the /24 clamp; the default ports and 350 ms;
  - TunnelWall iOS: the packet tunnel, keys and backup exclusion;
  - Nexus iOS: which features are Android-only and fail closed.

  Fixes are allowed where they are clear, marked "not compiled". Shared fixtures are run by the TS side where possible.
- **consistency:** a full read of AGENTS.md, CLAUDE.md and docs/handoffs/phone-checks.md against the code. Find contradictions, out-of-date statements and duplication built up over Waves 1-11. Fix the docs, keeping the format of the "Android permissions" section, which a test parses. No code changes.

## Rulings
- The same as Waves 7-11.

## Current state
- Started 2026-12-02.
- Ledger: `w12-ledger.md` in the scratchpad.

## Done (2026-12-02)

**Wave 12 is DONE.** Merged: consistency (14 contradictions fixed; AGENTS.md is present-tense with no wave history), desktop, ios. Docs: 5df3edfe.

**Gates:**
- `pnpm -r test`: 0 failures.
- typecheck: 0.
- release: 117/0.
- Harness: netlens 116, open-tunnel 153, inflow 1016, all with 0 failures.

**Most important fixes:**
- **Design Editor Mac:** media jobs were broken. A half-merged music feature crashed FFmpeg jobs and the media page. The music code is removed and listed in Later ideas.
- **Both Mac apps:** they granted every web permission. Now there is a permission handler, explicit sandbox, and a CSP on the PDF desktop page.
- **Mac AI requests:** the page could pass extra Groq fields on the owner's key.
- **HomeNet iOS:**
  - scanned more than a /24;
  - read an unparsable address as a live host;
  - timeoutMs is now clamped on both platforms.
- **TunnelWall iOS:** left the WireGuard config text on disk after stop.
- **Nexus iOS:** crashed at start on Android-only modules.

**Next: Wave 13.**
- An Android compile gate in the cloud. Use Robolectric's android-all framework jar from Maven Central, with androidx and Expo stand-ins, to compile every Android-only Kotlin file changed in Waves 1-12. Fix the compile errors.
- If Robolectric runs here, also run the dropped tests that need Android.
