// Wave 26 (ux-audit A1 to A3): the Links status lines, Restart Halo and the Home row hints.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parseLinkStatus, type SourceStatus } from '../../modules/halo-engine/src/linkStatus.ts';
import { DEFAULT_SETTINGS } from '../../modules/halo-engine/src/settings.ts';
import { groupLines, hhmm, linkLine, SOURCES } from '../linkLines.ts';
import { rowHints, statusLine } from '../homeStatus.ts';

const at = new Date(2026, 11, 3, 10, 42).getTime();
const src = (f: string) => fs.readFileSync(join(import.meta.dirname, '..', f), 'utf8');
const s = (id: SourceStatus['id'], reach: SourceStatus['reach'], count = 0, alert = false, hiddenPrivate = false): SourceStatus => ({ id, reach, count, alert, hiddenPrivate });

test('A1: the bridge value is checked; anything unexpected reads as not read yet, never as data', () => {
  assert.deepEqual(parseLinkStatus(null), { readAt: null, sources: [] });
  const ok = parseLinkStatus({ readAt: at, sources: [{ id: 'inflow_waiting', reach: 'answered', count: 3, alert: false }] });
  assert.deepEqual(ok, { readAt: at, sources: [s('inflow_waiting', 'answered', 3)] });
  const bad = parseLinkStatus({
    readAt: 'x',
    sources: [
      { id: 'evil', reach: 'answered', count: 1 },
      { id: 'deputy_waiting', reach: 'maybe', count: -2, alert: 'yes' },
      { id: 'deputy_waiting', reach: 'answered', count: 9 },
      { id: 'inflow_briefing', reach: 'answered', count: 2.5, text: 'Secret line' },
    ],
  });
  assert.equal(bad.readAt, null);
  assert.deepEqual(bad.sources, [s('deputy_waiting', null, 0), s('inflow_briefing', 'answered', 0)]);
  assert.ok(!JSON.stringify(bad).includes('Secret'), 'only ids, reach, counts and the flag are kept');
});

test('A1: each state has a line that says what Halo found and, when nothing arrives, what to turn on', () => {
  assert.equal(hhmm(at), '10:42');
  assert.equal(linkLine(s('inflow_waiting', 'answered', 3), at).text, '3 waiting from Inflow, read 10:42.');
  assert.equal(linkLine(s('inflow_waiting', 'answered', 3), at).open, null, 'data arrives: nothing to fix');
  const none = linkLine(s('inflow_briefing', 'answered', 0), at);
  assert.equal(none.text, 'No briefing from Inflow yet, read 10:42. If you expect something, check that Show my morning briefing in Halo is on in Inflow.');
  assert.deepEqual([none.open, none.openLabel], ['inflow', 'Open Inflow']);
  assert.equal(linkLine(s('deputy_waiting', 'answered', 0), at).text, 'Nothing waiting from Deputy, read 10:42. If you expect something, check that Share what is waiting with my other Haroon apps is on in Deputy.');
  assert.equal(linkLine(s('inflow_waiting', 'answered', 0), at).text, 'Nothing waiting from Inflow, read 10:42. Inflow suggests things only while Use AI is on in its Settings.');
  assert.equal(linkLine(s('tunnelwall_shield', 'answered', 0), at).text, 'Shields is off in TunnelWall, read 10:42. Turn on Shields in TunnelWall.');
  assert.equal(linkLine(s('tunnelwall_shield', 'answered', 1), at).text, 'Shields is on in TunnelWall, read 10:42.');
  assert.equal(linkLine(s('tunnelwall_shield', 'answered', 1, true), at).text, 'TunnelWall sees a network you do not trust, read 10:42.');
  assert.equal(linkLine(s('homenet_devices', 'answered', 1), at).text, '1 new device from HomeNet, read 10:42.');
  assert.equal(linkLine(s('homenet_devices', 'answered', 2), at).text, '2 new devices from HomeNet, read 10:42.');
  const quiet = linkLine(s('homenet_devices', 'no_answer'), at);
  assert.equal(quiet.text, 'HomeNet did not answer at 10:42. In HomeNet, check that Share with my other Haroon apps is on.');
  assert.equal(quiet.open, 'homenet');
  const gone = linkLine(s('deputy_waiting', 'not_installed'), at);
  assert.deepEqual([gone.text, gone.open], ['Deputy is not installed from your Store.', null]);
  assert.deepEqual([linkLine(s('deputy_waiting', null), at).text, linkLine(s('deputy_waiting', 'answered', 2), null).text], ['Halo has not read Deputy yet.', 'Halo has not read Deputy yet.']);
});

test('review 3: a briefing of private lines only names Halo\'s own switch, with no Open Inflow', () => {
  const hidden = linkLine(s('inflow_briefing', 'answered', 0, false, true), at);
  assert.equal(hidden.text, 'Only private lines arrived, read 10:42. Turn on Show private briefing lines in the preview to see them.');
  assert.deepEqual([hidden.open, hidden.openLabel], [null, null]);
  assert.doesNotMatch(hidden.text, /\d+ (private )?lines?/, 'never a number of private lines');
  assert.ok(src('LinksScreen.tsx').includes('title="Show private briefing lines in the preview"'), 'the switch named is Halo\'s own, word for word');
  // With some shown lines the count line wins; the flag only changes the empty case.
  assert.equal(linkLine(s('inflow_briefing', 'answered', 2, false, true), at).text, '2 briefing lines from Inflow, read 10:42.');
  assert.equal(parseLinkStatus({ readAt: at, sources: [{ id: 'inflow_briefing', reach: 'answered', count: 0, alert: false, hiddenPrivate: true }] }).sources[0].hiddenPrivate, true);
  assert.equal(parseLinkStatus({ readAt: at, sources: [{ id: 'inflow_briefing', reach: 'answered', count: 0, hiddenPrivate: 'yes' }] }).sources[0].hiddenPrivate, false);
});

test('A1: the switch names quoted are the other apps\' own words', () => {
  const here = (app: string, f: string) => fs.readFileSync(join(import.meta.dirname, '../../..', app, f), 'utf8');
  assert.ok(here('inflow', 'src/SettingsScreen.tsx').includes(`"${SOURCES.inflow_briefing.needs}"`));
  assert.ok(here('deputy', 'src/SettingsScreen.tsx').includes(`'${SOURCES.deputy_waiting.needs}'`));
  assert.ok(here('netlens', 'src/components/BackgroundChecks.tsx').includes(`"${SOURCES.homenet_devices.needs}"`));
  assert.ok(here('open_tunnel_vpn', 'src/ui/settings-sheet.tsx').includes(`"${SOURCES.tunnelwall_shield.needs}"`));
});

test('A1: each group shows only the sources its switches read, in order', () => {
  const status = { readAt: at, sources: [s('deputy_waiting', 'answered', 1), s('inflow_waiting', 'answered', 2), s('inflow_briefing', 'answered', 0)] };
  assert.deepEqual(groupLines(status, 'waiting').map((l) => l.id), ['inflow_waiting', 'deputy_waiting']);
  assert.deepEqual(groupLines(status, 'safety'), []);
  assert.deepEqual(groupLines(status, 'briefing').map((l) => l.id), ['inflow_briefing']);
});

test('A1: the Links screen only reads Halo\'s status and opens an app only on a tap, through the native check', () => {
  const links = src('LinksScreen.tsx');
  assert.match(links, /if \(!HaloEngine\.openSibling\(l\.open!\)\) onMissing\(SOURCES\[l\.id\]\.name\);/);
  assert.equal(links.match(/openSibling\(/g)?.length, 1);
  assert.doesNotMatch(links, /waitingTitles|briefingLines|snapshot|\.lines\b/, 'no other app\'s text reaches this screen');
  const engine = fs.readFileSync(join(import.meta.dirname, '../../modules/halo-engine/src/index.ts'), 'utf8');
  assert.match(engine, /linkStatus: \(\) => parseLinkStatus\(native\.linkStatus\(\)\),/);
  assert.match(engine, /openSibling: \(app\) => native\.openSibling\(app\) === true,/);
});

test('A2: a stopped Halo offers Restart Halo, which only starts it (no stop before the service is in the foreground)', () => {
  const st = { running: false, audio: 'idle' as const, playingApp: null };
  assert.deepEqual(statusLine(st, true, true), { text: 'Halo is not running.', restart: true });
  assert.equal(statusLine(st, false, true).restart, false, 'lights off: nothing to restart');
  assert.equal(statusLine(st, true, false).restart, false, 'setup first');
  assert.deepEqual(statusLine({ ...st, running: true, audio: 'ok' }, true, true), { text: 'Music is playing.', restart: false });
  assert.doesNotMatch(statusLine(st, true, true).text, /off and on/);
  const home = src('HomeScreen.tsx');
  const restart = home.slice(home.indexOf('const restart = () => {'), home.indexOf('};', home.indexOf('const restart = () => {')));
  assert.match(restart, /HaloEngine\.start\(\);/);
  assert.doesNotMatch(restart, /HaloEngine\.stop\(/, 'review 2: stop before start risks the startForeground crash');
  assert.match(home, /line\.restart \? <Button label="Restart Halo"/);
});

test('A3: each Home row says what its screen holds now', () => {
  const d = DEFAULT_SETTINGS;
  assert.deepEqual(rowHints(d), { edges: 'Fitted to your screen by itself', rules: 'Hidden during full screen, calls and battery saver', links: 'All off', battery: 'Off' });
  const r = rowHints({ ...d, edges: { ...d.edges, auto: false }, rules: { ...d.rules, apps: ['a', 'b', 'c'], fullscreen: false, calls: false, batterySaver: false }, links: { ...d.links, briefing: true, bubble: true } });
  assert.deepEqual(r, { edges: 'Corners set by you', rules: 'Hidden in 3 apps', links: '2 links on', battery: 'Off' });
  const on = { ...d.battery, enabled: true, unplugAt: 85 };
  assert.equal(rowHints({ ...d, battery: on }).battery, 'Unplug alarm at 85%');
  assert.equal(rowHints({ ...d, battery: { ...on, unplugOn: false } }).battery, 'On');
  assert.equal(rowHints({ ...d, rules: { ...d.rules, fullscreen: false, calls: false, batterySaver: false } }).rules, 'Never hidden');
  assert.equal(rowHints({ ...d, rules: { ...d.rules, calls: false, batterySaver: false, apps: ['x'] } }).rules, 'Hidden during full screen, hidden in 1 app');
});
