# Clipboard: never-save, repeat pictures, app picker

## Resume prompt

(2026-12-27) This work is finished; there is nothing to resume. To fix the returning clips later, start from "Current state" below
on a new branch from main.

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

- Clipboard 13 is live (commit 7f9b21a5d) and on the phone through the Store. All planned phone checks passed there; the list is
  in `docs/handoffs/phone-checks-run-2026-12-17.md`.
- A deleted clip can come back on the next open, in two ways, both seen on Clipboard 13: (1) the same Chrome picture copied
  twice, then its row deleted; (2) the two newest clips deleted one after the other. `ClipStore.remove` and `clearAll` call
  `forget`, which stores one address (`DISMISSED`), and `isNewestImage` skips the second copy without moving the row to its address.

## File map

- `apps/clipboard/modules/clipboard-core/android/.../core/ListedSpells.kt` and its test: the pure rules.
- `.../android/ClipStore.kt` (`noteWindow`, `endSpell`, `mayCaptureOnOpen`, `isNewestImage`), `.../android/CaptureService.kt`
  (`activeApp`, window events), `.../core/ImageClip.kt` (`sameBytes`), `apps/clipboard/App.tsx` (picker sheet).

## Session log

- 2026-12-27: found, fixed, PR #167 opened; merge stopped before it happened because of the security review; review fixes
  written, tested and pushed.
- 2026-12-27, second session: checks green on e75a27bc2, merged as 7f9b21a5d, GitHub released only Clipboard (13). Phone
  updated through the Store, checks run, test changes undone, phone released. Two ways a deleted clip returns found and recorded.

## Current state and exact next step

Finished on 2026-12-27. Clipboard 13 is released and checked on the phone; the worktree and its branches are deleted.

Known and left unfixed by the owner's choice (2026-12-27): a deleted clip can come back on the next open, in the two ways under
"Verified facts". If the owner asks for it later: when a repeat picture is skipped, move the newest row to the new address, and
remember every deleted clip until the next save, not only the last one. Hidden clips must still leave no hash on disk
(`CaptureGate.forget`). Write the tests first in `CaptureGateTest`, then repeat the two cases on the phone.
