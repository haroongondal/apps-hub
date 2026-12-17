import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANDROID_PACKAGES, DESCRIPTION_MAX, DescriptionSchema } from '@apps-hub/store-manifest';
import { APPS, releaseIdsForDirs } from '../apps.ts';

test('releaseIdsForDirs maps changed package dirs to Store apps only', () => {
  assert.deepEqual(releaseIdsForDirs(['apps/open_tunnel_vpn', 'packages/ui', 'apps/store']), ['open-tunnel', 'store']);
  assert.deepEqual(releaseIdsForDirs(['apps/pdf-editor-mobile']), ['pdf-editor']);
  assert.deepEqual(releaseIdsForDirs(['apps/deputy', 'apps/deputy/modules/deputy-agent']), ['deputy']);
  assert.deepEqual(releaseIdsForDirs(['apps/design-editor-mobile', 'apps/design-editor']), ['design-editor']);
  assert.deepEqual(releaseIdsForDirs(['apps/pdf-editor-desktop', 'apps/netlens/modules/netlens-core']), []);
});

// The table may list apps still on unmerged branches, so a released Store already knows them.
test("the Store's package table covers every releasable app and matches its app.json", () => {
  for (const [id, app] of Object.entries(APPS)) {
    assert.equal(ANDROID_PACKAGES[id as keyof typeof ANDROID_PACKAGES], app.android.packageName, id);
    const appJson = JSON.parse(readFileSync(new URL(`../../../../${app.dir}/app.json`, import.meta.url), 'utf8'));
    assert.equal(app.android.packageName, appJson.expo.android.package, app.dir);
  }
});

// ST3 (Wave 29): each Store app carries one plain line the Store shows under its name.
test('every Store app has a one-line description the manifest accepts as it is', () => {
  const seen = new Set<string>();
  for (const [id, app] of Object.entries(APPS)) {
    const d = app.description;
    assert.equal(DescriptionSchema.parse(d), d, `${id}: already trimmed and valid`);
    assert.ok(d.length <= DESCRIPTION_MAX, id);
    assert.match(d, /^[A-Z][^.!?]*\.$/, `${id}: one sentence, starting with a capital and ending with a full stop`);
    assert.doesNotMatch(d, /\p{Extended_Pictographic}/u, `${id}: no emoji`);
    assert.doesNotMatch(d, /\b(best|ultimate|powerful|seamless(ly)?|amazing|effortless(ly)?|revolutionary|blazing|world-class|easily|simply|free forever)\b/i, `${id}: no marketing words`);
    assert.doesNotMatch(d, /\b(Haroon|Mukhtar|haroongondal)\b|@|https?:|\d{4,}/i, `${id}: no personal details, addresses or numbers`);
    assert.doesNotMatch(d, new RegExp(`^${app.name}\\b`), `${id}: says what it does, not its own name`);
    assert.ok(!seen.has(d), `${id}: its own line`);
    seen.add(d);
  }
});
