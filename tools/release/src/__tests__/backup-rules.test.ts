import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { APPS } from '../apps.ts';

// allowBackup="false" stops cloud backup but not Android 12+ phone-to-phone transfer, so every Store app also
// points at data extraction rules that exclude every data domain (including direct-boot storage). The rules live only
// in the committed prebuild; a re-run `expo prebuild` would drop them, and this test catches that.
const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];

test('every releasable Android app excludes all its data from backup and device transfer', () => {
  for (const [id, app] of Object.entries(APPS)) {
    const main = new URL(`../../../../${app.dir}/android/app/src/main/`, import.meta.url);
    if (!existsSync(new URL('AndroidManifest.xml', main))) continue;
    const manifest = readFileSync(new URL('AndroidManifest.xml', main), 'utf8');
    assert.match(manifest, /android:allowBackup="false"/, `${id}: allowBackup`);
    assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/, `${id}: dataExtractionRules`);
    const rules = readFileSync(new URL('res/xml/data_extraction_rules.xml', main), 'utf8');
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = rules.match(new RegExp(`<${section}>([\\s\\S]*?)</${section}>`))?.[1];
      assert.ok(body, `${id}: <${section}> is missing`);
      for (const domain of DOMAINS) {
        assert.match(body, new RegExp(`<exclude domain="${domain}" path="\\." />`), `${id}: ${section} doesn't exclude ${domain}`);
      }
    }
  }
});
