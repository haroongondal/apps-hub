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

## Current state
- 2026-12-03: plan written; usage "allowed" (five_hour, no overage).
- w23-review-fixes merged (87994911), one commit and one failing-first test per finding:
  c28eeade Clipboard sweep keeps pinned and pre-F29 rows (ClipSchema v3 `has_file`; ClipSchemaTest migrates v1/v2 rows
  over JDBC; the nit: the `writing` set is gone, the state-machine test models only reachable states); b20e52b6 PDF
  engine shows no raw alert after a failed open when the app shows its own (`openFailureShown`); 22caf881 the static
  pressed-state check sees multi-line loop toggles; d9dcc302 the Mac cancel suite removes its temp folders
  (temp-cleanup.test.mjs). run.sh clipboard-core 153/0, gate errors 0.
- reel-core merged (a8443da2; 7384d7e3): media-core reel-score, reel-moments, reel-pick, reel-prefs, reel-plan with 21
  new tests (media-core 260/0), tools/reel-frames.ts (PNG contact sheets) and fixtures/reel-golden.json for Kotlin.

