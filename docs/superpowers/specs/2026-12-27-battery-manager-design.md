# Battery in Halo: see what uses the battery, and slow its wear

Date: 2026-12-27. Status: design for approval, nothing is built. Numbers in the examples are made up.
[1] points to a source and [H] to our own code, both at the end. **Unproven** means it must be tried on the phone first.

## In one minute

- It goes into **Halo**, as a Battery page with its own switch. Of the five apps compared, only Halo has no internet access.
- **No app can raise a battery's health.** This one slows the wear: it tells you when to unplug, warns about heat, and shows the hours the
  battery spent full or hot.
- It shows which apps and system parts use the battery, in mAh. That needs three commands from the Mac, once. **Unproven** for an installed
  app; if it fails you get a plainer list without mAh.
- It cannot restrict or stop another app. One tap opens the right settings page, and later it shows whether your change helped.
- Four phases; the first is useful alone and needs nothing from the Mac. Seven questions for you are near the end.

## Before any app: one page on the phone

On HyperOS 3, Settings, Battery, **Battery protection** can stop charging at 80%, and shows a health percentage, the number of charge cycles
and the date the battery was made [10]. Nobody has checked yet whether your phone, on HyperOS 4, has it. If it does, turn the 80% stop on.
It does more than any app: the phone really stops charging, while an app can only tell you to unplug.

## What the paid apps do, and what we can do

| Feature | Found in | Ours | Why |
|---|---|---|---|
| Alarm at a level you choose | AccuBattery, Battery Guru [1][4] | Same | Android tells a running app when the level changes |
| Heat alarm | GSam, Battery Guru [3][4] | Same | Every app may read the battery's temperature |
| Charging speed, time until full | AccuBattery, Battery Guru [2][4] | Same | Open to every app [11] |
| All past charges | AccuBattery, paid; free keeps 24 hours [2] | Same | Kept on the phone for 90 days |
| Battery size from your own charges | AccuBattery, Battery Guru [1][4] | Better | Same method, and it says how sure it is |
| Wear per charge | AccuBattery [1] | Different | Theirs is a calculation. Ours counts hours full and hours hot |
| Use per app, and by screen, processor, signal | GSam [3]; AccuBattery, mostly the app in front [2] | Same as GSam | After the Mac commands. **Unproven** |
| What keeps the phone awake | BetterBatteryStats [5] | Partly | Time per app. Some system causes need root |
| Puts apps to sleep by itself | Greenify, by pressing the buttons for you [6] | Partly | We open the page; Deputy could press, with your OK |
| Home-screen widget | GSam [3] | Same | We have a shared widget [H] |
| Really stops charging at 80% | None of them without root | Not possible | Only the phone can, as above |

## What wears a battery, and what helps

| Cause | What is known | What Halo does |
|---|---|---|
| Long hours at 100% | After a year at 25 °C a battery kept full holds 80%; one kept at 40% charge holds 96% [7] | Alarm at 80%; counts the hours spent full |
| Heat | The same year at 40 °C: 65% if full, 85% at 40% charge [7] | Warns at 40 °C: unplug, case off, out of the sun |
| Running it empty | About 300 full discharges, or 1,000 of 40% each, until 70% is left [7] | Reminder at 20%, if you want it |
| Fast charging while hot | Fast charging is meant for 5 to 45 °C [8] | Warns, and opens Battery settings to switch fast charging off |
| Charging all night | It sits full for hours | Morning note, "Full for 5 hours last night", and the way to the phone's own 80% stop |

These are lab figures for bare cells. In a test of 40 phones over 500 charges, slow or 30 to 80% charging helped only a little [9]. Expect slower
ageing over years. The app list is what can make the day longer.

## Health: three sources, best first, each shown under its own name

1. **The phone's own percentage.** Android has a field for it, opened by the Mac commands [12]. Whether this phone fills it is **unproven**.
2. **The cycle count.** Since Android 14 every app may read it [11]. **Checked on your phone on 2026-12-27: it is there**, above zero, so the
   Health page can show it from the first day. If a system update ever drops it, the page says "This phone does not tell".
3. **Our estimate.** Charge added, divided by the part of the battery it filled: 2,250 mAh from 35% to 80% is 2,250 / 0.45 = 5,000 mAh.

| Charges of 40 points or more | What you see (starting values, tuned later on real charges) |
|---|---|
| 0 to 2 | "Learning. 2 of 3 long charges so far." No number |
| 3 to 9 | "Early estimate: 4,600 to 5,000 mAh" |
| 10 or more, over at least 14 days and close together | "About 4,800 mAh, give or take 100", the middle value of the last ten |

- One charge is never shown as health: the level comes in whole percent, so a charge of 45 points can be about 2% wrong.
- A percentage appears only after you confirm the size the battery had when new. Until then you see mAh.
- **Units.** Android documents millionths of an amp-hour; this phone's report uses thousandths. Above 20% charge, Halo works out the full size a
  reading would mean: 1,000 to 30,000 is thousandths, 1 to 30 million is millionths, anything else is "can't be used on this phone".
- **Possible trap, unproven.** The phone may calculate this counter from the percentage; our estimate would then only repeat what the phone
  believes. Phase 1 checks that the counter also moves between two percent steps.

## Which apps and system parts are heavy

| What you give | What you learn |
|---|---|
| (a) Nothing | Level, heat and charging. Nothing about other apps |
| (b) Usage access, a switch in Settings | Per app: time on screen, time running a background service, data used. No mAh |
| (c) Three commands from the Mac, once | mAh per app, and for the screen, processor, mobile signal and camera |

**How (c) works.** Halo runs the phone's own report, `dumpsys batterystats --usage`, which already works from the Mac. Android's code allows it
for an app that holds `DUMP` and `PACKAGE_USAGE_STATS` [12]. A third permission, `BATTERY_STATS`, opens the health percentage and the fallback.
All three can be given from the Mac; that was checked in Android 16's own list, because Android 17's is not installed there.
- **Hidden calls.** The direct call, `getBatteryUsageStats`, is marked hidden [12]; Android normally blocks those, so we do not use it.
- **Fallback.** `SystemHealthManager`, a public class, needs only `BATTERY_STATS`: "kept the phone awake for 2 hours" per app, but no reliable mAh.
- **Privacy.** `DUMP` also opens Android's other internal reports. Halo asks only for the battery one, but this is the main reason to choose an
  app without internet. `pm revoke` from the Mac takes it back.

**To try on the phone, in this order**
1. No app needed. Open Battery protection and note what it shows. (The cycle count was checked on 2026-12-27 and works.)
2. With the phase 1 build: `adb shell pm grant com.haroon.halo android.permission.DUMP`, then the same for `PACKAGE_USAGE_STATS` and `BATTERY_STATS`. If it
   answers `SecurityException`, switch on "USB debugging (Security settings)" in Developer options, as people report for Xiaomi [15], then off again.
3. In Halo, Diagnostics, tap "Check battery access". It tries the report, the health percentage and the fallback, and shows what worked and how
   long it took. Pass: the five heaviest apps match the report read from the Mac in the same minute.
4. Update Halo through the Store and restart the phone. `dumpsys package com.haroon.halo` must still say `granted=true` for all three. Android's
   code keeps such a grant across an update [14]. Uninstalling Halo loses it.

## The optimiser: what one tap can do

- **Open the app's settings page**, where you restrict it, turn Autostart off or force it to stop. The page is official Android. A direct way to
  Xiaomi's Autostart list is undocumented, so Halo uses it only if it works on your phone.
- **Show whether it helped:** three days before the change against three days after.
- **Not possible:** doing any of that itself. Those permissions cannot be given even from the Mac (same Android 16 list), and since Android 14 an
  app can only close its own processes [13].
- **Deputy could press the buttons:** Halo hands it the task, you tap Start, it stops for your OK. That last stop is not certain today: "Restrict"
  and "Force stop" are not among the words Deputy always asks about [H]. They must be added first.

**Never offered for restriction:** all your own apps (Halo, Deputy, Clipboard, TunnelWall, Inflow and the rest), the clock, phone, SMS and chat apps,
the keyboard, the home screen, the VPN in use, apps with accessibility or notification access, system parts, and any app you mark "Leave
alone". They stay in the list as "Needs to keep running", without a button.

## Which app

| App | For | Against |
|---|---|---|
| **Halo (recommended)** | No internet permission. Already has the switch for usage access, sees installed apps, starts at boot, reads the battery, has quiet hours [H] | The name says lights. Android closed it three times on 27 December; the fix is written, not yet tried on the phone |
| Store | Already explains Autostart and battery limits | Internet, and it installs apps: the worst place for `DUMP`. Not always running. A fault here blocks every update |
| HomeNet | Its Checks page is about faults | Internet. Also an iPhone app, where most of this cannot work. Wakes every 15 minutes at best |
| Deputy | Can press buttons in Settings, always running | Internet, and it sends screens to an AI company |
| AI hub | Nothing | Internet, holds the AI keys, and was also closed for low memory |

- **Why "always running" matters:** Android tells only a running app that the charger went in [16]. Without that the alarm is late or silent.
- **Memory and battery:** in Halo this is one more listener in a service that already runs, plus a small database. Store, HomeNet or AI hub would need
  an always-on service of their own. Android 17 limits memory per app [17], so the page is loaded only while it is open.
- **Release risk:** Halo's fixes on `up/halo` touch the same service, settings and permission files. Merge and check those first, then start this.

## Screens

All from `@apps-hub/ui`. It has no chart part, so history is rows and bars.
1. **Battery**, a row on Halo's Home. "72%, 31 °C, about 9 hours left", then one sentence: "Nothing needs your attention". Main button: Unplug
   alarm. Below: the three heaviest apps, last charge, health, alerts.
2. **What uses the battery.** "Screen 640 mAh, Maps 310 mAh, Android system 120 mAh", apps and system parts apart, since the last big charge or
   yesterday. Halo is listed like any other app. Without access: one button, "How to turn this on".
3. **One app.** mAh per day, on screen or in the background, time it kept the phone awake. Open its settings, Leave alone, before and after.
4. **Charging.** Now: speed, heat, time until full. Before: from, to, how long, hottest, hours at 100%.
5. **Health over time.** A row per month: size, how sure, hours full, hours above 40 °C, how many full charges it adds up to.
6. **Alerts.** Unplug level, heat, low battery, morning note, and quiet hours, when the alarm makes no sound.
7. **Widget.** Level, heat, time left. No app names: Deputy can read the home screen. The widget and the alarms open the Battery page directly.

## What it costs, and what is kept

- **No timer, and it never keeps the phone awake.** Halo writes a line only when the level, cable or temperature changes, a few hundred short lines
  a day at most. It reads the charging speed every 2 seconds only while that page is open.
- **The app report** is read when you plug in (Android can clear its counts after a big charge), once a day, and when you open the page.
- **Limit:** under 10 mAh a day, by Android's own count for Halo, one day with the switch on against one day off. More is a fault to fix.
- **Kept:** charge lines and app totals for 90 days, then one line a day for two years. One button deletes everything.
- **Nothing leaves the phone:** not in Halo's settings file, not in what Halo tells the Store, not in Android's backup, which is already off.

## Phases

| Phase | You get | Tests | Checks on the phone | Size |
|---|---|---|---|---|
| 1. Charging and heat | Battery page, alarm, heat warning, morning note, charge history, the estimate starts learning, "Check battery access" | Units, estimate, one alarm per charge, quiet hours, still no internet permission | Alarm with the screen locked, and how late. Lights off: Battery keeps running. One long charge. The 10 mAh limit | M |
| 2. What uses the battery | App and system list, use per day | A saved report with made-up numbers; an unknown layout says "can't read", never 0 | Steps 2 to 4 above. If step 3 fails: the fallback and usage access, no mAh | M |
| 3. Fix and compare | One app's page, open settings, before and after | Every group in the never list; missing days | Each button opens the right page | S |
| 4. Widget; Deputy if you want it | Widget, "Do it with Deputy" | No app names; Deputy asks first and refuses the never list | Widget sizes; one restriction, then undone | S each |

**What could go wrong.** Android closes Halo and the alarm is late; its own check should bring it back in about 15 minutes. The phone's 80% stop does
not have this weakness. A HyperOS update can change the report's layout; the list then says it cannot read it.

**Left out:** "boost" buttons (closed apps start again, which costs battery), iPhone, line charts, automatic restricting, root, AI advice, Shizuku.

## Questions only you can answer

1. **May it live in Halo?** I recommend yes.
2. **May Halo hold the three permissions from the Mac, `DUMP` included?** I recommend yes, in Halo only and never together with internet.
3. **Does the phone have Battery protection, and will you use its 80% stop?** I recommend yes. Halo's own alarm then stays off.
4. **If not: alarm at 80%, silent from 23:00 to 7:00?** I recommend yes.
5. **Heat warning at 40 °C, once per charge?** I recommend yes. You can change the number.
6. **What size was the battery when new?** I recommend the figure on the maker's page for your model.
7. **Should Deputy press Restrict for you?** I recommend not now. Opening the page is one tap, and Deputy's missing stop must be added first.

## Sources, read on 2026-12-27, and their limits

Android's code: a public copy that may differ from this phone's. Google Play did not open; "excerpt" means only a search result was read.
[1] accubatteryapp.com · [2][3] positioniseverything.net, AccuBattery and GSam pages · [4] Battery Guru, appbrain.com and cafebazaar.ir, excerpt · [5] f-droid.org, excerpt ·
[6] apkpure.com and androidauthority.com, excerpt · [7][8] batteryuniversity.com BU-808, BU-410 · [9] hackaday.com, 10 November 2025 · [10] techbone.net, Xiaomi battery pages ·
[11] developer.android.com `BatteryManager` · [12] Android source: `BatteryService`, `BatteryStatsService`, `DumpUtils`, `BatteryManager`, `BatteryStatsManager` · [13] developer.android.com
`killBackgroundProcesses` · [14] Android source: `AppIdPermissionPolicy` · [15] XDA and Reddit, excerpt · [16][17] developer.android.com, broadcast exceptions; Android 17 changes
[H] `up/halo`: the manifests (internet removed), `PowerWatch.kt`, `QuietHours.kt`, `Comeback.kt`, `Settings.kt`, `HaloLinkProvider.kt`; `packages/home-widget`. `up/deputy`:
`VerbMatcher.kt`, `Policy.kt`, `ProposeTaskActivity.kt`. Also the Store's `src/health.ts` and HomeNet's `HomeWatchWork.kt`.
