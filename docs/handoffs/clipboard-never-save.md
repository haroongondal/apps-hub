# Clipboard: never-save, repeat pictures, app picker

## Resume prompt

Read `docs/handoffs/clipboard-never-save.md` completely first (branch `fix/clipboard-never-save`, worktree
`~/Documents/apps-hub-clipnotes`, PR #167). Trust its verified facts and do not redo that work. Follow the handoff
contract in the owner's CLAUDE.md, then continue from "Current state and exact next step".

## Goal and fixed constraints

- Fix three problems found on the phone on 2026-12-27 in Clipboard 12, release it, and repeat the checks on the phone.
- The owner said "Merge and release" for this on 2026-12-27. Merge only when the PR's checks are green.
- This repository is PUBLIC: no phone serial, home addresses, Wi-Fi names, emails, clip contents or passwords anywhere.
- No Claude attribution in commits or PRs. Commit as Haroon Mukhtar with the noreply address, using `git -c`, not `git config`.
- Phone: real phone only, claim it with coord, install through the Store only, do not change accessibility settings.

## Decisions

- Never save: the read when Clipboard opens cannot know a clip's app, but the clipboard gives the copy's time. The service
  keeps the times a listed app was in front (`ListedSpells`, times only) and a clip copied then is refused. Chosen over
  refusing every unknown copy, which would lose copies the owner wants.
- The security review of the first version found three ways it failed open. All three are fixed: only another app's own
  active window ends a spell (not a keyboard or overlay); the service reads the app in front when it connects; a spell left
  open by a dead process ends at the next process start, not before.
- Pictures: the new image is compared by content with the newest clip only, like text.
- Picker: its own `Sheet`, search at the top.

## Verified facts

- JVM tests (`:clipboard-core:testDebugUnitTest`) pass with the review fixes. 67 app tests, the typecheck and `:app:assembleDebug`
  passed before them; `App.tsx` has not changed since. The debug build was not repeated after the review fixes.
- On Clipboard 12: Android's Copy button in a listed app is respected; Ctrl+C was saved; Chrome's Copy image twice made two
  rows; Undo on an image works.

## File map

- `apps/clipboard/modules/clipboard-core/android/.../core/ListedSpells.kt` and its test: the pure rules.
- `.../android/ClipStore.kt` (`noteWindow`, `endSpell`, `mayCaptureOnOpen`, `isNewestImage`), `.../android/CaptureService.kt`
  (`activeApp`, window events), `.../core/ImageClip.kt` (`sameBytes`), `apps/clipboard/App.tsx` (picker sheet).

## Session log

- 2026-12-27: found, fixed, PR #167 opened; merge stopped before it happened because of the security review; review fixes
  written, tested and pushed.

## Current state and exact next step

1. Wait for PR #167's checks on the newest commit. The `test` job can fail on a slow Autonomous Browsing scheduler test
   (5 s limit); rerun that once, and look into anything else.
2. When green, squash-merge WITHOUT `[skip ci]`: GitHub then releases only the changed app, and the subject becomes the
   Store note. Subject: "Clipboard: never-save catches more copies, repeat pictures are skipped, and app search stays above
   the keyboard (#167)". Main runs go one at a time; only one run may be pending.
3. Confirm Clipboard 13 in the live manifest (`STORE_TOKEN` is in the main checkout's `tools/store-api/.dev.vars`).
4. On the phone (coord queue; the "Android apps hub QA audit" session may hold it): update Clipboard through the Store, put
   Nexus on the never-save list, copy a word in its Library search with Ctrl+C, open Clipboard: it must not be there. Copy a
   word in another app: it must be saved. Copy the same Chrome picture twice: one row. In the picker, search: results show
   above the keyboard. Then undo everything.
5. Record it in `docs/handoffs/phone-checks-run-2026-12-17.md`, then offer to delete the worktree and branch.
