/** Public IP tests (node --test): an address read on the old route never comes back after the tunnel changed. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { fetchPublicIp, forgetPublicIp } from '../public-ip.ts';

const realFetch = globalThis.fetch;

function stubFetch(answers: string[]) {
  const calls: Array<() => void> = [];
  globalThis.fetch = (async () => {
    const text = answers[calls.length];
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    calls.push(release);
    await ready;
    return new Response(text, { status: 200 });
  }) as typeof fetch;
  return calls;
}

test.afterEach(() => {
  globalThis.fetch = realFetch;
  forgetPublicIp();
});

test('a check that started before connecting does not fill the cache for the tunnel', async () => {
  forgetPublicIp();
  const calls = stubFetch(['203.0.113.7', '198.51.100.9']);
  const direct = fetchPublicIp(new AbortController().signal);
  await new Promise((r) => setTimeout(r, 0));
  forgetPublicIp(); // the tunnel connected while the direct check was on its way
  calls[0]();
  assert.equal(await direct, '203.0.113.7');
  // The next tap must ask again, not answer the direct address from the cache under "via the tunnel".
  const viaTunnel = fetchPublicIp(new AbortController().signal);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 2);
  calls[1]();
  assert.equal(await viaTunnel, '198.51.100.9');
});

test('with no route change the address is cached until forgotten', async () => {
  forgetPublicIp();
  const calls = stubFetch(['203.0.113.7']);
  const first = fetchPublicIp(new AbortController().signal);
  await new Promise((r) => setTimeout(r, 0));
  calls[0]();
  assert.equal(await first, '203.0.113.7');
  assert.equal(await fetchPublicIp(new AbortController().signal), '203.0.113.7');
  assert.equal(calls.length, 1);
});
