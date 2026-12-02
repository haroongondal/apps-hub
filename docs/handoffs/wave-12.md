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
