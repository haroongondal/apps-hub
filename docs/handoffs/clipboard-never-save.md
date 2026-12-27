# Clipboard: never-save, repeat pictures, app picker

## Resume prompt

(2026-12-27) The returning clips are fixed on branch `up/clipboard`, not released and not yet checked on the phone. Next: the phone
checks under "Current state" below, after the release through the Store.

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

- Fixed on `up/clipboard` (2026-12-27): one stored time, `settled_at`, moves on when a copy is saved or found a repeat, is put back by
  Clipboard, is refused, or on Resume, and no read saves a copy made up to it (`ClipStore.maySave`, `CapturePolicy.appOpenAllows`). A delete
  does not move it, so a copy not read yet is still saved. `DISMISSED`, `forget` and the hash on disk are gone.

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

Fixed on `up/clipboard`, approved by the owner on 2026-12-27, not yet checked on the phone: a deleted clip can no longer come back, in the
two ways under "Verified facts" or by a click that only says "copy". `ClipStoreStateMachineTest` deletes in any order, repeats pictures, sends
such clicks and kills the process.

Phone checks (real phone, Store build, no `uiautomator dump`: it closes the bubble's list):

1. Two newest, in the app: copy two words with the selection menu. Open Clipboard, delete the newest, wait 6 s, delete the other, wait 6 s.
   Close and reopen Clipboard twice: neither is back.
2. Two newest, in the bubble: copy two words. In a text field tap the bubble, swipe both away, Close, tap the bubble again: neither is back.
   Open Clipboard: neither is back.
3. Repeat picture: in Chrome use Copy image twice on the same picture. Clipboard shows one row. Delete it, wait 6 s, reopen Clipboard: it is
   not back. Tap the bubble, then open Clipboard again: still not back.
4. After a restart of the app: repeat 1 and 3, but force stop Clipboard after the delete (turn its accessibility service on again if the
   phone switched it off), then open it: nothing is back.
5. A click that only says "copy": delete the newest clip, then tap a mail or chat row whose text contains the word copy. Nothing is back.
6. On purpose: copy the word from 1 again, with the selection menu and then with an app's own Copy button plus the bubble: it is saved again.
7. Undo: swipe a clip away and tap Undo, in the app and in the bubble: it is back once, and deleting it afterwards keeps it away.
8. A copy not read yet: with Nexus's own Copy button copy a word, tap the bubble and at once swipe an old clip away, Close, tap the bubble
   again: the word is there.
9. Resume: pause until turned on, copy a word, Resume, open the bubble: the word is not saved. Copy another word: it is saved.
