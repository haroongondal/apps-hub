import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.join(import.meta.dirname, '../../../..');
const APPS = [
  { module: 'apps/deputy/modules/deputy-agent', receiver: 'expo.modules.deputyagent.android.DeputyWidget', info: 'deputy_widget' },
  { module: 'apps/inflow/modules/inflow-core', receiver: '.android.InflowWidget', info: 'inflow_widget' },
  { module: 'apps/pdf-editor-mobile/modules/nexus-links', receiver: 'expo.modules.nexuslinks.android.NexusWidget', info: 'nexus_widget' },
];
const read = (module: string, rel: string) => fs.readFileSync(path.join(root, module, 'android/src/main', rel), 'utf8');

for (const app of APPS) {
  test(`${app.info}: one cell at the least, no largest size, resizable both ways, never on the lock screen`, () => {
    const xml = read(app.module, `res/xml/${app.info}.xml`);
    assert.match(xml, /android:resizeMode="horizontal\|vertical"/);
    assert.match(xml, /android:minResizeWidth="40dp"/);
    assert.match(xml, /android:minResizeHeight="40dp"/);
    assert.doesNotMatch(xml, /maxResize/);
    assert.match(xml, /android:widgetCategory="home_screen\|not_keyguard"/);
    assert.match(xml, /android:updatePeriodMillis="1800000"/);
  });

  test(`${app.info}: the receiver is not exported and takes only the system's widget update`, () => {
    const manifest = read(app.module, 'AndroidManifest.xml');
    const at = manifest.indexOf(`android:name="${app.receiver}"`);
    assert.ok(at > 0, app.receiver);
    const el = manifest.slice(manifest.lastIndexOf('<receiver', at), manifest.indexOf('</receiver>', at));
    assert.match(el, /android:exported="false"/);
    assert.deepEqual([...el.matchAll(/<action android:name="([^"]+)"/g)].map((m) => m[1]), ['android.appwidget.action.APPWIDGET_UPDATE']);
    assert.match(el, new RegExp(`android:resource="@xml/${app.info}"`));
  });
}
