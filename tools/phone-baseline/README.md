# Phone baseline

Measures every installed Store app (package names starting `com.haroon`) on a phone you plug in: cold start, battery use and jank. It prints a table and saves a dated JSON file. It never installs, uninstalls, clears data or changes a setting.

It is not part of `pnpm test` (there is no `package.json`, so the workspace and lockfile are untouched). Run its parser tests with:

```bash
node --test tools/phone-baseline/parse.test.ts
```

## Before you run it

1. Claim the phone so no other session drives it while the numbers are taken:
   `coord claim device:<serial>` (find the serial with `adb devices`). The script does not call coord; it refuses to run until you pass `--i-claimed-device` and prints this reminder if you do not.
2. Unplug the charger. Battery numbers while charging mean little; the script warns.
3. Leave the phone alone for the window, or use it the way you want measured (see below).

## Run

```bash
node tools/phone-baseline/run.ts --serial <serial> --i-claimed-device [--window-minutes 30] [--packages com.haroon.inflow,com.haroon.halo] [--out <dir>]
```

Release the claim when it ends.

## What it measures

- **Cold start:** for each app, `am force-stop`, then `am start -W` on its launcher screen, 3 times; the median `TotalTime` in milliseconds. Runs that are not a cold start are dropped.
- **Battery:** after the cold starts it runs `dumpsys batterystats --reset`, waits the window, then reads `dumpsys batterystats --charged` and reports milliamp-hours per app (matched by uid). Use a long window (an hour or overnight) for a real number. Per-app mAh is the system's estimate, not a meter.
- **Jank:** `dumpsys gfxinfo <pkg> reset` at the start of the window and a read at the end: frames, janky share and the 90th and 99th percentile frame times. An app nobody touched during the window has no frames and shows dashes. Use the apps during the window to measure them.

The JSON goes to `tools/phone-baseline/results/baseline-<date>-<serial>.json` (git-ignored) unless you pass `--out`. Compare two files by hand; there is no pass or fail yet.

## Files

- `run.ts`: the command. `adb.ts`: the only adb access, with a fixed list of allowed commands. `parse.ts`: pure parsers and the table. `fixtures/`: sample adb output the tests read.
