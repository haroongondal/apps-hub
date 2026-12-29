// links-map.ts says who serves, reads and starts each link. links-map.test.ts ties it to the contract declarations;
// this file ties it to the apps' own source, so a reader or starter added to (or dropped from) an app without the
// table changing fails here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { HEALTH_AUTHORITIES } from '@apps-hub/app-link-contract';
import { ACTION_LINKS, SHARE_LINKS } from '../links-map.ts';

const repo = path.resolve(import.meta.dirname, '../../../..');
const APPS: Record<string, string> = {
  netlens: 'netlens', 'open-tunnel': 'open_tunnel_vpn', deputy: 'deputy', strongroom: 'strongroom', inflow: 'inflow', 'pdf-editor': 'pdf-editor-mobile',
  clipboard: 'clipboard', halo: 'halo', 'design-editor': 'design-editor-mobile', 'ai-hub': 'ai-hub', store: 'store',
};
const SKIP = new Set(['node_modules', 'build', '.gradle', '.cxx', 'ios', '__tests__', 'test', 'androidTest', '.expo', 'dist', 'applink']);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(kt|ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts') && e.name !== 'links-map.ts') out.push(full);
  }
  return out;
}
const cache = new Map<string, string>();
const code = (id: string) => {
  if (!cache.has(id)) cache.set(id, walk(path.join(repo, 'apps', APPS[id])).map((f) => fs.readFileSync(f, 'utf8')).join('\n'));
  return cache.get(id)!;
};
const AUTHORITY_OWNER = Object.fromEntries(Object.entries(HEALTH_AUTHORITIES).map(([id, a]) => [a, id]));
const LINK_AUTHORITY = /com\.haroon\.[a-z]+\.applink\b|com\.haroon\.inflow\.autopilot\b/g;
const names = (s: string) => new RegExp(`["/]${s}(["/]|$)`, 'm');

const SHARES = SHARE_LINKS.filter((l) => !(l.path === 'health' && l.readers.length === 1 && l.readers[0] === 'store'));

test('every share the table lists is served by its provider app: the path is in its code', () => {
  for (const l of SHARES) {
    assert.equal(AUTHORITY_OWNER[l.authority], l.provider, `${l.authority} belongs to ${AUTHORITY_OWNER[l.authority]}, the table says ${l.provider}`);
    assert.match(code(l.provider), names(l.path), `${l.provider} never names the path ${l.path}`);
  }
});

test('every reader the table lists names the share in its code', () => {
  for (const l of SHARES) {
    for (const r of l.readers) {
      assert.ok(code(r).includes(l.authority), `${r} is listed as reading ${l.authority}/${l.path} but never names the authority`);
      assert.match(code(r), names(l.path), `${r} is listed as reading ${l.authority}/${l.path} but never names the path`);
    }
  }
});

test('every app that names a sibling authority in its code is a listed reader of a share there', () => {
  for (const id of Object.keys(APPS)) {
    for (const authority of new Set([...code(id).matchAll(LINK_AUTHORITY)].map((m) => m[0]))) {
      if (AUTHORITY_OWNER[authority] === id) continue;
      assert.ok(SHARES.some((l) => l.authority === authority && l.readers.includes(id)), `${id} reads ${authority}, which links-map.ts does not list it as reading`);
    }
  }
});

test('the starters of each action and of the ping are exactly the apps whose code names it', () => {
  for (const a of ACTION_LINKS) {
    // Jarvis's button goes through ai-hub-client's jarvisLink, which names the action for every app.
    const starts = (id: string) => (a.name === 'OPEN_JARVIS' ? /\bjarvisLink\b/.test(code(id)) : code(id).includes(a.key));
    const named = Object.keys(APPS).filter((id) => id !== a.target && starts(id));
    assert.deepEqual(named.sort(), [...a.starters].sort(), a.key);
    assert.ok(code(a.target).includes(a.key), `${a.target} never names ${a.key}`);
  }
});
