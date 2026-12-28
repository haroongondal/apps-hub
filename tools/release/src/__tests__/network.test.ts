import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';

// Where each app and shared package can reach on the network, read from its source. A new host fails here until it is
// listed with the reason, and the reason should match what AGENTS.md says the app reaches. A host that is no longer in
// the source must be taken off the list, so the list never claims more than the code does.

const ROOT = resolve(import.meta.dirname, '../../../..');
const files = execFileSync('git', ['ls-files', 'apps', 'packages'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');

const CODE = /\.(kt|java|swift|ts|tsx|js|mjs|cjs|html)$/;
// Tests, fixtures, spikes, evals and build scripts never ship; eslint configs only hold a docs link.
const NOT_SHIPPED = /node_modules|\/(__tests__|test|tests|androidTest|fixtures|spike|evals|e2e|scripts)\/|\.test\.|\.d\.ts$|\/(build|dist)\/|eslint\.config\.js$/;
// XML namespaces, licence headers and the Android template's doc link: identifiers, never fetched.
const NAMES_NOT_HOSTS = new Set([
  'developer.android.com', 'schemas.android.com', 'schemas.xmlsoap.org', 'www.w3.org', 'www.apache.org', 'ns.adobe.com', 'www.xfa.org',
  'localhost', '127.0.0.1',
]);

const LINK = 'opened in the browser on a tap, never fetched by the app';
const COMMENT = 'a source comment';

// One entry per workspace member under apps/ and packages/, empty when it reaches nothing.
const HOSTS: Record<string, Record<string, string>> = {
  'apps/ai-hub': {
    'api.groq.com': 'Groq, the AI hub chat and transcription',
    'generativelanguage.googleapis.com': 'Gemini, the AI hub',
    'aistudio.google.com': `Get a free Gemini key, ${LINK}`,
    'console.groq.com': `Get a free Groq key, ${LINK}`,
  },
  'apps/autonomous-browsing': { 'ai-gateway.vercel.sh': 'the model gateway the desktop routines use' },
  'apps/clipboard': {
    'ep.gov.pk': LINK, 'tools.usps.com': LINK, 'www.dhl.com': LINK, 'www.fedex.com': LINK, 'www.leopardscourier.com': LINK,
    'www.mulphilog.com': LINK, 'www.tcsexpress.com': LINK, 'www.ups.com': LINK,
  },
  'apps/deputy': {
    'api.groq.com': "the owner's own key, Groq (any https address the owner types also works)",
    'generativelanguage.googleapis.com': "the owner's own key, Gemini",
    'example.com': 'a sample link to find the browsers, never fetched',
  },
  'apps/design-editor': { 'api.groq.com': "the Mac app's own keys, Groq", 'generativelanguage.googleapis.com': "the Mac app's own keys, Gemini" },
  'apps/design-editor-mobile': {
    'huggingface.co': 'the pinned photo search, cut-out and person models, checked by SHA-256',
    'github.com': 'the pinned cut-out model, checked by SHA-256',
    'apps-hub-store.haroonmukhtar4.workers.dev': "the pinned upscale model from the owner's Store Worker, checked by SHA-256",
    'opengameart.org': 'the credit pages of the six bundled CC0 songs, kept beside their names; the app never opens or fetches them',
  },
  'apps/halo': {},
  'apps/inflow': { 'generativelanguage.googleapis.com': 'the old default AI address, only compared, never reached (AI goes through AI hub)' },
  'apps/netlens': {
    '239.255.255.250': 'SSDP multicast on the LAN',
    '1.1.1.1': 'the automatic connection checks, a TCP connect to port 53 every 15 minutes, off until the owner switches them on',
    '8.8.8.8': 'the automatic connection checks, a TCP connect to port 53 every 15 minutes, off until the owner switches them on',
  },
  'apps/open_tunnel_vpn': {
    'checkip.amazonaws.com': 'the public address check, only on a tap',
    '1.1.1.1': 'a DNS server inside the tunnel',
    '9.9.9.9': 'a DNS server inside the tunnel',
    '149.112.112.112': 'a DNS server inside the tunnel (iOS)',
  },
  'apps/pdf-editor-desktop': {},
  'apps/pdf-editor-mobile': {},
  'apps/sieve': {
    'easylist.to': 'filter lists', 'easylist-downloads.adblockplus.org': 'filter lists', 'secure.fanboy.co.nz': 'filter lists',
    'www.google.com': COMMENT,
  },
  'apps/store': { 'apps-hub-store.you.workers.dev': 'the sign-in placeholder; the owner types the Worker address' },
  'apps/strongroom': {
    'strongroom-vault.haroonmukhtar4.workers.dev': 'the vault sync Worker',
    'www.gstatic.com': COMMENT, 'raw.githubusercontent.com': COMMENT,
  },
  'apps/strongroom-extension': {
    'strongroom-vault.haroonmukhtar4.workers.dev': 'the vault sync Worker',
    'example.com': 'a placeholder in the add-login form',
  },
  'packages/ai-hub-client': {},
  'packages/app-link-contract': {},
  'packages/autopilot-contract': {},
  'packages/config': {},
  'packages/core': {
    '1.1.1.1': 'the connectivity check, a TCP connect to port 53 on a tap',
    '8.8.8.8': 'the connectivity check, a TCP connect to port 53 on a tap',
    'a.b.c.d': COMMENT,
  },
  'packages/design-editor-engine': { 'github.com': 'a licence comment in a vendored library' },
  'packages/home-widget': {},
  'packages/knowledge-core': {},
  'packages/library-core': {},
  'packages/media-core': { 'freesound.org': 'free songs, only when the owner opens the panel' },
  'packages/open-tunnel-core': { 'www.vpngate.net': 'the VPN Gate relay list' },
  'packages/pdf-editor-engine': { 'github.com': 'a licence comment in a vendored library' },
  'packages/scan-core': {},
  'packages/sieve-core': { 'www.youtube.com': 'a Shorts address rewritten to its watch address, never fetched' },
  'packages/store-manifest': {},
  'packages/strongroom-core': {},
  'packages/text-ocr': {},
  'packages/ui': {},
};

const owner = (f: string) => f.split('/').slice(0, 2).join('/');

// A quoted IPv4 address counts as a host only when it is public: private, link-local, shared (CGNAT), benchmark,
// multicast-free netmasks and "any" addresses are routes and masks, not places the app connects to on the internet.
function isPublicIpv4(ip: string): boolean {
  const o = ip.split('.').map(Number);
  if (o.some((n) => !Number.isInteger(n) || n > 255)) return false;
  const [a, b] = o as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  return true;
}

function hostsIn(text: string): Set<string> {
  const found = new Set<string>();
  for (const m of text.matchAll(/\b(?:https?|wss?):\/\/([A-Za-z0-9.-]+)/g)) {
    const host = m[1]!.toLowerCase().replace(/\.+$/, '');
    if (host.includes('.') && !NAMES_NOT_HOSTS.has(host)) found.add(host);
  }
  for (const m of text.matchAll(/['"`](\d{1,3}(?:\.\d{1,3}){3})['"`]/g)) {
    // SSDP's multicast group is the one non-public address worth listing: it leaves the phone onto the LAN.
    if (isPublicIpv4(m[1]!) || m[1] === '239.255.255.250') found.add(m[1]!);
  }
  return found;
}

const shipped = files.filter((f) => CODE.test(f) && !NOT_SHIPPED.test(f));

describe('hosts each app can reach', () => {
  it('has an entry for every app and shared package, and nothing else', () => {
    const members = [...new Set(files.filter((f) => /^(apps|packages)\/[^/]+\//.test(f)).map(owner))].sort();
    assert.deepEqual(Object.keys(HOSTS).sort(), members);
  });

  it('finds no host in shipped source that is not listed', () => {
    const extra: string[] = [];
    for (const f of shipped) {
      const allowed = HOSTS[owner(f)] ?? {};
      for (const h of hostsIn(read(f))) if (!(h in allowed)) extra.push(`${f}: ${h}`);
    }
    assert.deepEqual(extra, [], 'list each new host in tools/release/src/__tests__/network.test.ts with why the app reaches it, and say so in AGENTS.md');
  });

  it('lists no host the source no longer has', () => {
    const seen = new Map<string, Set<string>>();
    for (const f of shipped) for (const h of hostsIn(read(f))) (seen.get(owner(f)) ?? seen.set(owner(f), new Set()).get(owner(f))!).add(h);
    const stale = Object.entries(HOSTS).flatMap(([o, hs]) => Object.keys(hs).filter((h) => !seen.get(o)?.has(h)).map((h) => `${o}: ${h}`));
    assert.deepEqual(stale, []);
  });

  it('catches a host in a URL, a public IP literal and SSDP, and skips masks, private and loopback addresses', () => {
    assert.deepEqual([...hostsIn(`fetch('https://Evil.Example.org/x'); const dns = "8.8.4.4";`)].sort(), ['8.8.4.4', 'evil.example.org']);
    assert.deepEqual([...hostsIn(`"10.0.0.0" "192.168.1.1" "255.255.255.0" "100.127.222.1" "0.0.0.0" 'http://127.0.0.1:8081' "239.255.255.250"`)], ['239.255.255.250']);
    assert.deepEqual([...hostsIn(`// https://www.w3.org/2000/svg and https://www. prefixes`)], []);
  });
});

// Release manifests (src/main and src/release, the app's and its modules'): debug and debugOptimized may allow Metro.
const releaseManifests = files.filter((f) => /\/src\/(main|release)\/AndroidManifest\.xml$/.test(f));
const releaseXml = files.filter((f) => /\/src\/(main|release)\/res\/xml\/[^/]+\.xml$/.test(f));

describe('cleartext and certificate trust in release builds', () => {
  it('never allows cleartext traffic in a release manifest', () => {
    assert.ok(releaseManifests.length > 20);
    for (const f of releaseManifests) assert.doesNotMatch(read(f), /usesCleartextTraffic="true"/, f);
  });

  it('never allows cleartext or trusts user-added certificates in a release network security config', () => {
    const configs = releaseXml.filter((f) => /<network-security-config/.test(read(f)));
    assert.ok(configs.length >= 1);
    for (const f of configs) {
      assert.doesNotMatch(read(f), /cleartextTrafficPermitted="true"/, f);
      assert.doesNotMatch(read(f), /<certificates\s+src="user"/, f);
    }
  });

  it('never overrides certificate or hostname checks in shipped code', () => {
    const weak = /X509TrustManager|HostnameVerifier|hostnameVerifier\(|sslSocketFactory\(|onReceivedSslError|rejectUnauthorized|NODE_TLS_REJECT_UNAUTHORIZED|ignore-certificate-errors|setAllowsArbitraryLoads|NSAllowsArbitraryLoads|checkserveridentity", "false"/;
    for (const f of shipped) assert.doesNotMatch(read(f), weak, f);
    for (const f of files.filter((x) => x.endsWith('Info.plist'))) assert.doesNotMatch(read(f), /NSAllowsArbitraryLoads<\/key>\s*<true\/>/, f);
  });
});

describe('apps that never touch the network', () => {
  const granted = (xml: string) =>
    [...xml.matchAll(/<uses-permission\b[^>]*>/g)].map((m) => m[0]).filter((t) => !/tools:node="remove"/.test(t)).map((t) => /android:name="([^"]+)"/.exec(t)![1]);
  const removes = (xml: string) => /<uses-permission android:name="android\.permission\.INTERNET" tools:node="remove"\/>/.test(xml);

  // Halo reads only from sibling apps on the phone, Clipboard keeps what the owner copies, and Nexus holds the whole library
  // and sends AI work only through AI hub's bound service: a release with no INTERNET means a bad dependency, or a page in
  // Nexus's WebView, has nowhere to send it. (Debug keeps INTERNET for Metro.)
  for (const app of ['halo', 'clipboard', 'pdf-editor-mobile']) {
    it(`${app} drops INTERNET in release and reaches no host`, () => {
      const dir = `apps/${app}/android/app/src`;
      const release = existsSync(join(ROOT, dir, 'release/AndroidManifest.xml')) ? read(`${dir}/release/AndroidManifest.xml`) : '';
      assert.ok(removes(read(`${dir}/main/AndroidManifest.xml`)) || removes(release));
      assert.deepEqual(granted(release), []);
      assert.deepEqual(Object.values(HOSTS[`apps/${app}`]!).filter((r) => r !== LINK), []);
    });
  }
});

// Android's HttpURLConnection waits forever unless told otherwise, sends "Dalvik/2.1.0 (Linux; U; Android 14; <model> ...)"
// as its User-Agent, and follows redirects. Every request site in shipped Kotlin sets a deadline, its own User-Agent and
// no redirects (a redirect could carry a token, a key or the body to another host).
describe('HTTP clients in shipped Kotlin', () => {
  const kotlin = shipped.filter((f) => /\.(kt|java)$/.test(f));

  it('every HttpURLConnection has timeouts, its own User-Agent and no redirects', () => {
    const sites = kotlin.filter((f) => /\.openConnection\(\)/.test(read(f)));
    assert.ok(sites.length >= 3, sites.join());
    for (const f of sites) {
      const src = read(f);
      const opens = src.match(/\.openConnection\(\)/g)!.length;
      for (const rule of [/\.connectTimeout = /g, /\.readTimeout = /g, /\.instanceFollowRedirects = false/g, /\.setRequestProperty\("User-Agent", "[A-Za-z]+"\)/g]) {
        assert.equal(src.match(rule)?.length ?? 0, opens, `${f}: ${rule.source}`);
      }
    }
  });
});

describe('OkHttp clients in shipped Kotlin', () => {
  it('every OkHttp client has a call deadline and follows no redirects', () => {
    const sites = shipped.filter((f) => /\.(kt|java)$/.test(f) && /OkHttpClient\.Builder\(\)/.test(read(f)));
    assert.ok(sites.length >= 2, sites.join());
    for (const f of sites) {
      const src = read(f);
      for (const rule of [/\.callTimeout\(/, /\.readTimeout\(/, /\.followRedirects\(false\)/, /\.followSslRedirects\(false\)/]) assert.match(src, rule, f);
      assert.doesNotMatch(src, /OkHttpClient\(\)/, `${f}: a bare OkHttpClient() follows redirects`);
    }
  });
});
