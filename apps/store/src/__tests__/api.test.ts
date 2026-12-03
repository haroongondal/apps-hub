import { test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNING_CERT_SHA256, emptyManifest, upsertAndroidRelease } from '@apps-hub/store-manifest';
import { REQUEST_TIMEOUT_MS, fetchManifest, signUrl } from '../api.ts';

const creds = { apiUrl: 'https://store.example/', token: 't' };
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function serve(status: number, body: string): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    return new Response(body, { status });
  }) as typeof fetch;
  return asked;
}

const good = upsertAndroidRelease(emptyManifest(), { id: 'netlens', name: 'HomeNet', changelog: '' }, {
  packageName: 'app.netlens', versionCode: 2, versionName: '2.0.0', minSdk: 24, apkPath: 'apps/netlens/android/2.apk',
  sha256: 'a'.repeat(64), signingCertSha256: SIGNING_CERT_SHA256, sizeBytes: 10,
});

test('reads a good manifest from the one address, trailing slash or not', async () => {
  const asked = serve(200, JSON.stringify(good));
  assert.deepEqual(await fetchManifest(creds), good);
  assert.deepEqual(asked, ['https://store.example/manifest.json']);
});

test('a rejected token and a server error say what happened', async () => {
  serve(401, '');
  await assert.rejects(fetchManifest(creds), /Token rejected/);
  serve(503, '');
  await assert.rejects(fetchManifest(creds), /HTTP 503/);
});

// The owner sees this message on the list screen: a zod issue dump or a JSON parser error is no help there.
test('a list the Store cannot read says so in plain words, with where it broke', async () => {
  const bad = { ...good, apps: [{ ...good.apps[0], android: { ...good.apps[0]!.android, sha256: 'XYZ' } }] };
  serve(200, JSON.stringify(bad));
  await assert.rejects(fetchManifest(creds), (e: Error) => {
    assert.match(e.message, /^The app list from the server could not be read \(at apps\.0\.android\.sha256\)\. Update Store, then try again\.$/);
    return true;
  });
  serve(200, '<html>502 Bad Gateway</html>');
  await assert.rejects(fetchManifest(creds), /^Error: The app list from the server could not be read \(it is not JSON\)\./);
});

test('signUrl returns the link, and refuses an answer without one', async () => {
  serve(200, JSON.stringify({ url: 'https://store.example/f/apps/x.apk?exp=1&sig=s' }));
  assert.equal(await signUrl(creds, 'apps/x.apk'), 'https://store.example/f/apps/x.apk?exp=1&sig=s');
  // A link only counts when it starts with http(s)://, not when one appears later in it (Wave 19 mutation pass).
  const notAtStart = ['file:///data/x.apk?https://store.example/', 'javascript:"https://x"', ' https://store.example/x.apk', 'content://evil/https://x'];
  for (const body of ['{}', '{"url":42}', '{"url":"file:///data/x.apk"}', 'not json', ...notAtStart.map((url) => JSON.stringify({ url }))]) {
    serve(200, body);
    await assert.rejects(signUrl(creds, 'apps/x.apk'), /^Error: The server did not send a download link\. Try again\.$/, body);
  }
  serve(403, '');
  await assert.rejects(signUrl(creds, 'apps/x.apk'), /HTTP 403/);
});

// React Native's fetch never gives up by itself: a server that takes the connection and stays silent must not leave
// Connecting or the update check waiting forever.
test('a server that never answers is given up after the deadline, with a plain message', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const seen: (AbortSignal | undefined)[] = [];
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      seen.push(init?.signal ?? undefined);
      return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    }) as typeof fetch;
    for (const ask of [() => fetchManifest(creds), () => signUrl(creds, 'apps/x.apk')]) {
      const pending = ask();
      mock.timers.tick(REQUEST_TIMEOUT_MS - 1);
      assert.equal(seen.at(-1)?.aborted, false);
      mock.timers.tick(1);
      await assert.rejects(pending, /^Error: The server did not answer\. Check the connection and try again\.$/);
    }
    assert.equal(seen.length, 2);
  } finally {
    mock.timers.reset();
  }
});

test('a request that fails for another reason keeps its own error', async () => {
  globalThis.fetch = (async () => {
    throw new TypeError('Network request failed');
  }) as typeof fetch;
  await assert.rejects(fetchManifest(creds), /^TypeError: Network request failed$/);
});

// ST3 (Wave 29): the manifest may carry a one-line description per app; one written before that still reads.
test('a manifest with or without descriptions reads, and a bad description is refused like any bad field', async () => {
  const described = upsertAndroidRelease(good, { id: 'netlens', name: 'HomeNet', changelog: '', description: 'Shows what is on your Wi-Fi network.' }, {
    ...good.apps[0].android!, versionCode: 3,
  });
  serve(200, JSON.stringify(described));
  assert.equal((await fetchManifest(creds)).apps[0].description, 'Shows what is on your Wi-Fi network.');
  serve(200, JSON.stringify(good));
  assert.equal('description' in (await fetchManifest(creds)).apps[0], false);
  serve(200, JSON.stringify({ ...described, apps: [{ ...described.apps[0], description: 'Two\nlines' }] }));
  await assert.rejects(fetchManifest(creds), /could not be read \(at apps\.0\.description\)/);
});
