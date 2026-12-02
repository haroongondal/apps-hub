import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALLOW_FIRST_ID, allowEntry, allowRules, excludePatterns, isAllowed, tabSite } from '../index.ts';

const site = (host: string) => ({ kind: 'site' as const, host });
const page = (url: string) => ({ kind: 'page' as const, url });

test('a site entry covers the host and its subdomains, not look-alikes', () => {
  assert.equal(isAllowed('https://shop.example.com/a', [site('example.com')]), true);
  assert.equal(isAllowed('https://example.com/', [site('example.com')]), true);
  assert.equal(isAllowed('https://notexample.com/', [site('example.com')]), false);
  assert.equal(isAllowed('https://example.com.evil.net/', [site('example.com')]), false);
});

test('a www. entry is its own host: it does not cover the bare domain', () => {
  assert.equal(isAllowed('https://example.com/', [site('www.example.com')]), false);
  assert.equal(isAllowed('https://www.example.com/', [site('www.example.com')]), true);
});

test('a tab hostname with a trailing dot still matches', () => {
  assert.equal(isAllowed('https://example.com./x', [site('example.com')]), true);
});

test('a page entry matches the same page with any hash, ignoring userinfo', () => {
  assert.equal(isAllowed('https://a.com/p?q=1#x', [page('https://a.com/p?q=1')]), true);
  assert.equal(isAllowed('https://user:pw@a.com/p?q=1', [page('https://a.com/p?q=1')]), true);
  assert.equal(isAllowed('https://a.com/p?q=2', [page('https://a.com/p?q=1')]), false);
  assert.equal(isAllowed('https://a.com/p/more', [page('https://a.com/p')]), false);
});

test('IP and localhost entries match exactly', () => {
  assert.equal(isAllowed('http://10.0.0.1:8080/', [site('10.0.0.1')]), true);
  assert.equal(isAllowed('http://110.0.0.1/', [site('10.0.0.1')]), false);
  assert.equal(isAllowed('https://localhost:8443/ads.html', [site('localhost')]), true);
});

test('isAllowed never throws and says no for bad, non-web and IPv6 addresses', () => {
  for (const url of ['', 'not a url', 'chrome://extensions', 'file:///Users/x/a.html', 'http://[::1]/', 'https://[2001:db8::1]:8443/x']) {
    assert.equal(isAllowed(url, [site('example.com'), site('extensions'), page('https://a.com/')]), false, url);
  }
  assert.equal(isAllowed('https://example.com/', []), false);
});

test('a site entry becomes one allowAllRequests rule for main and sub frames', () => {
  assert.deepEqual(allowRules([site('example.com')], 1_000_000, 500), [
    { id: 1_000_000, priority: 500, action: { type: 'allowAllRequests' }, condition: { requestDomains: ['example.com'], resourceTypes: ['main_frame', 'sub_frame'] } },
  ]);
});

test('a page entry becomes an anchored, escaped, case-sensitive regex that allows a hash', () => {
  const [rule] = allowRules([page('https://a.com/p.html?q=(1)+x')], 7, 9);
  assert.equal(rule.id, 7);
  assert.equal(rule.priority, 9);
  assert.deepEqual(rule.action, { type: 'allowAllRequests' });
  const regex = rule.condition.regexFilter as string;
  assert.equal(regex, '^https://a\\.com/p\\.html\\?q=\\(1\\)\\+x(#.*)?$');
  assert.equal(rule.condition.isUrlFilterCaseSensitive, true);
  assert.deepEqual(rule.condition.resourceTypes, ['main_frame', 'sub_frame']);
  const re = new RegExp(regex);
  assert.ok(re.test('https://a.com/p.html?q=(1)+x'));
  assert.ok(re.test('https://a.com/p.html?q=(1)+x#top'));
  assert.ok(!re.test('https://a.com/pxhtml?q=(1)+x'));
  assert.ok(!re.test('https://a.com/p.html?q=(1)+xy'));
});

test('rule ids count up from firstId in entry order', () => {
  const ids = allowRules([site('a.com'), page('https://b.com/'), site('c.com')], ALLOW_FIRST_ID, 2).map((r) => r.id);
  assert.deepEqual(ids, [ALLOW_FIRST_ID, ALLOW_FIRST_ID + 1, ALLOW_FIRST_ID + 2]);
  assert.equal(ALLOW_FIRST_ID, 1_000_000);
});

test('excludePatterns: hosts with their subdomains, IPs exactly, pages exactly (Chrome matches the path and query, not the hash)', () => {
  assert.deepEqual(excludePatterns(['example.com', '10.0.0.1'], ['https://a.com/p']), ['*://*.example.com/*', '*://10.0.0.1/*', '*://a.com/p']);
  assert.deepEqual(excludePatterns([], []), []);
});

test('excludePatterns: a home page entry covers that page only, not every page of the site, and a query is not a prefix', () => {
  assert.deepEqual(excludePatterns([], ['https://www.bbc.com/']), ['*://www.bbc.com/']);
  assert.deepEqual(excludePatterns([], ['https://a.com/watch?v=1']), ['*://a.com/watch?v=1']);
});

test('excludePatterns keeps the path and query as the entry has them: an empty query `?` is not the page without one', () => {
  assert.deepEqual(excludePatterns([], ['https://a.com/p?']), ['*://a.com/p?']);
  assert.deepEqual(excludePatterns([], ['https://a.com/p?q=1&r=2']), ['*://a.com/p?q=1&r=2']);
  assert.deepEqual(excludePatterns([], ['https://a.com/']), ['*://a.com/']);
  assert.deepEqual(excludePatterns([], ['https://a.com/p']), ['*://a.com/p']);
  assert.deepEqual(excludePatterns([], ['http://localhost:8080/?']), ['*://localhost/?']);
});

test('excludePatterns drops a page port, which Chrome refuses after `*://`; a pattern with no port matches every port', () => {
  assert.deepEqual(excludePatterns(['localhost'], ['http://localhost:8080/x?y=1']), ['*://*.localhost/*', '*://localhost/x?y=1']);
  assert.deepEqual(excludePatterns([], ['https://[2001:db8::1]:8443/x']), ['*://[2001:db8::1]/x']);
});

test('tabSite: the host loses one trailing dot and a leading www., and the page entry loses the hash and userinfo', () => {
  assert.deepEqual(tabSite('https://www.example.com/a?b=1#h'), { host: 'example.com', page: 'https://www.example.com/a?b=1' });
  assert.deepEqual(tabSite('https://example.com./x'), { host: 'example.com', page: 'https://example.com./x' });
  assert.deepEqual(tabSite('https://www.example.com./'), { host: 'example.com', page: 'https://www.example.com./' });
  assert.equal(tabSite('https://www.www.example.com/')?.host, 'www.example.com');
  assert.equal(tabSite('https://www/')?.host, 'www');
  assert.deepEqual(tabSite('http://user:pw@localhost:8443/ads.html'), { host: 'localhost', page: 'http://localhost:8443/ads.html' });
  assert.equal(tabSite('http://10.0.0.1:8080/')?.host, '10.0.0.1');
});

test('tabSite gives an IPv6 host as it is (settings refuse it, so the menu offers no switch) and null where Sieve does not run', () => {
  assert.equal(tabSite('http://[::1]:8080/')?.host, '[::1]');
  for (const url of [undefined, '', 'not a url', 'chrome://extensions', 'chrome-extension://abc/popup.html', 'file:///Users/x/a.html', 'about:blank']) assert.equal(tabSite(url), null, String(url));
});

test('allowEntry: a full URL becomes a page entry, anything else a site entry, normalised as the settings store them', () => {
  assert.deepEqual(allowEntry('localhost:3000'), site('localhost'));
  assert.deepEqual(allowEntry('münchen.de'), site('xn--mnchen-3ya.de'));
  assert.deepEqual(allowEntry('  Example.COM. '), site('example.com'));
  assert.deepEqual(allowEntry('192.168.1.10:8080'), site('192.168.1.10'));
  assert.deepEqual(allowEntry('https://example.com/a?b=1#c'), page('https://example.com/a?b=1'));
  assert.deepEqual(allowEntry('http://localhost:3000/x'), page('http://localhost:3000/x'));
  assert.deepEqual(allowEntry('https://münchen.de/'), page('https://xn--mnchen-3ya.de/'));
});

test('allowEntry drops a leading www. from a site, as the menu does, and keeps it in a full page address', () => {
  assert.deepEqual(allowEntry('www.example.com'), site('example.com'));
  assert.deepEqual(allowEntry('WWW.Example.com:8080'), site('example.com'));
  assert.deepEqual(allowEntry('https://www.example.com/a'), page('https://www.example.com/a'));
});

test('allowEntry makes an address with a path but no scheme a page entry on https, and a bare slash still a site', () => {
  assert.deepEqual(allowEntry('example.com/some/page'), page('https://example.com/some/page'));
  assert.deepEqual(allowEntry('localhost:3000/x?y=1'), page('https://localhost:3000/x?y=1'));
  assert.deepEqual(allowEntry('example.com/'), site('example.com'));
});

test('allowEntry gives null for what cannot be allowlisted, IPv6 and hostless schemes included, and never throws', () => {
  for (const input of ['', '   ', 'not a site', '*.example.com', '[::1]', '::1', 'http://[::1]:8080/', 'ftp://example.com/', 'https://', 'a b.com', 'http://a*b.com/', 'mailto:x@y.com', 'javascript:alert(1)', 'about:blank']) {
    assert.equal(allowEntry(input), null, input);
  }
});

test('dropping www. never leaves a bare top-level domain, which would allowlist every site under it', () => {
  assert.equal(tabSite('https://www.com/')?.host, 'www.com');
  assert.equal(tabSite('https://www.com./')?.host, 'www.com');
  assert.deepEqual(allowEntry('www.com'), { kind: 'site', host: 'www.com' });
  assert.deepEqual(allowEntry('WWW.Org:8080'), { kind: 'site', host: 'www.org' });
  assert.equal(isAllowed('https://example.com/', [{ kind: 'site', host: tabSite('https://www.com/')!.host }]), false);
  assert.equal(tabSite('https://www.example.com/')?.host, 'example.com');
  assert.deepEqual(allowEntry('www.example.co.uk'), { kind: 'site', host: 'example.co.uk' });
  assert.deepEqual(allowEntry('www.'), { kind: 'site', host: 'www' }, 'the one-label host www, as allowEntry("www") and the menu give');
});

test('www. stays when the rest could be a public suffix: www.co.uk and www.com.au never allowlist a whole country domain', () => {
  const host = (h: string) => tabSite(`https://${h}/`)?.host;
  assert.equal(host('www.co.uk'), 'www.co.uk');
  assert.equal(host('www.com.au'), 'www.com.au');
  assert.equal(host('www.example.co.uk'), 'example.co.uk');
  assert.equal(host('www.example.com'), 'example.com');
  assert.equal(host('www.example.de'), 'www.example.de', 'kept: a two-letter last label could be a suffix, and keeping www. only covers less');
  assert.deepEqual(allowEntry('www.co.uk'), { kind: 'site', host: 'www.co.uk' });
  assert.deepEqual(allowEntry('www.com.au'), { kind: 'site', host: 'www.com.au' });
  assert.deepEqual(allowEntry('www.example.com.'), { kind: 'site', host: 'example.com' });
  assert.equal(isAllowed('https://bbc.co.uk/', [{ kind: 'site', host: host('www.co.uk')! }]), false);
});
