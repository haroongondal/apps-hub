# Waves 24 to 27: what changed in your apps

You asked on 2026-12-03 to "improve UI/UX of existing apps, improve what exists today and make current functionality
meaningful", starting with reels that picked receipts and had no motion. Four waves did that, app by app, from the audit
in `docs/handoffs/ux-audit.md`. Nothing new leaves your phone because of any of it, and every privacy rule in AGENTS.md
still holds. The details are in `wave-24.md` to `wave-27.md`.

Nothing has been tried on the phone, the Mac or in Chrome yet. Everything was checked with automatic tests only.

## What changed, per app

**Design Editor (phone)**
- Reels were rebuilt. They skip receipts, screenshots and blurry or dark photos, pick a mix of moments, and add motion,
  transitions, a title card and an ending.
- With a song, cuts land on the beat. Upbeat reels add a whip pan.
- You can swap, remove or move any photo, or say "never pick" one. You see a preview before the reel is made, and you
  can make another version.
- Free songs can be heard before you add them, and pasting your Freesound key is easier.
- The Templates list has five personal cards: For sale, Thank you, Invitation, Eid Mubarak and Birthday.

**Design Editor (Mac)**
- In Clip, play the video to the moment you want, then tap "Set start here" or "Set end here". You no longer type the
  times.

**Inflow**
- Ask AI gives example questions, and a "Turn on AI" button when AI is off.
- Each suggestion says who it is from, which app and when, and what Run will do.
- Failed actions and failed loads have Try again.
- Empty lists say what to do and have a button for it.
- Home's Coming up shows your next medicine time.
- Settings opens on four short pages (Setup, AI and Autopilot, Your other apps, Saved data) instead of one long list.

**Nexus**
- Ask shows example questions about your own recent items.
- The Stream has a "Scan a document" button.
- A Library search that finds nothing offers "Ask Nexus instead".
- Ideas Nexus finds in your own items can go to Inflow as a to-do, or to Deputy as a draft.

**Deputy**
- A failed task offers Try again, Change the task, or Raise the limit.
- Cost reads "under 1 cent". Step timings sit behind Details.
- The debug tool moved to "For troubleshooting" at the bottom.
- "1 draft waiting" shows at the top, and it opens the newest draft.

**Halo**
- Each link in Links says what Halo last read and when, or which switch to turn on in the other app.
- "Restart Halo" brings the lights back with one tap.
- Each Home row shows its current state.

**HomeNet**
- Unnamed devices show a guess ("Probably an iPhone or iPad"), with Name it.
- A failed internet check leads to "Restart the router" with Deputy.
- "Tag a phone" opens a Phones filter.

**Clipboard**
- The app opens on your clips.
- The settings moved into a Settings sheet.
- An empty search offers Clear search.

**Strongroom**
- After you unlock, a notice says how many passwords to change, with Review and Dismiss. Only the counts reach the
  screen. Nothing is stored or sent.
- The millisecond unlock time is gone. A slow unlock now gives a tip.
- Settings is regrouped, with Delete all passwords alone at the bottom.
- A search with no results offers Clear search.

**TunnelWall**
- The shield is now the one connect button. Pick a country and it connects to the best server there.
- The words are plainer ("N servers", "Refresh the server list").
- Settings is a header button.
- The first run offers "Get the server list".
- The kill switch and Trusted Wi-Fi are unchanged.

**AI hub**
- Buttons get a free Gemini key or a free Groq key.
- "Allow Nexus in AI hub" opens the hub at that app's request.
- One line says which service each job uses.

**Store**
- Apps that need a setting show "Needs a look".
- Up-to-date apps have an Open button.
- With no apps installed, Setup and health offers "Show the apps".

**Sieve, Strongroom for Chrome and Autonomous browsing**
- Sieve: a "Reload this page" button.
- Strongroom for Chrome: buttons say "Click again to delete".
- Autonomous browsing: the empty Import and export pane says what to do and has "Import from a file".

## What still needs the phone (or the Mac)
- Every check in `docs/handoffs/phone-checks.md` under Waves 24, 25, 26 and 27. The most important ones:
  - whether reel cuts feel on the beat with your own songs;
  - how long the first reel takes;
  - the Strongroom notice and the TunnelWall shield;
  - the new Try again buttons.
- On the Mac, run the two browser suites whose expected words changed:
  - `pnpm --filter design-editor test:e2e`
  - `pnpm --filter strongroom-extension test:e2e`

## Decisions waiting for you
1. **Songs for reels.** Pick 5 or 6 free (CC0) songs to bundle. Until then, reels use your Freesound songs, a song
   from the phone, or none.
2. **A serif font for Cinematic titles** (Playfair or similar). Today the phone's own serif is used.
3. **Deputy repeating payments.** A repeating task that looks like a payment still runs up to the confirmation gate
   (`ScheduledRun.PAYMENTS_ALLOWED` is on). Say whether it should be skipped instead.
4. **Inflow health text through AI hub.** The Doctor summary and "Include health in Ask AI" now send through AI hub to
   Groq or Gemini. Both are off until you turn them on. Please confirm this is what you want.
5. **AI hub's call log.** It lists app, job, service and time, never what was asked. Keep it or remove it?
6. **Store one-line descriptions.** Each app needs one in the release manifest before the Store can show them.

## Wave 28 review fixes
An independent review of Wave 27 found five things, and Wave 28 fixed them (details in `wave-28.md`):
- **Nexus** no longer throws away what you typed. "Ask Nexus instead" and the example questions fill the box only when
  it is empty.
- **Nexus**: if "Scan a document" fails at once (for example, storage is full), you now see an alert instead of nothing.
- **TunnelWall**: when your chosen country has no servers after a refresh, it now says "No servers in <country> right
  now. Pick another country." with a button to pick one. Before, it said "No servers yet" and Refresh never helped.
- **Halo** no longer asks you to turn on "Show private briefing lines" when the only line is who is at home, which
  Halo never shows.
- **Strongroom** checks your passwords once each time you unlock, and again after you change something, instead of
  every time you go back to the vault list.

Nothing new leaves your phone. The new phone checks are under "Wave 28 (NOT RUN)" in `phone-checks.md`.
