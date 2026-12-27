// HomeNet's UX audit H1 to H3 (docs/handoffs/ux-audit.md): the buttons that lead from one tab to the next. The rules
// themselves (listNameFor, isLikelyPhone) are tested in packages/core.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', '..', '..', ...p), 'utf8');
const app = read('App.tsx');
const scanner = read('src', 'screens', 'ScannerScreen.tsx');
const checks = read('src', 'screens', 'DiagnosticsScreen.tsx');
const router = read('src', 'screens', 'RouterScreen.tsx');
const home = read('src', 'screens', 'HomeScreen.tsx');

test('H1: device rows use the guess, keep the address in the subtitle and offer Name it', () => {
  assert.match(scanner, /const \{ name, named \} = listNameFor\(item, gatewayIp\);/);
  assert.match(scanner, /\{!named \? \(\s*<Button\s+label="Name it"/);
  assert.match(scanner, /item\.openPortsCsv \? `\$\{item\.lastIp\}:\$\{item\.openPortsCsv\}` : item\.lastIp/);
});

test('H2: a dead router-to-internet hop leads to the Router tab\'s Deputy card, on Android only', () => {
  assert.match(checks, /Platform\.OS === 'android' && onRestartRouter \? \(\s*<Button\s+label="Restart the router"/);
  assert.match(app, /<DiagnosticsScreen onRestartRouter=\{\(\) => \{ goTo\('router'\); setRouterAt\('deputy'\); \}\} \/>/);
  assert.match(app, /<RouterScreen at=\{routerAt\} onAt=\{\(\) => setRouterAt\(null\)\} \/>/);
  assert.match(router, /<View onLayout=\{\(e\) => setDeputyY\(e\.nativeEvent\.layout\.y\)\}>\s*<DeputyRestartCard \/>/);
  assert.match(router, /phase !== 'finding' && Platform\.OS === 'android'/);
});

test('H3: with nobody tagged, Tag a phone opens Devices filtered to likely phones', () => {
  assert.match(home, /<Button label="Tag a phone"/);
  assert.match(app, /onTagPhone=\{\(\) => \{ goTo\('scanner'\); setDevicesFilter\('phones'\); \}\}/);
  assert.match(scanner, /if \(filter === 'phones'\) return devices\.filter\(\(row\) => isLikelyPhone\(row\)\);/);
  assert.match(scanner, /\{ key: 'phones', label: 'Phones' \}/);
  // A tab tap starts plain again.
  assert.match(app, /<TabBar tabs=\{TABS\} value=\{activeTab\} onChange=\{goTo\} \/>/);
});

// W25 review nit: the filter was read only on mount, so with Devices already on Phones the new-device notification
// (netlens://devices) asked for 'all' and the screen stayed on Phones, hiding the new device.
test('every request for a Devices filter reaches the open screen, even one equal to the last request', () => {
  assert.match(app, /setDevicesFilterState\(\(s\) => \(\{ filter, seq: s\.seq \+ 1 \}\)\)/);
  assert.match(app, /if \(url\.startsWith\('netlens:\/\/devices'\)\) \{\s+setDevicesFilter\('all'\);/);
  assert.match(app, /<ScannerScreen startFilter=\{devicesFilter\.filter\} filterSeq=\{devicesFilter\.seq\} \/>/);
  assert.match(scanner, /useEffect\(\(\) => setFilter\(startFilter\), \[startFilter, filterSeq\]\);/);
});
