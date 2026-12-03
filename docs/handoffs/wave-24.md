# Wave 24: handoff (UI/UX series, part 1: the reel redesign and Design Editor fixes)

The owner restarted the waves with a new series on 2026-12-03: "Now improve UI/UX of existing apps, improve what exists
today and make current functionality meaningful. Like reel making feature is not useful at all as it does not have any
fancy animations, selects wrong images like receipts for video."

Branch `wave-24` was cut from `wave-23` at e37ec492. Design: `docs/design-editor/reel-redesign.md` (the reel spec);
audit of every app: `docs/handoffs/ux-audit.md` (its section 4 lists Waves 24 to 27).

## Start here (a fresh session)
Same as Wave 23 (`docs/handoffs/wave-23.md`, "Start here"): fetch the bundle, `pnpm install --frozen-lockfile
--ignore-scripts`, set up `/home/user/jvmcheck` from `tools/jvmcheck`. A TS test in a new worktree that imports
`@apps-hub/*` from the root needs `node_modules/@apps-hub/*` links.

## Usage-limit rule (owner, 2026-12-03; mandatory)
Unchanged from Wave 23: `get_session` before every phase, merge batch and agent launch; continue only while
`rate_limit_info.status` is "allowed" (or absent) and `isUsingOverage` is false; otherwise launch nothing, record the
state here, and `send_later` at `resetsAt` + 5 minutes with "Usage limit reset: continue the current wave from its handoff".

## Rules (same as Waves 7 to 23)
- Each part in `/home/user/apps-hub-wt/w24-<part>` on `w24/<part>`, merged `--no-ff` into `wave-24`.
- Commits by Haroon Mukhtar only, no Co-Authored-By or "Generated with" lines. No push, PR, release, deploy, phone,
  adb, Electron run or real Chrome e2e. Never `git stash`.
- No new dependency (pnpm-lock.yaml unchanged); only `@apps-hub/ui` components and tokens; AGENTS.md copy and privacy
  rules (nothing leaves the phone). Kotlin changes pass `gate.sh` (errors=0) and `run.sh`.

## Parts
1. **w23-review-fixes**: the independent review of Wave 23 (four findings and a nit), each fix with a test that fails
   without it.
2. **reel-core** (pure TS, `packages/media-core`): photo scoring and hard excludes, moments, busy days and trips,
   suggested chips, coverage and MMR picking, swap candidates, the owner's "never pick" rules; presets, timeline, face-
   aware pan and zoom, transitions, title and outro, music start and fades, and the beat grid planner; a frame renderer
   that dumps preview frames as PNGs in the container.
3. **reel-native** (Kotlin, `design-media`): pixel signals, CLIP prompt kinds, the signal cache, faces, beat detection
   (pure core with JVM tests), the reel block of the compose plan (decode and per-frame motion maths), and the Media3
   build of it (pan and zoom, transitions, title, outro, look, music fades), used by both preview and export.
4. **reel-screen** (`app/reel.tsx`): three steps (What, Photos, Style), picks with Swap, Remove, Move, Never pick and
   Use it anyway, preview before render, presets, progress and Stop on the same screen.
5. **design-fixes**: the audit's Design Editor items for Wave 24: D2 (listen before Add), D3 (Freesound key page and
   Paste), D5 (reel row on every Photos view), D6 (left-out photos lead to Clean up), D7 (Last made row on Media).

Phase 4 of the spec (beat sync) is in scope if time allows; otherwise it moves to Wave 25.

## Works with the other apps
See the reel spec, section 8. In short:
- **Gives:** the finished reel (Send it with Deputy, a PROPOSE_TASK draft, unchanged) and the chosen photos (Send to
  Nexus, unchanged). No new signal or share; the `health` row is unchanged.
- **Could use:** Inflow's "Coming up" event names to suggest a reel; Deputy's `make_video` could use this engine. Both
  need another app's switch and the owner's say, so neither is built; both go to "Later ideas" in the Autopilot design.
- **Channel:** no change. Design Editor keeps serving only `health` behind `com.haroon.permission.AUTOPILOT`.
- **Privacy:** photos, scores, faces and preferences stay in Design Editor's private folder; no AI service is called
  (CLIP runs on the phone); the queue notification shows only "Making your reel" and a percentage; nothing starts
  without the owner's tap; nothing involves OTPs, Strongroom or Inflow items.

## Decisions taken (for the owner, who is offline)
1. FFmpeg stays out of reels: Media3 only (spec 10a).
2. No photo location for now (spec 10b): trips come from busy days only.
3. The slot for bundled songs is built, but no song files ship until the owner picks CC0 tracks (owner to-do). Reels
   use the owner's own Freesound songs, a song from the phone, or none.
4. Upbeat defaults to 60 fps (spec 10d).
5. The reel travels as an optional `reel` block on the existing compose plan (tool stays `compose`), so the queue, the
   preview, retry and storage are reused and older plans read as before.
6. A fixed length never runs over: extra photos are left off the end (at least half the preset's shot each). With too
   few photos on the beat, each shot holds more beats (an even number, up to 4 times), so the reel still fills most of
   its length; with no beat it stays evenly timed.
7. On the beat, an overlay transition is centred on the beat; its length is at most 0.3 of either shot (0.4 off the
   beat) so it stays under half a shot after the cut moves; shots are at least 0.6 s.
8. The title card holds the hero photo nearly still, cropped around its faces (it had been centred, cutting faces).
9. The Wave 23 Clipboard sweep (review finding 1): never delete pinned rows or rows saved without a file (pre-F29);
   only rows saved with a file whose file is missing (schema v3 `has_file`).
10. Beat detection moves to Wave 25, as the spec's Phase 3 already planned: `reelSong` has no beat grid yet, so every
    reel is evenly timed. The planner's beat path (`beatTiming`, on-beat transitions, stretch) is built and tested
    with synthetic grids, so Wave 25 adds only `Fft.kt`, `Beats.kt`, the beat cache and the screen's "On the beat" line.
11. The title card is darkened under the text, not blurred (a blur needs a second GL pass per frame; Wave 25 or later).
12. Cinematic's title uses the phone's own serif; Playfair is not bundled (no new font file beyond Atkinson Hyperlegible
    Next 600 and 800, OFL, recorded in `core/THIRD_PARTY_NOTICES.txt`).
13. A words-only reel uses the photo search's matches, then scores them; without the search tool it says so plainly
    (`REEL_NEEDS_TOOL`) instead of the search's error. Words with dates work without the tool (relevance is skipped).
14. Free songs' Play streams with Android's own `MediaPlayer` (no new dependency); the host is checked in TS
    (`isFreesoundUrl`) and again in Kotlin (`SongHost.allowed`) before the player sees the address. Paste reads the
    clipboard only on the tap, returns at most 200 characters, and the app keeps it only when it looks like a key
    (`songKeyFrom`); the key is saved at once, as the old Save key did.
15. The left-out photos link to Clean up's own groups (screenshots, blurry, dark, look-alikes); the count shown is what
    the reel met, and Clean up finds its own set and deletes nothing without the owner's ticks.

## Current state
Wave 24 is complete on `wave-24`; usage stayed "allowed" (five_hour, no overage) at every check, so no pause.
- 2026-12-03: plan written; usage "allowed" (five_hour, no overage).
- w23-review-fixes merged (87994911), one commit and one failing-first test per finding:
  c28eeade Clipboard sweep keeps pinned and pre-F29 rows (ClipSchema v3 `has_file`; ClipSchemaTest migrates v1/v2 rows
  over JDBC; the nit: the `writing` set is gone, the state-machine test models only reachable states); b20e52b6 PDF
  engine shows no raw alert after a failed open when the app shows its own (`openFailureShown`); 22caf881 the static
  pressed-state check sees multi-line loop toggles; d9dcc302 the Mac cancel suite removes its temp folders
  (temp-cleanup.test.mjs). run.sh clipboard-core 153/0, gate errors 0.
- reel-core merged (a8443da2; 7384d7e3): media-core reel-score, reel-moments, reel-pick, reel-prefs, reel-plan with 21
  new tests (media-core 260/0), tools/reel-frames.ts (PNG contact sheets) and fixtures/reel-golden.json for Kotlin.
- reel-native merged (82ceb944; 146aa610, e329a012, 2a6cac49): `core/Reel.kt` (the plan's maths, checked against
  `reel-golden.json`), `ReelSignals`, `ReelPrompts`, `ReelCache`; `ReelEffects` (crop matrix, look, title and next-photo
  overlays, `ReelFade`), `ComposeBuilder` and `TransformerRunner` (safe retry with dips), `ReelCandidates`
  (`reelCandidates`, `reelFaces`); the Atkinson title fonts; jvmcheck stand-ins for Media3 overlays.
- reel-screen merged (622e68cd; 31edeacc): `app/reel.tsx` rewritten (suggestion chips, picks grid with Swap, Earlier,
  Later, Remove, Never pick, Show left out and Use it anyway; Style with preset, length, shape, fps, title and music;
  live preview; Make, progress and Stop; done actions), `src/reel/prefs-file.ts`, media-core `reel-flow.ts`.
- design-fixes merged (d11e7af7; 6b4423e7): D2 Play per song, D3 key page and Paste, D5 reel row on the get-tool,
  getting-tool and preparing views, D6 Clean up links under Show left out, D7 "Last made" on the Media tab.
- clip-schema-checks merged (d5e21d21; f5450187): see Results.
- Docs (b3888481): `phone-checks.md` "Wave 24 (NOT RUN)" (14 checks), AGENTS.md Design Editor reel text, the 2.0.0
  Design Editor note, and two reel ideas in the Autopilot design's "Later ideas".

## Verified here, and how
- Reel maths in TS (media-core tests) and the same maths in Kotlin (`ReelTest` against `fixtures/reel-golden.json`:
  plan, starts, crop rectangles, frames and music gains for Calm, Upbeat and Cinematic, with and without the safe
  path).
- Preview frames rendered in the container by `packages/media-core/tools/reel-frames.ts` (pure TS PNG writer) and
  looked at: `<scratchpad>/reel-frames/{calm,upbeat,cinematic}-{motion,transitions}.png`. Faces stay in frame, the
  title is readable and keeps faces, zoom, slide, cross fade, dip and outro look right.
- Not verified here (phone checks 1 to 14): Media3 effect timestamps in preview against export, RgbMatrix colour
  space, overlay sizing, FaceDetector quality, render time, the preview's fade after a seek, MediaPlayer streaming,
  the clipboard read.

## Results (end gates)
Run on `wave-24` on 2026-12-03 (scratchpad `w24-allgates.sh` and `w24-endgates.sh`):
- `pnpm install --frozen-lockfile --ignore-scripts --offline` rc 0; `pnpm-lock.yaml` unchanged since `wave-23`.
- `pnpm -r test`: the first run failed in two places, both left by the Wave 23 review fix that moved clips.db to
  `ClipSchema` (version 3): `apps/clipboard` `store-upgrade.test.ts` (4) and `tools/release` `schemas.test.ts` (2) still
  read version 2 from `ClipStore.kt`. Fixed on `w24/clip-schema-checks` (f5450187, merged d5e21d21): the registry reads
  `ClipSchema.VERSION` 3, names `ClipStore.kt` in `formerly` (older builds) and in a new `openedIn` field (the file that
  opens the database), and the upgrade test runs ClipSchema's v2 and v3 statements plus the `has_file` mark. After the
  fix: 35 packages, 4,697 tests, 0 failing (clipboard 65/0, release 129/0 rerun; the other 33 packages 4,503/0).
- `pnpm typecheck` rc 0 (clipboard rerun after the fix: rc 0).
- `node --test tools/release/src/__tests__/*.test.ts`: 129/0 after the fix.
- `gate.sh --all`: 28 modules, errors 0.
- `run.sh` per module, 4,217 JVM tests, 0 failures, 0 stub calls: inflow-core 1127, strongroom-vault 761, deputy-agent
  561, design-media 372 (345 at Wave 23), halo-engine 301, ai-hub-core 217, open-tunnel-native 180, notch-island 144,
  clipboard-core 153, netlens-core 128, nexus-links 85, pdf-scan 61, store-installer 61, audio-chunks 44, ai-hub-client
  16, place-reminders 6, text-ocr 0.
- Not run (rules): phone checks, Electron e2e, real Chrome e2e, Gradle on a real Android SDK.

## Next (Wave 25)
- Beat detection (spec Phase 3): `Fft.kt`, `Beats.kt`, the beat cache, the beat grid into `planReel`, "no steady beat"
  fallback, whip pan; P3-1 to P3-3 in the cloud, P3-4 on the phone.
- Title blur; Playfair (or another OFL serif) bundled for Cinematic if the owner wants it.
- Bundled CC0 songs once the owner picks them (the slot is built).
- Run the Wave 24 phone checks; tune `reel-score` thresholds on the owner's gallery (tools/reel-bench on the Mac).
- The rest of Wave 25 per `ux-audit.md` section 4: 25b Inflow I1, I2, I3, I4, I6; 25c HomeNet H1, H2, H3 and Clipboard
  C1, C2.

