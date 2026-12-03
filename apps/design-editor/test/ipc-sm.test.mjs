// Seeded state machine of the Mac app's file and key IPC (main.js with Electron faked, stubs/), driven by a page that may
// be hostile: it saves to paths it chose and paths it did not, as designs and as images (one file or one per page),
// opens designs, writes and reads the autosave with any path in it, keeps an unreadable session aside, and adds, lists
// and removes AI keys. The owner picks or cancels in each dialog and answers Replace or Cancel.
// After every call: nothing outside userData changes unless the owner picked that path in a dialog (in this call, or a
// design they opened or saved before) or it is a per-page file next to a path picked in this call, and a per-page file
// that existed is replaced only after Replace; the autosave on disk never names a path the owner did not pick; the keys
// file is sealed and the page never sees a key, only its label.
import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

register('./stubs/hooks.mjs', import.meta.url);
const { fake, dialog } = await import('./stubs/electron.mjs');
await import('../main.js');
await new Promise(r => setImmediate(r)); // app.whenReady

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Every regular file under dir with its content, so a change of any byte shows.
function snapshot(dir) {
  const out = new Map();
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.set(p, fs.readFileSync(p, 'latin1'));
    }
  };
  walk(dir);
  return out;
}

async function play(seed) {
  const rnd = mulberry32(seed);
  const int = n => Math.floor(rnd() * n);
  const pick = list => list[int(list.length)];
  const trace = [];
  const fail = what => assert.fail(`seed ${seed}: ${what}\n  ${trace.slice(-12).join('\n  ')}`);

  const disk = fs.mkdtempSync(path.join(os.tmpdir(), 'de-sm-'));
  fs.mkdirSync(path.join(disk, 'Documents'));
  const names = ['a.json', 'b.json', 'poster.png', 'poster.svg', 'deck.pdf', 'pages.png', 'notes', 'c.jpg'];
  const anywhere = () => path.join(disk, 'Documents', pick(names));
  for (let i = 0; i < 4; i++) fs.writeFileSync(anywhere(), `old ${i}`);
  fs.writeFileSync(path.join(disk, 'Documents', 'pages-1.png'), 'old page');
  fake.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'de-sm-data-'));
  const picked = new Set(); // what the owner picked in an open dialog, or saved as a design (the grants the app may keep)
  const keys = [];

  for (let step = 0; step < 60; step++) {
    const before = snapshot(disk);
    const chosen = new Set(); // picked in a dialog during this call
    let confirmed = false;
    fake.saveDialog = async () => {
      if (int(5) === 0) return { canceled: true };
      const p = anywhere();
      chosen.add(p);
      return { canceled: false, filePath: p };
    };
    fake.openDialog = async () => {
      const existing = [...snapshot(disk).keys()].filter(p => p.endsWith('.json'));
      if (int(5) === 0 || existing.length === 0) return { canceled: true, filePaths: [] };
      const p = pick(existing);
      chosen.add(p);
      return { canceled: false, filePaths: [p] };
    };
    dialog.showMessageBox = async () => {
      confirmed = int(2) === 0;
      return { response: confirmed ? 0 : 1 };
    };

    const kind = int(9);
    let result;
    try {
      switch (kind) {
        case 0: case 1: { // save-file
          const ext = pick(['json', 'png', 'svg', 'pdf', 'jpg', 'exe']);
          const filePath = pick([undefined, undefined, anywhere(), [...picked][int(picked.size)]]);
          const data = int(3) === 0 ? ['p1', 'p2', 'p3'].slice(0, 1 + int(3)) : `data ${step}`;
          trace.push(`save-file ext=${ext} path=${filePath && path.basename(filePath)} pages=${Array.isArray(data) ? data.length : 0}`);
          result = await fake.invoke('save-file', { name: 'x', ext, data, filePath });
          if (result && ext === 'json' && !filePath) picked.add(result);
          break;
        }
        case 2:
          trace.push('open-design');
          result = await fake.invoke('open-design');
          if (result) picked.add(result.filePath);
          break;
        case 3: { // the page writes the autosave, with any path in it
          const filePath = pick([null, anywhere(), [...picked][int(picked.size)]]);
          trace.push(`autosave-write path=${filePath && path.basename(filePath)}`);
          await fake.invoke('autosave-write', { doc: { pages: [] }, filePath });
          const saved = JSON.parse(fs.readFileSync(path.join(fake.userData, 'autosave.json'), 'utf8'));
          if (saved.filePath && !picked.has(saved.filePath)) fail(`the autosave names ${saved.filePath}, which the owner never picked`);
          break;
        }
        case 4:
          trace.push('autosave-read');
          await fake.invoke('autosave-read');
          break;
        case 5:
          trace.push('autosave-keep');
          await fake.invoke('autosave-keep').catch(() => null);
          break;
        case 6: { // add a key
          const key = pick(['gsk_' + 'k'.repeat(20) + int(10000), 'AIza' + 'z'.repeat(20) + int(10000), 'sk-nope', '  ', 42]);
          trace.push('ai-set-key');
          const r = await fake.invoke('ai-set-key', key);
          if (r.ok) keys.push(String(key).trim());
          break;
        }
        case 7:
          trace.push('ai-remove-key');
          await fake.invoke('ai-remove-key', pick([0, 1, 2, -1, 'x', 99]));
          break;
        default: {
          trace.push('ai-keys');
          const labels = await fake.invoke('ai-keys');
          for (const l of labels) for (const k of keys) if (l.includes(k)) fail('the page saw a whole key');
          if (labels.some(l => !/^(Groq|Gemini) key ending .{4}$/.test(l))) fail(`a label that is not a label: ${labels}`);
        }
      }
    } catch (e) {
      if (e instanceof assert.AssertionError) throw e;
      trace.push(`  refused: ${e.message}`);
    }

    // What changed on disk outside userData.
    const after = snapshot(disk);
    for (const [p, content] of after) {
      if (before.get(p) === content) continue;
      if (chosen.has(p) || picked.has(p)) continue;
      const sibling = [...chosen].some(c => p.startsWith(c.replace(/(\.\w+)?$/, '-')) && path.dirname(p) === path.dirname(c));
      if (!sibling) fail(`${p} changed, but the owner never picked it`);
      if (before.has(p) && !confirmed) fail(`${p} existed and was replaced without Replace`);
    }
    // The keys file is sealed.
    const sealed = path.join(fake.userData, 'ai-keys.bin');
    if (fs.existsSync(sealed) && !fs.readFileSync(sealed, 'utf8').startsWith('enc:')) fail('the keys file is not sealed');
    // Grants only grow from the owner's picks.
    const besidePick = p => [...chosen].some(c => p.startsWith(c.replace(/(\.\w+)?$/, '-')) && path.dirname(p) === path.dirname(c));
    if (result && typeof result === 'string' && !chosen.has(result) && !picked.has(result) && !besidePick(result)) fail(`saved to ${result}, which the owner never picked`);
  }
  fs.rmSync(disk, { recursive: true, force: true });
  fs.rmSync(fake.userData, { recursive: true, force: true });
}

test('the page writes only where the owner picked, replaces only on Replace, and never sees a key', async () => {
  for (let seed = 1; seed <= 150; seed++) await play(seed);
});
