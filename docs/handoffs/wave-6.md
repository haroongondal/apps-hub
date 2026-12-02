# Wave 6: handoff

Wave 6 builds the ideas that waited on owner decisions. On 2026-12-02 the owner said "go with the recommended decision" on every open question. The branch is `wave-6`, cut from `wave-5` at a27048ce.

## Owner decisions (2026-12-02, the recommended answers)

1. **F12, a 2FA QR read from a picture: yes.** A picture the owner picks counts as a scan, not as typing or pasting, so DESIGN §15.4 still holds.
   - The picture comes through the system photo picker (no permission).
   - It is decoded in memory with the zxing already shipped, shows the same parsed preview as the camera scan, and is never stored or logged.
   - After a save, a plain notice says: "Delete the screenshot from your gallery; it holds the code's secret."
2. **The Autonomous Browsing AI provider: no change.** AI hub is Android-only and cannot serve the Mac app. The key is already sealed with safeStorage and navigation is default-deny (Wave 3).
3. **Tiles and launcher shortcuts: build them** on standard Android APIs: TileService, static shortcuts and pinned shortcuts through ShortcutManager.
   - Nothing starts without the owner's tap on a screen, except a tile that only flips the app's own switch.
   - If HyperOS does not show them, nothing breaks; the phone checks say whether they appear.
4. **HomeNet's export network ID: keep it as is** (salted per file). The router address it could reveal is low-risk.

## Scope

| Area | Items |
|---|---|
| Strongroom | F12: "Scan from a picture" next to Scan a QR on Add and Edit, and in the Authenticator import flow if cheap. The screen stays FLAG_SECURE. |
| Halo | F9: two Quick Settings tiles (edge lights, always-on screen) calling the same settings write as the app. A tile's state follows the stored switch. |
| TunnelWall | F15: "Stop blocking" and "Disconnect" actions on the VPN notification, plus a tile that opens the app or disconnects. No Connect action (relay ranking lives in TS). |
| Deputy | F16: a mic language chip (English, Urdu, Arabic) through EXTRA_LANGUAGE, if not already built; a tile that opens a new empty draft; pinned shortcuts for saved tasks that open the draft. Nothing starts without Start, and the gate is unchanged. |
| Nexus | F4: static shortcuts (Voice note, Meeting, New note) to existing deep links, and Stop on the meeting notification, leading to the existing "Save the meeting?" offer. |

## Rulings
- Same limits as Waves 1-5:
  - no Android SDK here;
  - pure Kotlin goes through the JVM harness;
  - TS tests run normally;
  - gates run in the worktree;
  - commits are authored by the owner with no Claude lines;
  - no push, release or phone.
- Exported components:
  - A TileService is exported only with `android.permission.BIND_QUICK_SETTINGS_TILE`.
  - Shortcut and notification intents are explicit and point at the app's own components.
  - A notification action uses an immutable PendingIntent to a not-exported receiver or service.
  - Nothing new is exported to other apps.
- Lock screen:
  - Tiles that change state ask for unlock first (`unlockAndRun`), where the action matters: Disconnect and Stop blocking.
  - Notification actions follow the existing notification's visibility.

## Plan
1. Five builders, one per app folder, in worktrees `/home/user/apps-hub-wt/w6-<area>` on branches `w6/<area>`, merged `--no-ff` into `wave-6`.
2. A security review (opus) of each risky area: Strongroom, TunnelWall, Deputy.
3. Fix what the reviews find.
4. JVM harness on each changed module.
5. Full gates.
6. Docs pass: AGENTS.md, a phone-checks "Wave 6 (NOT RUN)" section, the app handoffs, and recording the decisions in `docs/ideas/round-3.md` section 8 if that file is on this branch.
7. Bundle.

## Current state
- Builders started 2026-12-02.
- If a `w6/<area>` branch has no commit after a27048ce, rebuild that item from the Scope and Rulings above.
- Ledger: `w6-ledger.md` in the session scratchpad.

## Owner request (2026-12-02): every app at 2.0.0 after Wave 6

This is the last step, after all Wave 6 merges and before the docs pass. Set version 2.0.0 everywhere an app states one:
- `app.json` `expo.version`: the release tool takes `versionName` from it. `versionCode` stays automatic (published + 1).
- Each app's `package.json` `version`.
- The Gradle default `versionName` (the fallback for plain builds).
- The iOS marketing version where an app has `ios/`.
- The extensions' `manifest.json` (Sieve, Strongroom extension).
- The Electron apps' `package.json`.

Then run the full gates, because some tests may pin versions. This changes no release: the owner still releases each app.

## Done (2026-12-02)

**Wave 6 is DONE.** These are merged into `wave-6`:
- Halo 3c39fe85;
- TunnelWall 96fa16b8 and e7dd4f97 (the notification actions already existed);
- Strongroom 2e699501, with fix 0af213d4;
- Deputy 662982db and f5ac76aa (the mic chip already existed);
- Nexus 85e3c0f4, with trampoline 9ac710a9 (the notification Stop already existed);
- version 2.0.0, 624710f9;
- docs 65452220.

**Reviews:**
- Strongroom: 3 minors, fixed.
- Deputy, TunnelWall and Halo: 0 findings.

**Gates:**
- `pnpm -r test`: exit 0.
- typecheck: exit 0.
- release: 74/0.

**Harness:**

| Module | Result |
|---|---|
| strongroom-vault | 295 tests; 53 failed while the harness ignored test resources, 295/0 once it loads them |
| halo-engine | 230/0 |
| open-tunnel-native | 81/0 |
| deputy-agent | 156/0 |
| audio-chunks | 32/0 |

**Not compiled here:**
- the tile services;
- QuickDraftActivity and TaskShortcuts;
- ShortcutActivity;
- ScanActivity and PictureQr;
- all manifests.

**Phone risks:**
- HyperOS may hide the tiles and shortcuts.
- The launcher must be able to start Deputy's and Nexus's non-exported shortcut targets.
- A Halo tile may not be allowed to start the service in the background.

**Owner to-dos:**
- Run the Gradle gates on the Mac.
- Run the Wave 4, 5 and 6 phone checks.
- Release. Every app is now versionName 2.0.0.
