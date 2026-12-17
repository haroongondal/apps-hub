# Waves 17 to 23: summary for the owner

Written 2026-12-03, when Wave 23 closed. **The automatic wave series has stopped, by the owner's decision.** Wave 23 was the last wave; no session starts another one on its own. Further work starts only when you ask for it.

Waves 17 to 23 tested the apps that already exist and fixed what the tests found. They added no features. Every wave ran in the cloud, on branches `wave-17` to `wave-23` (each cut from the one before; `wave-23` holds all of it). Nothing was pushed, released or deployed, and no phone or Mac was touched.

How the testing worked:
- Seeded state machines and property tests: random sequences of taps, events, failures and process deaths, with the rules checked after every step. A failure prints the seed, so it can be replayed.
- A mutation pass: one condition at a time was broken by hand in a scratch copy, to check that some test fails. A mutant that no test caught led to a new test, or was recorded as making no difference.
- Every bug was fixed in its own commit, with a test that fails without the fix.
- Each wave's fixes had an independent review in the next wave; its findings were fixed the same way.

The per-wave detail is in `docs/handoffs/wave-17.md` to `wave-23.md`.

## What each wave tested, and the bugs it fixed

### Wave 17: state machines for six apps
Tested: Deputy's agent loop and repeating tasks, Nexus's Meeting recording and Library upkeep, the Store's install queue, Inflow's Gmail sync, AI batch, medicine reminders and reports, TunnelWall's connect, failover and kill switch, and the desktop apps' schedulers and IPC.
- 221a9da9 Deputy: the repeating-task history kept lines older than 30 days when nothing new was written.
- 76b07d09 Nexus: a double tap on Start in Meeting deleted the recording the first tap had started.
- a875a107 Nexus: a meeting save still in progress cleared a meeting started after it.
- b19768f5 Nexus: a failed read after the meeting was saved made the save report a failure.
- 3921fd96 Inflow: after a time zone change, a week or month already reported was made and announced again.
- 84225c82 TunnelWall: a status from the engine being replaced could arm the kill switch or lift the block held for the next relay.

### Wave 18: state machines for five more apps, and a mutation pass over the guards
Tested: Halo's reads from the other apps, HomeNet's background checks, Clipboard's store and expiry, AI hub's keys and callers, and Strongroom's expiry share. The mutation pass covered the app links, Deputy's confirmation gate, Inflow's OTP and AI filters, the kill switch, Nexus's share rules and AI hub's caller check.
- 8b9efe4d TunnelWall: after Disconnect, a status from no engine armed the kill switch again.
- 718ddce9 TunnelWall: an old Disconnect could stop the engine that a newer Connect had started.
- dd02b948 Nexus: an error after the meeting row was saved still failed the save.
- d04d25a5 Halo: a read in progress brought rows back after every switch was turned off, and a switch turned off kept its rows.
- 71f08b23 HomeNet: opening the app overwrote the last-seen time set by a background check, so a known device was reported as new.
- 50fa003e Clipboard: the read when the app opened saved a Strongroom copy as a hidden row.
- f91378ff Clipboard: a deleted one-time code or password was saved again the next time the app opened.
- dc8f796b Clipboard: after the clock was set back, a pinned clip dated in the future stayed the newest clip.
- 9667ccee AI hub: the text of a rejected request could keep the end of a key that starts with another key.

### Wave 19: Inflow's filters on real SQLite, four more state machines, and a mutation pass over the TypeScript guards
Tested: Inflow's item and ledger SQL on a real database, Design Editor's media queue and share screen, Nexus Scan's auto-capture and share limits, Strongroom sync between the phone, a tablet and the Chrome extension, and two Store releases at once.
- 06134b6d Nexus Scan: auto-capture could take a frame that was out of focus or blurry once the hold time had passed.
- bafa74cb Strongroom sync (phone and Chrome): a broken or tampered push reply could leave an entry marked as uploaded at a version the server never gave.
- 527605e6 Releases: two releases of one app at the same time uploaded to the same file name, so the Store refused the install until the next release.

### Wave 20: the Store manifest race, five more state machines, and a mutation pass
Tested: Nexus's knowledge queue and Ask my life sources, the Library's folders, tags and search, Sieve's filter lists, TunnelWall's relay list and failover, and the hand-overs between Nexus, Clipboard, Design Editor, Inflow and Deputy.
- 613308a8 Store and releases: two releases of different apps at the same time could drop one app's entry from the manifest. The Store Worker now takes a manifest write only against the version it was read from (needs a deploy, see your to-dos).
- 7814e573 Nexus: an item kept out while its ideas were being read still sent those ideas to the embedding model.
- 57645a72 Nexus: turning a source off and then failing to delete its read mark was never finished, so turning it back on skipped older messages.
- 208df5e4 Nexus: a short recording kept out while its language was being read was still uploaded for transcription.
- d6841ec2 Nexus Library: "École" and "école" could be two folders side by side (the same for tags in other languages).
- bbd4fcb5 Sieve: a filter Chrome refuses, repeated in a list, was reported only once and counted as saved for the other copies.
- 57212025 TunnelWall: relay history stamped in the future (before the clock was set back) kept its full weight until the clock caught up.
- 2d87e8e4 Design Editor: "Send it with Deputy" with a very long pasted caption froze the screen for seconds.

### Wave 21: autofill matching, HomeNet core, the AI hub client, the PDF and Design engines, and a mutation pass
Tested: Strongroom's autofill site matching (the phone and Chrome agree on 2,000 address pairs), HomeNet's scan, ping, home watch and wake, the AI hub client against older and newer hubs, PDF page moves, bookmarks, text edits and Black out, and Design Editor's size planning and Undo.
- dc627c36 Nexus (review of Wave 20): turning a source back on before the unfinished switch-off had finished still skipped older messages.
- 80f8238f Store Worker and releases (review of Wave 20): a weakened version tag from Cloudflare would have made every release fail.
- 8add12dc HomeNet: one failed probe ended the whole diagnostics run with an error.
- 7987b081 AI hub client: changing the embeddings model in AI hub during a long note mixed vectors from two models in Nexus.
- 84bc0908 PDF editor: a closed bookmark holding an open chapter was saved with the wrong count.
- fc1fac3b PDF editor: after deleting a page, Undo seemed to do nothing for a while.
- 6854ed19 Design Editor: a "too long" message named a length that was itself refused.
- 3d5a3444 Design Editor: Redo right after an edit brought back the undone state and lost the edit.

### Wave 22: upgrades under random data, the apps' TypeScript glue, the Mac media cancel race, and a mutation pass
Tested: database upgrades from every older version, stopped at any step, for Inflow, Nexus, TunnelWall, Clipboard and Strongroom, and stored settings for AI hub and Deputy; Inflow's lock grace, Store buttons, Halo's always-on themes, Clipboard's screen helpers and HomeNet's call order; cancelling Mac media jobs at every step.
- 1f826a85 Design Editor (review of Wave 21): the "too long" length could still be refused when it sat next to a sound quality step.
- 260843d9 Inflow: a system picker started while Inflow was in the background could let Inflow come back unlocked.
- 6946b81c Nexus: a shared file whose inbox was dated in the future (after the clock was set back) was never cleaned up.
- 9a5d6321 Design Editor (Mac): a job cancelled while its file was being moved into place was still saved and shown as done.
- 4148c942 Releases: after Inflow's upgrade code moved, the release check could not find Inflow's database version and would have stopped every Inflow release.
- 64938487 Design Editor (Mac): a cancel between two tries still started one more FFmpeg run.

### Wave 23: screen accessibility and copy, a second pass on Nexus, TunnelWall and Clipboard, TunnelWall's WireGuard block
Tested: every screen and page against the accessibility and copy rules (a static check now runs with the tests), longer runs with process death at every step for Nexus, TunnelWall and Clipboard, and WireGuard drops with the kill switch armed.
- 515ec0e9 Releases (review of Wave 22): a rollback to an Inflow build from before the upgrade code moved was refused with a wrong hint.
- 7057f1d1 Design Editor (review of Wave 22): with a large encoder correction, the "too long" length could be refused again.
- 55372331 Design Editor (Mac, review of Wave 22): cancelling a Normalize job did not stop its loudness measure, so the next job waited behind it.
- e256913e TunnelWall: a WireGuard tunnel that went down by itself did not raise the kill switch block, as an OpenVPN drop does.
- 373fa6d9 TunnelWall: overlapping saves (a relay failing, the list refreshing, the next relay connecting) could fail and undo each other.
- f3859098 Clipboard: an image clip whose file never arrived (the app died while saving it) stayed as a broken row.
- 5ead82c6 Design Editor (Mac): the media tools list did not tell a screen reader which tool was chosen.
- 7550abaf Design Editor: Bold, Italic, Underline and the alignment buttons did not tell a screen reader whether they were on.
- ce1d0230 Design Editor: the side rail did not tell a screen reader which panel was open.
- 26dba265 Nexus PDF editor: a PDF that would not open showed "Unknown error" or a parser message instead of what to do.
- 678710e9 Autonomous Browsing: the field that names a recorded automation had no label once you started typing.

## What cloud testing does NOT cover

The tests ran in a Linux container with no phone, no Mac, no Electron window, no Chrome and no network services. So none of this has been checked:
- **The phone.** Nothing ran on Android: no install through the Store, no real VPN, accessibility service, notification listener, Keystore, Health Connect, camera, microphone, WorkManager or HyperOS behaviour, and no TalkBack. The static accessibility check reads the source; it cannot hear what a screen reader says.
- **The Mac Gradle and Xcode gates.** The cloud compiles all 28 Android projects against stubs and runs the pure-Kotlin tests only. The Android tests that need real Android classes, the app builds and the iOS simulator builds (HomeNet, TunnelWall) only run on the Mac. `pnpm run doctor` (expo-doctor) was not run.
- **Electron.** Design Editor for Mac, PDF Editor desktop and Autonomous Browsing were tested with fakes only; no window was opened and the `test:e2e` suites were not run. FFmpeg never ran.
- **Chrome.** Sieve and Strongroom for Chrome were not loaded in a real browser; their `test:e2e` suites and Sieve's performance run were not run.
- **Deployed Workers.** `tools/store-api` and `tools/vault-api` were tested as code, not as deployed Workers on Cloudflare.
- **Live services.** VPN Gate, Groq and Gemini through AI hub, Gmail, Freesound and the AI Gateway were never called.

## Your to-dos, in order

1. **Deploy `tools/store-api` and run its checks.** Releases now depend on it: until it is deployed, the release tool refuses to release. Then, with the bearer token, as `docs/handoffs/wave-21.md` (Next) says:
   - `curl -sI -H 'accept-encoding: gzip' -H 'authorization: Bearer …' <api>/manifest.json` shows `x-manifest-etag`;
   - a manifest write with a stale `If-Match` gets 412;
   - the first write to a new bucket (`If-None-Match: *`) works.
2. **Paste the Unicode License v3 text** into `apps/strongroom/modules/strongroom-vault/android/src/main/resources/idna-uts46.txt`, at the TODO, before releasing Strongroom. Still open (Wave 29, 2026-12-03): the cloud session could not reach www.unicode.org (the network policy refused it), so the TODO stays. On the Mac, open https://www.unicode.org/license.txt, check it is headed "UNICODE LICENSE V3", and paste it verbatim as `#` comment lines at the TODO, leaving the data lines as they are.
3. **On the Mac, run the Gradle gates and `pnpm run doctor`.** The gates are listed in `AGENTS.md` under "Verification Commands". While you are there, the Electron suites (`pnpm --filter pdf-editor-desktop test:e2e`, `pnpm --filter design-editor test:e2e`) and the Chrome suites (Sieve and Strongroom for Chrome) are the other checks the cloud could not run.
4. **Run the phone checks** in `docs/handoffs/phone-checks.md`, Waves 4 to 23. Most need Store-signed builds, so they follow a release (step 5) as the phone-checks sections say.
5. **Release each app at 2.0.0**, passing the notes in `docs/release-notes/2.0.0`.
6. **Deploy `tools/vault-api`** (`.github/workflows/deploy-vault.yml`), so Strongroom sync between the phone and Chrome works.
7. **Rotate the AI Gateway key.** Every Autonomous Browsing installer built so far carries the old one.
