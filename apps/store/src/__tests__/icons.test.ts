// S1: every app the Store knows shows its own icon. icons.ts holds require() calls, so it is read as text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ANDROID_PACKAGES } from '@apps-hub/store-manifest';

const root = join(import.meta.dirname, '../..');

test('every app has a small bundled icon, and the list shows it with the letter as fallback', () => {
  const src = readFileSync(join(root, 'src/icons.ts'), 'utf8');
  for (const id of Object.keys(ANDROID_PACKAGES).filter((id) => id !== 'notch')) {
    assert.ok(src.includes(`'${id}': require('../assets/icons/${id}.png'),`), id);
    const file = join(root, 'assets/icons', `${id}.png`);
    assert.ok(existsSync(file), file);
    const png = readFileSync(file);
    assert.ok(png.readUInt32BE(16) <= 128 && png.readUInt32BE(20) <= 128, `${id} is larger than 128 px`);
    assert.ok(statSync(file).size < 40_000, `${id} is too heavy`);
  }
  const app = readFileSync(join(root, 'App.tsx'), 'utf8');
  assert.match(app, /leading=\{<AppIcon id=\{item\.id\} name=\{item\.name\} \/>\}/);
  assert.match(app, /if \(!source\) return <Monogram name=\{name\} \/>;/);
});

// The bundled pictures are copies, so each records the launcher icon it was made from: [app folder, sha256 of that icon].
const MADE_FROM: Record<string, [string, string]> = {
  'netlens': ['netlens', '9eba00538049fcca4fca292470ba756e94d610755e478c0a07788a18341a57c0'],
  'open-tunnel': ['open_tunnel_vpn', 'd8a852f142228d9663225fdf6fda906941bfa1531ef8a15bc06878e850170ed0'],
  'pdf-editor': ['pdf-editor-mobile', '8caac55de83800bd8668eae990ed9ffec519a2177934f126a8bf078313f36373'],
  'design-editor': ['design-editor-mobile', 'fde5201c4f25002cc40501aabfca7fde12b4ab3feabc21605420cc51490982c7'],
  'store': ['store', '0f12bc788def972d815fbb8c5151c2cff21332c196a56d5a12252d602e0bbb86'],
  'deputy': ['deputy', 'ab13a0ad454abd88f95ebaadadf88b2277380b8a0b0085de8cf7a39e68e9b001'],
  'strongroom': ['strongroom', 'd5643222917a081bdc4868d6481c6cf56418906c03edb6ef0802676e52ca67a5'],
  'inflow': ['inflow', '73918b65a4eba1fced74b44f8dc07ca6b76bc66415ef7cd43c943803ef033c18'],
  'clipboard': ['clipboard', 'e2208a5d24a3442b84b3a0164d41022f61f5fde0ef45cd2e1a79fd3b8f279e2d'],
  'halo': ['halo', 'da6d3b374956e572276f0f9b2075e70b89e866b4a1cf67b635ea3f8d02741426'],
  'ai-hub': ['ai-hub', '296adce393c56dffb2ab643ed209b6e0e96cc7c8eea1e4140fde287dbc7abcf0'],
};

test('a new launcher icon fails until its bundled copy is made again', () => {
  assert.deepEqual(Object.keys(MADE_FROM).sort(), Object.keys(ANDROID_PACKAGES).filter((id) => id !== 'notch').sort());
  for (const [id, [dir, sha]] of Object.entries(MADE_FROM)) {
    const app = join(root, '..', dir);
    const icon = join(app, (JSON.parse(readFileSync(join(app, 'app.json'), 'utf8')) as { expo: { icon: string } }).expo.icon);
    const redo = `${id}: the icon changed. Copy its icon-128.png (or run: sips -Z 128 <icon> --out apps/store/assets/icons/${id}.png), then update the hash here.`;
    assert.equal(createHash('sha256').update(readFileSync(icon)).digest('hex'), sha, redo);
    const small = join(app, 'assets/icon-128.png');
    if (existsSync(small)) assert.ok(readFileSync(small).equals(readFileSync(join(root, 'assets/icons', `${id}.png`))), redo);
  }
});
