// Wave 16 fuzz: Sieve's backup v2 import. Mutated files never throw; a file that reads gives settings each validator would keep
// as they are (so a hostile file can only give settings the options page could have saved).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, hasUnsafeText, mutateJson, mutateText } from '../../../app-link-contract/src/__tests__/fuzz.ts';
import { makeBackup, readBackup } from '../backup.ts';
import { validateDownloadSettings } from '../dl-settings.ts';
import { validateSettings } from '../settings.ts';
import { validateYouTube } from '../youtube-settings.ts';

const settings = validateSettings({
  enabled: true,
  blocking: { paused: false, lists: { ai: true, ads: true }, allowlist: [{ kind: 'site', host: 'example.com' }, { kind: 'site', host: 'مثال.pk' }], myFilters: '||tracker.test^\nexample.com##.ad\n' },
});
const youtube = validateYouTube({ speed: { setDefault: true, default: 1.5 }, tidy: { hideShorts: true }, theme: { css: 'a{color:red}' } });
const downloads = validateDownloadSettings({ parts: 4, speedLimit: { on: true, kbPerSecond: 500 } });
const GOOD = JSON.stringify(makeBackup(settings, youtube, downloads, new Date('2026-11-08T10:00:00Z')));
const V1 = JSON.stringify({ app: 'sieve', version: 1, exportedAt: '2026-01-01T00:00:00Z', settings, youtube });

test('readBackup never throws, and what it reads is already valid settings', () => {
  let read = 0;
  cases(16_401, 3000, (r) => {
    const base = r.chance(0.8) ? GOOD : V1;
    const text = r.chance(0.6) ? JSON.stringify(mutateJson(r, mutateJson(r, JSON.parse(base)))) : mutateText(r, base, V1);
    const got = readBackup(text);
    if (!got.ok) {
      assert.ok(got.reason.length > 0 && !hasUnsafeText(got.reason));
      return;
    }
    read++;
    assert.deepEqual(validateSettings(JSON.parse(JSON.stringify(got.settings))), got.settings);
    assert.deepEqual(validateYouTube(JSON.parse(JSON.stringify(got.youtube))), got.youtube);
    if (got.downloads !== null) assert.deepEqual(validateDownloadSettings(JSON.parse(JSON.stringify(got.downloads))), got.downloads);
  });
  assert.ok(read > 500, `only ${read} files were read: the fuzz must also reach the good path`);
});
