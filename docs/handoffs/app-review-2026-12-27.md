# Hands-on review of the Store apps (2026-12-27)

Status: done, all 11 apps. Every app is used by hand on the real phone (Store builds, 2.0.0), the way an owner would. No code changed.
This repository is public: no serials, addresses, Wi-Fi names, account names or the owner's data in this file.

Marks: **Seen** = watched on the phone. **Log** = proven by logcat or by measuring the output file. **Code** = cause read on
`origin/main` (146b1d49). **Likely** = a cause that fits but is not proven.

## What to fix first

| Order | Fix | Why |
|---|---|---|
| 1 | Reel: transitions, default music, photo choice (D1 to D4) | The feature does not give a video worth sharing yet |
| 2 | Inflow: money answers added up by the app (I1) | A wrong total about money is worse than no answer |
| 3 | Make a video: tall clips stay tall (D5) | One wrong line spoils every phone video |
| 4 | HomeNet: verdict on more than one lost probe (H1) | It tells people to restart or complain for nothing |
| 5 | Halo: come back after being closed (L1) | The app is silently off |
| 6 | Nexus: long voice notes in pieces (N1), dates in notes (N3) | Recordings are lost work |
| 7 | Inflow: Home order and reports (I2, I3) | The useful part is hidden |
| 8 | Deputy: show the answer (P1), no first picture (P2) | Small change, big gain |
| 9 | HomeNet: old devices and the router's name (H2, H3) | The list is unusable at 223 rows |
| 10 | Store icons and plain words (S1, S2, A2) | Cheap polish |

## Design Editor (32)

Worth keeping: photo search by words, Make smaller, and render speed (a 30 s 1080p reel in about 15 s).

| # | Finding | Evidence | Fix |
|---|---|---|---|
| D1 | Every reel loses its real transitions. The export fails with overlays and is silently made again with dips: Calm goes fully white between photos (4 gaps of about 0.5 s, and a white ending); Upbeat has 14 black flashes of 0.10 to 0.18 s in 30 s. The person is never told. | Log: `reel failed with overlays (export error ERROR_CODE_VIDEO_FRAME_PROCESSING_FAILED), making it again with dips`; brightness measured frame by frame. Code: `TransformerRunner.compose`, `Reel.safe`. | Log the exception's cause (only the code name is kept today), fix the overlay path in `ReelEffects`, and make the fallback a plain cut, never white or black. |
| D2 | A reel made with the defaults has no sound track at all, while the page promises "a moving video with music". | Output file has one video stream only. | Ship 4 to 6 bundled CC0 songs, pick one by style by default. |
| D3 | Portraits are thrown out as "Looks like a receipt or document": all 8 of last weekend's 8, and no real receipt among them. | Seen, labels matched to thumbnails. Likely: the "a photo of an ID card" prompt counts as a document. Code: `ReelPrompts.TABLE`, `DOC_CUT_WITH_FACES`. | Never call a photo with a face a document unless text covers it; drop the ID card prompt; add these as test cases. |
| D4 | WhatsApp photos of 1280x591 are "Too small for a video": the limit is 600. | Seen. Code: `MIN_SHORT_SIDE`. | Lower to about 540. |
| D5 | Make a video turns tall clips into a wide video with black bars. The size is turned twice: `Probe.kt` already returns the shown size, then `sourceFrom` swaps it again. | Output 1920x1080 from two 1080x1920 clips. Code: both files. The unit test feeds unturned sizes, so it passes. | Remove one swap, fix the test, add a Shape control (9:16, 1:1, 16:9). |
| D6 | A sideways photo goes in sideways, group photos are cropped to one person, a photo with baked-in black bars is picked. | Seen in the output. | Rotate and Crop in the photo sheet; fit wide group photos over a blurred copy; detect bars. |
| D7 | The photo grid is made for 4 columns and shows 3, leaving a blank column. | Seen. Code: `tile` in `reel.tsx` ignores the group's border. | Subtract the border. |
| D8 | Free songs are raw file names ("NewsReportMusic.wav", "Heavy Rain Sound"), and one took about 30 s to add. | Seen. | Filter by the music tag and length, clean the names, show mood. |
| D9 | Design with AI: half the card empty and a line through the subtitle. | Seen, saved picture. | Check overlaps and balance after generation, and re-lay out. |
| D10 | "For sale" has no place for a photo; only 5 templates. | Seen. | Photo slot; more templates. |
| D11 | Clean up lists old family prints under Blurry, one "Tick all" away from Delete. "Not a mistake" is unclear. | Seen. | Keep photos of prints out; rename to "Keep all". |
| D12 | Add clips opens the raw file browser. | Seen. | Android photo picker. |

## Nexus (42)

Worth keeping: Ask with citations, and editing PDF text in place.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| N1 | A 40 minute recording gets a transcript but no minutes, ideas or tasks. The page blames AI hub and the connection. (Corrected: the first version of this report guessed that sending it in one piece was the cause; a 40 minute, 19 MB file did transcribe in one piece.) | Seen with a made-up recording. AI hub's own list: `Chat with Groq failed: request rejected (HTTP 413)`, so the transcript is too long for one request. The owner's own note failed earlier, at the transcription step, as "timed out" (see A4). | Work through long transcripts in parts and join the results, or send long ones to Gemini. Say "too long", not "check your connection". |
| N2 | The first Ask failed with the same message after about 7 s; the retry was right and cited. | Seen once. Cause not found. | Retry once by itself, and log the real reason. |
| N3 | "before 5 January" in a note sets no due date, and there is no calendar: only Today, Tomorrow, In a week. | Seen. | Read dates from the note; add Pick a date. |
| N4 | "Ideas" are the sentence cut in four, each with Add to Inflow and Do with Deputy. "18 links" led to one unrelated message. | Seen. | No ideas for short notes; actions on tasks only; show links only above a real match. |
| N5 | PDFs open in the editor, with a delete button on every page. No reading view. | Seen. | Open to read; Edit is a button. |
| N6 | CV is one of three main tabs. | Seen. | Move under Library, Add. |

## HomeNet (19)

| # | Finding | Evidence | Fix |
|---|---|---|---|
| H1 | Checks gives opposite advice in two runs a minute apart: first "The Wi-Fi link to your router is the bottleneck", then "Your router is fast, but the internet path is slow". Each came from 10% loss, one probe in ten; the limit is 2%. | Seen. Code: `diagnostics.ts`. Measured right after: 0 of 100 lost to the internet, 1 of 100 to the router. | More probes, and at least 3 lost before a loss verdict. |
| H2 | 9 devices answer, 223 are "remembered"; runs of neighbouring addresses are all "Probably an iPhone or iPad", not seen. | Seen. Likely: saved by old scans behind a VPN (see the note in `PlatformNetwork.kt`). | Live devices first; hide ones not seen for 30 days; one "Remove old devices" button. |
| H3 | The router is an "Unknown device" although the header names its address. | Seen. | Call the gateway "Your router". |
| H4 | The app opens empty, without the last scan. | Seen. | Show the last scan with its time. |

## TunnelWall (24)

Worth keeping: connects with one tap and no account. Connected in 19 s; replies took 360 to 630 ms through Japan.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| T1 | "Opening the tunnel" for 19 s with no sign of which try it is on. | Seen. | "Trying server 2 of 5". |
| T2 | The "best relay" was far away and slow to answer. | Seen, ping through the VPN. | Weigh distance and reply time more; show the reply time on the main screen. |

Not run: Firewall (off on this phone), download speed (the test host did not answer with the VPN on or off).

## Store (29)

| # | Finding | Evidence | Fix |
|---|---|---|---|
| S1 | Letters instead of the apps' icons. | Seen. | Show the real icons. |
| S2 | "Build from commit 66c7575" on every app. | Seen. | Hide; "What's new" in one line instead. |
| S3 | "Keep HomeNet running" shows a set of steps even when the app says "All set". | Seen. | Hide once done. |
| S4 | What your apps share reads like a contract list ("suggestions", "state only"). | Seen. | Plain sentences, a link to each switch. |

## Inflow (28)

Worth keeping: the Money tab, and one place for bank texts, emails and chats behind a fingerprint.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| I1 | Ask AI gives a wrong money total. Its own example question about food this month got an answer about 26 times smaller than the Money tab, from 3 of 15 food payments, with the Indian rupee sign. | Seen, both screens compared. Code: `Ask.fit` sends only the newest transactions that fit in 4,000 characters (26 of 66) and the prompt tells the AI to add them up. | Add up totals by category, shop and date in the app and send those; the AI only words the answer. Take the currency from the data. |
| I2 | 5 of the 8 reports on the first screen say "Couldn't make this report", with no reason. | Seen. | Say why; make the numbers without AI, so a report never fails outright; retry by itself. |
| I3 | On Home, Important comes after Money and 11 app rows, about two screens down, and still shows low-balance texts from 5 days ago. | Seen. | Important and Coming up first; drop items when they are out of date. |
| I4 | Every to-do on Home says "No date". | Seen. | Read dates from the message; ask for one when there is none. |
| I5 | Search does nothing while typing; only the keyboard's search key starts it. | Seen. | Search while typing. |
| I6 | Reports show changes like "Up 6427%". | Seen. | Above 200%, show the amounts. |

## AI hub (10)

Worth keeping: one place for keys, and a switch per app.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| A1 | Failures are listed, but only at the very bottom of the page. (Corrected: the first version said they are not shown.) | Seen. | Put the newest failure at the top. |
| A4 | A dropped connection is reported as "took too long" after 4 to 7 s and is never tried again. It hit Inflow and Nexus. | Seen three times. Code: `OkHttpTransport.post` turns every failure after connecting into a timeout. | Own message for a dropped connection, and one retry. |
| A5 | Android closed AI hub for low memory three times within 7 minutes. | `dumpsys activity exit-info`. | Run as a foreground service while a request is open. |
| A2 | Model ids, token counts and a leftover test app are on the main screen. | Seen. | Put them under Advanced; let old apps be removed. |
| A3 | The warning that Google may use what is sent with a free key sits in the add-a-key text only. | Seen. | Show it beside the key in use and in each app's AI switch. |

## Halo (14)

Worth keeping: the live preview on the screen edges.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| L1 | Halo was off for two and a half hours with its switch on and every setup step "Done". Android closed it for low memory at 11:42, 11:52 and 11:55, and it did not come back. | Seen; `dumpsys activity exit-info` says LOW_MEMORY three times. | Start again by itself (check Autostart), use less memory, and say so in a notification. |
| L2 | The Store warns that Halo "is missing a setting" while Halo says it "has what it needs". The setting is the optional Notch. | Seen. | Warn only about features that are switched on. |
| L3 | About 20 light styles are a list of names, and the one in use is not visible at the top. | Seen. | Small pictures, the one in use first. |

## Deputy (23)

The strongest app. "Open the weather app and tell me if it will rain tomorrow" gave the right answer in under 24 s for under 1 cent.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| P1 | The answer is easy to miss: Deputy leaves you in the other app, and the answer is in a silent notification. | Seen; notification importance is 2 (low). | Show the answer on the floating pill or as a pop-up notification. |
| P2 | Its first look is at whatever app was open before (here Halo; it could be Inflow). | Seen in the run. The part about sending a picture comes from the earlier widget note, not from this run. | Send no picture until the first app is open. |

## Strongroom (24)

Worth keeping: the password check on the vault screen, and the generator in the add form. Entries were not opened.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| R1 | The password check finds hundreds of weak or reused passwords and then leaves a long list. | Seen. | "Fix 5 today", most important sites first, with Open site and a new password in one step. |
| R2 | Fingerprint unlock switched itself off after a fingerprint was added, and the only notice is in Settings. | Seen. | Say it on the unlock screen, with a button to turn it on again. |

Not run: autofill, sync, passes, recovery.

## Clipboard (13)

Version 13 fixed the three problems found in 12 (never-save leak, repeat pictures, app picker), checked by the release session.

| # | Finding | Evidence | Fix |
|---|---|---|---|
| C1 | A copy made with an app's own Copy button (here Nexus) is missed. The bubble does not have it; it is saved only when Clipboard is opened. | Seen twice, the second time without the screen reader. Code: `CopySignal.isCopy` needs a click that is announced as "Copy". | Read the clipboard when the bubble is opened. |
| C2 | Delete the two newest clips and reopen: the first comes back. The same with a repeat Chrome picture. | Found by the release session. | Remember more than the last deleted clip. |

## Proposed additions (owner's goal: leave paid apps, make daily life easier)

Owner's priority (2026-12-27): Inflow, Nexus and Deputy; then Design Editor, Clipboard and Strongroom; then the rest.
Nothing here is approved or designed yet. "New" means a search of `origin/main` found no such feature.

| # | App | Addition | Stands in for | Builds on | Size |
|---|---|---|---|---|---|
| 1 | Inflow | "What was this for?": one tap after a payment to a person, remembered for that person | Money trackers | Ledger, categories | S |
| 2 | Inflow | Shared and lent money: mark a payment as shared or lent, match the money when it comes back, draft the reminder in Deputy | Splitwise | Ledger, PROPOSE_TASK | M |
| 3 | Inflow | Budgets, cash by voice or hand, and "left to spend" after coming Repeats | Money trackers | Repeats (built) | M |
| 4 | Nexus | Quick notes: open ready to type, checklists, pins, reminders that ring | Google Keep | Notes, due dates, widget | M |
| 5 | Nexus | "Ask anything" beside Ask Nexus, with Save to Library | ChatGPT | AI hub (its chat screen was planned as P2, not built) | M |
| 6 | Nexus | One review screen after a meeting or long voice note: summary, tasks with dates, one message to send | Meeting note apps | Minutes, Add to Inflow, Deputy | M |
| 7 | Nexus | Saved signature: scan or open, sign, send | CamScanner, Adobe | Scan, PDF engine | S |
| 8 | Deputy | Morning round: several look-only checks in one run, answers on one card | Opening each app | Repeating tasks, AI hub | M |
| 9 | Deputy | "My usual": saved tasks with blanks that stop at the final price for approval | - | Saved tasks, gate | M |
| 10 | Design Editor | Captions made from speech, text and speed on video | CapCut | Make a video, Whisper through AI hub (sound leaves the phone, so opt-in) | L |
| 11 | Clipboard | Named saved texts (address, account number, usual replies) in the bubble | Text expanders | Pins | S |
| 12 | Strongroom | Guided fix, five passwords a day; later passkeys | Paid password managers | Password check, generator | S, then L |

Fix before building on them: Ask AI's totals (I1) for 1 to 3, long voice notes (N1) for 6, reel transitions (D1) for 10.

## Daily scenarios, run end to end (2026-12-27)

All material was made up for the test (a scripted meeting, a sample bill), so the right answers were known. Test items were removed.

| # | Scenario | Apps | Result |
|---|---|---|---|
| 1 | "How much did I send to people this month?" | Inflow | Wrong: about 250 times too small. A one-week total was right to within 40 rupees |
| 2 | One minute meeting to decisions and tasks | Nexus | Right: 3 of 3 decisions, 5 of 5 tasks, with people, dates and the moment in the recording |
| 3 | Those tasks into to-dos | Nexus, Inflow | Weak: one at a time, a fingerprint each time, and the date is not saved, even "9 January at 3 pm" |
| 4 | 40 minute meeting | Nexus | Transcript only, no minutes or tasks (N1) |
| 5 | Three questions about a bill PDF | Nexus | Right, with the page |
| 6 | Cheapest 20 W charger with 4 stars or more | Deputy | Wrong: a cheaper one was on its first screen; it did not sort by price or say how far it looked. 27 s |
| 7 | Mobile data left and its end date | Deputy | Wrong in part: said no active packages while the screen showed two; no end date. Likely read before the page had loaded. 31 s |
| 8 | Add a calendar event | Deputy | Not done: 18 steps and about 2.5 minutes, then asked for approval to type the title |
| 9 | Copy minutes, paste elsewhere | Nexus, Clipboard | Missed (C1) |
| 10 | Spoken question about the next alarm | Deputy | Right in 9 s, by a direct tool |

**What this shows.** Direct tools and grounded answers were right and fast (2, 5, 10). Letting the AI add up numbers, or read and tap screens, was slow or wrong (1, 6, 7, 8).

**Reliable solutions**
1. The app does the sums; the AI only picks the question and words the answer (1).
2. Long transcripts in parts; "Add all" with one fingerprint; dates saved as dates, with a reminder that rings (3, 4).
3. Deputy gets direct tools for calendar events, to-dos and notes; one approval for the whole action (8).
4. Deputy waits until a page has settled, checks a zero twice, sorts before saying "cheapest", and says how much it looked at (6, 7).
5. The bubble reads the clipboard when opened (9).
6. AI hub retries a dropped connection once and stays alive while it works (A4, A5).

**Jarvis (owner, 2026-12-27: "also in my plans").** The base is phase 5 of `docs/ai-hub/PLAN.md`: AI hub runs the assistant, each app offers tools, Deputy acts.
It should call tools first and drive screens last. It needs an owner decision: today's rules do not let one app ask Inflow or Nexus for another.
