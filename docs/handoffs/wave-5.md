# Wave 5: handoff

Wave 5 builds the last two ideas from `docs/ideas/round-3.md` that need no owner decision. Both were left out of Wave 4 only because Inflow and Deputy were busy then. The branch is `wave-5`, cut from `wave-4` at 569b3e24. Nothing is built yet: the 2026-12-02 session stopped at its context limit right after writing this brief.

## Scope

| Item | Apps | What |
|---|---|---|
| I11 "This Wi-Fi isn't trusted" before Pay | Inflow, Deputy (+ manifests) | Two places show one plain line: Inflow's Pay with Deputy button, and Deputy's confirmation gate for a payment. The line shows while TunnelWall's `shield` share says `on=1` and `untrusted_now=1`. It only informs and never blocks. |
| I12 Receipt round trip | Nexus, Inflow, app-link-contract, Store links map | After Nexus's confirmed "Match to Inflow", a new screen-first Inflow action `LINK_RECEIPT` asks the owner, then saves a link. The transaction then shows "Receipt in Nexus" and opens the receipt in Nexus. Inflow needs a schema bump. |

## Rulings

- **I11 reader rules:**
  - Read `shield` only through `AppLinkTarget.trustedProvider`, with a 2 s deadline, and validate the row.
  - Any refusal, missing provider, timeout or bad row means no line. It must never block or delay Pay or the gate.
  - Read only while the screen is shown, never in the background.
  - Add `<queries><package>com.haroon.opentunnel</package>` to both apps.
  - TunnelWall's provider must allow Inflow and Deputy as readers. Today it may serve only Halo, so check `packages/open-tunnel-core/src/shield-share.ts` and the TunnelWall provider.
  - Store `links-map.ts` gains the readers.
- **I11 in Deputy:** the line is outside the model's prompt. It is UI on the gate only, and the gate's decision logic is unchanged.
- **I12 action rules:**
  - `LINK_RECEIPT` is declared with `defineAction` in `packages/app-link-contract`, with fixture cases, like ADD_MEDICINE.
  - Inflow's activity checks `AppLinkActivityCaller` first, then the fingerprint, then shows a screen. It saves only on a tap.
  - It carries only an opaque Nexus item id and the matched transaction id. No amount and no shop text.
  - Nexus starts it only from its receipt screen, with `startActivityForResult` after `trustedActivity`.
  - "Receipt in Nexus" opens Nexus through an explicit intent after `trustedActivity`. If Nexus is gone, the row says so and offers removing the link.
  - The link coexists with Inflow's own screenshot receipts; both can show.
- **Schema:** the Inflow schema bump updates `tools/release/src/schemas.ts` and its migration tests.
- **Limits, same as Waves 1-4:**
  - No Android SDK here, and Google Maven is blocked.
  - Pure Kotlin goes through the JVM harness at `/home/user/jvmcheck/run.sh`; rebuild it if the container is new.
  - TS tests run normally.
  - Gates run in the worktree.
  - Commits are authored by the owner, with no Claude lines.
  - No push, release or phone.

## Works with the other apps

- **Gives:**
  - Inflow: a receipt link per transaction.
  - Deputy: nothing new.
- **Uses:**
  - TunnelWall's `shield` share.
  - Nexus's receipt items.
- **Channel:** I11 and I12 both use the existing AUTOPILOT channel.
- **Privacy:**
  - No Wi-Fi name or address crosses.
  - No amounts cross in `LINK_RECEIPT`.
  - Nothing starts without the owner's tap.
  - The lock screen is unchanged.

## Plan

Two agents in worktrees `/home/user/apps-hub-wt/w5-<name>` on branches `w5/<name>`, merged `--no-ff` into `wave-5`:
- **i11:** Inflow + Deputy + TunnelWall provider readers.
- **i12:** contract + Inflow + Nexus + Store.

Both touch Inflow (different files: the Pay row versus a new activity and schema). Run them in sequence, or give i12 the Inflow manifest and schema and i11 only the Pay UI.

Then:
1. Security review (opus) of both.
2. Fixes.
3. JVM harness on inflow-core, deputy-agent, open-tunnel-native and nexus-links.
4. `pnpm -r --no-bail test`, `pnpm typecheck` and `node --test tools/release/src/__tests__/*.test.ts`.
5. Docs pass: AGENTS.md, a phone-checks "Wave 5 (NOT RUN)" section, and the app handoffs.
6. Bundle.

## Still needs the owner (not in Wave 5)

- F12: scanning a 2FA QR code from a picture (Strongroom DESIGN §15.4).
- The Autonomous Browsing AI provider.
- Halo tiles and launcher shortcuts: a HyperOS phone check first.
- Whether to drop HomeNet's salted network ID from the export.
