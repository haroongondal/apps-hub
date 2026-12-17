// Wave 20 state machine: Sieve's settings, blocking plan and allowlist under random edits, and the filter compiler under random
// filter lists. A failure prints the seed and the last steps. Chrome's matching is modelled here (requestDomains, regexFilter,
// match patterns) so the allowlist's three forms (isAllowed, the allow rule, the excluded patterns) are checked against each other.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALLOW_FIRST_ID, allowEntry, excludePatterns, isAllowed, tabSite } from '../allowlist.ts';
import { compileFilters, type CompiledList, type DnrRule } from '../compile.ts';
import { blocksRequest } from '../counts.ts';
import { checkRegexesWithRe2 } from '../node-regex.ts';
import { blockingPlan, type BuildMeta } from '../plan.ts';
import { FEATURES, isHost, validateSettings, type AllowEntry, type Settings } from '../settings.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    int: (n: number) => Math.floor(next() * n),
    chance: (p: number) => next() < p,
    pick<T>(xs: readonly T[]): T {
      return xs[Math.floor(next() * xs.length)];
    },
    shuffle<T>(xs: readonly T[]): T[] {
      const out = [...xs];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}
type Rng = ReturnType<typeof rng>;

// ---- Chrome's matching, as its documentation describes it ----

// requestDomains: the request's host is the domain or one of its subdomains.
const domainMatch = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

function ruleMatchesFrame(rule: DnrRule, url: string): boolean {
  const u = new URL(url);
  const c = rule.condition as { requestDomains?: string[]; regexFilter?: string; isUrlFilterCaseSensitive?: boolean };
  if (c.requestDomains) return c.requestDomains.some((d) => domainMatch(u.hostname, d));
  if (c.regexFilter) return new RegExp(c.regexFilter, c.isUrlFilterCaseSensitive === false ? 'i' : '').test(u.href);
  return false;
}

// A match pattern `<scheme>://<host><path>`: `*` scheme is http or https; `*.h` is h and its subdomains; the path is a glob
// (only `*` is special) matched against the URL's path and query as written, never the hash; no port in the pattern matches any port.
function patternMatches(pattern: string, url: string): boolean {
  const m = /^(\*|https?):\/\/([^/]*)(\/.*)$/.exec(pattern);
  assert.ok(m, `bad match pattern ${pattern}`);
  const u = new URL(url);
  const scheme = m[1] === '*' ? ['http:', 'https:'] : [`${m[1]}:`];
  if (!scheme.includes(u.protocol)) return false;
  const host = m[2];
  if (host !== '*' && !(host.startsWith('*.') ? domainMatch(u.hostname, host.slice(2)) : u.hostname === host)) return false;
  const glob = new RegExp(`^${m[3].split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  // Chrome's path for a request keeps an empty `?` (JS's `search` drops it).
  const href = u.href.replace(/#.*$/s, '');
  return glob.test(href.slice(href.indexOf('/', href.indexOf('//') + 2)));
}

// ---- settings, plan and allowlist ----

const HOSTS = ['example.com', 'shop.example.com', 'www.example.com', 'example.co.uk', 'www.example.co.uk', 'news.site.org', 'site.org', 'xn--mgbh0fb.pk', '127.0.0.1', '10.0.0.7', 'a-b.dev', 'notexample.com', 'example.com.evil.net'];
const PATHS = ['/', '/a', '/a/b', '/search?q=1', '/search?q=1&x=2', '/p?', '/A', '/a*b', '/x?y=*', '/%7Euser/'];
const SCHEMES = ['https://', 'http://'];
const PORTS = ['', '', '', ':8080'];

function randomUrl(r: Rng): string {
  const host = r.chance(0.15) ? r.pick(HOSTS).toUpperCase() : r.pick(HOSTS);
  return `${r.pick(SCHEMES)}${host}${r.pick(PORTS)}${r.pick(PATHS)}${r.chance(0.2) ? '#frag' : ''}`;
}

function randomAllowInput(r: Rng): string {
  switch (r.int(6)) {
    case 0:
      return r.pick(HOSTS);
    case 1:
      return `  ${r.pick(HOSTS).toUpperCase()}  `;
    case 2:
      return randomUrl(r);
    case 3:
      return `${r.pick(HOSTS)}${r.pick(PATHS)}`;
    case 4:
      return r.pick(['mailto:x@example.com', 'javascript:alert(1)', 'file:///etc/passwd', '', '   ', 'exa mple.com', 'a*b.com', '[::1]', 'example.com:443', 'chrome://settings', 'http://', '1.2.3', 'example.123']);
    default:
      return `${r.pick(HOSTS)}:${r.pick(['80', '8443'])}${r.pick(['', '/', '/a'])}`;
  }
}

// build.mjs keeps only hosts isHost accepts in genericExcept (it expands `google.*` and asserts the rest).
const feature = (ruleset: string | null, hasGenericCss: boolean, genericExcept: string[] = []) => ({ ruleset, ruleCount: ruleset ? 10 : 0, hasGenericCss, genericExcept, allowIds: [], modifyIds: [] });

function randomMeta(r: Rng): BuildMeta {
  const features = {} as BuildMeta['features'];
  for (const f of FEATURES) features[f] = feature(r.chance(0.85) ? f : null, r.chance(0.7), r.chance(0.3) ? [r.pick(HOSTS)] : []);
  return { listsAt: '2026-11-06T00:00:00.000Z', maxPriority: r.pick([1, 101, 140101, 1000301, 2000000]), features, scriptlets: ['set-constant'] };
}

function randomMyRules(r: Rng): DnrRule[] {
  return Array.from({ length: r.int(6) }, (_, i) => ({ id: i + 1, priority: r.pick([undefined, 1, 101, 1000001, 3000000]), action: { type: r.pick(['block', 'allow', 'modifyHeaders']) }, condition: { urlFilter: `||${r.pick(HOSTS)}^` } }));
}

const keyOf = (e: AllowEntry) => (e.kind === 'site' ? `s:${e.host}` : `p:${e.url}`);

function checkPlan(s: Settings, meta: BuildMeta, myRules: DnrRule[], urls: string[], log: string[]) {
  const fail = (msg: string) => assert.fail(`${msg}\nlast steps:\n${log.slice(-12).join('\n')}`);
  // Settings are a fixpoint of their own validator: what is stored reads back the same.
  assert.deepEqual(validateSettings(JSON.parse(JSON.stringify(s))), s);
  const keys = s.blocking.allowlist.map(keyOf);
  if (new Set(keys).size !== keys.length) fail(`duplicate allowlist entries ${keys}`);
  for (const e of s.blocking.allowlist) if (e.kind === 'site' && !isHost(e.host)) fail(`a site entry that is not a host: ${e.host}`);

  const plan = blockingPlan(s, meta, myRules);
  const shipped = FEATURES.filter((f) => meta.features[f].ruleset !== null).map((f) => meta.features[f].ruleset);
  assert.deepEqual([...plan.enableRulesets, ...plan.disableRulesets].sort(), [...shipped].sort());
  if (!s.enabled || s.blocking.paused) {
    if (plan.enableRulesets.length || plan.dynamicRules.length || plan.registrations.length) fail('off or paused, yet something runs');
    return;
  }
  const ids = plan.dynamicRules.map((x) => x.id);
  if (new Set(ids).size !== ids.length) fail(`duplicate dynamic rule ids ${ids}`);
  const allow = plan.dynamicRules.filter((x) => x.id >= ALLOW_FIRST_ID);
  if (allow.length !== s.blocking.allowlist.length) fail('one allow rule per allowlist entry');
  const top = Math.max(meta.maxPriority, ...myRules.map((x) => x.priority ?? 1));
  for (const a of allow) if ((a.priority ?? 1) <= top) fail(`allow rule ${a.id} priority ${a.priority} does not beat ${top}`);

  for (const reg of plan.registrations) {
    for (const p of [...reg.matches, ...reg.excludeMatches]) {
      if (!/^(\*|https?):\/\/(\*|\*\.[a-z0-9.-]+|[a-z0-9.-]+)\/.*$/.test(p)) fail(`registration ${reg.id} has a pattern Chrome would refuse: ${p}`);
    }
  }
  // The allowlist's three forms agree: isAllowed (popup, page script), the allow rule (requests), the excluded patterns (CSS).
  const exclude = excludePatterns(
    s.blocking.allowlist.flatMap((e) => (e.kind === 'site' ? [e.host] : [])),
    s.blocking.allowlist.flatMap((e) => (e.kind === 'page' ? [e.url] : [])),
  );
  for (const url of urls) {
    const allowed = isAllowed(url, s.blocking.allowlist);
    // Userinfo never decides (whether Chrome's rule sees it is not modelled, so those URLs are only checked here).
    if (isAllowed(url.replace('://', '://user:pw@'), s.blocking.allowlist) !== allowed) fail(`${url}: userinfo changes isAllowed`);
    const byRule = allow.some((a) => ruleMatchesFrame(a, url));
    if (allowed !== byRule) fail(`${url}: isAllowed ${allowed} but the allow rule says ${byRule} (${keys})`);
    const excluded = exclude.some((p) => patternMatches(p, url));
    if (allowed && !excluded) fail(`${url}: allowed but the generic CSS still runs there (${exclude})`);
    for (const reg of plan.registrations) {
      if (allowed && reg.excludeMatches.length && !reg.excludeMatches.some((p) => patternMatches(p, url))) fail(`${url}: allowed but ${reg.id} still runs there`);
    }
  }
}

test('settings, the blocking plan and the allowlist under random edits', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const r = rng(seed * 7919);
    const log: string[] = [];
    const meta = randomMeta(r);
    let myRules = randomMyRules(r);
    let s = validateSettings({});
    try {
      for (let step = 0; step < 60; step++) {
        const op = r.int(9);
        let raw: unknown = JSON.parse(JSON.stringify(s));
        const b = (raw as { blocking: Record<string, unknown> }).blocking;
        const list = b.allowlist as unknown[];
        if (op === 0) {
          (raw as Record<string, unknown>).enabled = r.chance(0.7);
          log.push(`enabled ${(raw as Settings).enabled}`);
        } else if (op === 1) {
          b.paused = r.chance(0.3);
          log.push(`paused ${b.paused}`);
        } else if (op === 2) {
          const f = r.pick(FEATURES);
          (b.lists as Record<string, unknown>)[f] = r.chance(0.5);
          log.push(`list ${f}`);
        } else if (op === 3 || op === 4) {
          // The options box: what it accepts goes in; and the toolbar menu's entry for a tab.
          const input = randomAllowInput(r);
          const entry = allowEntry(input);
          log.push(`allowEntry ${JSON.stringify(input)} -> ${JSON.stringify(entry)}`);
          if (entry) list.push(entry);
          const url = randomUrl(r);
          const tab = tabSite(url);
          if (tab && r.chance(0.5)) {
            const kind = r.chance(0.5) ? 'site' : 'page';
            list.push(kind === 'site' ? { kind, host: tab.host } : { kind, url: tab.page });
            log.push(`menu ${kind} ${url}`);
            s = validateSettings(raw);
            // What the menu just allowlisted is allowed (unless settings refused the host, an IPv6 address).
            const kept = s.blocking.allowlist.some((e) => (kind === 'site' ? e.kind === 'site' && e.host === tab.host : e.kind === 'page' && e.url === tab.page));
            if (kept && !isAllowed(url, s.blocking.allowlist)) assert.fail(`the menu allowlisted ${url} but it is not allowed`);
            raw = JSON.parse(JSON.stringify(s));
          }
        } else if (op === 5 && list.length) {
          const i = r.int(list.length);
          log.push(`remove ${JSON.stringify(list[i])}`);
          list.splice(i, 1);
        } else if (op === 6) {
          // A hand-edited or old stored entry.
          const junk = r.pick<unknown>([{ kind: 'site', host: ` ${r.pick(HOSTS).toUpperCase()}. ` }, { kind: 'page', url: randomUrl(r) }, { kind: 'site', host: 'a*b.com' }, { kind: 'page', url: 'https://a*b.com/' }, { kind: 'site' }, 'x', null, { kind: 'site', host: r.pick(HOSTS) }]);
          list.push(junk);
          log.push(`stored ${JSON.stringify(junk)}`);
        } else if (op === 7) {
          myRules = randomMyRules(r);
          log.push(`my rules ${myRules.map((x) => x.priority).join(',')}`);
        } else {
          b.myFilters = r.pick(['', '||x.com^', 42, null]);
          log.push(`myFilters ${JSON.stringify(b.myFilters)}`);
        }
        s = validateSettings(raw);
        checkPlan(s, meta, myRules, Array.from({ length: 12 }, () => randomUrl(r)), log);
      }
    } catch (e) {
      throw new Error(`seed ${seed}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
});

// ---- the filter compiler ----

const NET_HOSTS = ['ads.example.com', 'tracker.test', 'cdn.site.org', 'xn--mgbh0fb.pk', 'Mixed.Case.NET', 'a.b'];
const DOMAINS = ['example.com', 'site.org', 'news.example.com', 'xn--mgbh0fb.pk', 'Upper.ORG'];

function goodLine(r: Rng): string {
  const h = r.pick(NET_HOSTS);
  const d = r.pick(DOMAINS);
  switch (r.int(24)) {
    case 0: return `||${h}^`;
    case 1: return `||${h}^$third-party`;
    case 2: return `||${h}^$script,image`;
    case 3: return `@@||${h}^`;
    case 4: return `@@||${h}^$document`;
    case 5: return `||${h}^$important`;
    case 6: return `||${h}^$domain=${d}|~${r.pick(DOMAINS)}`;
    case 7: return `/${r.pick(['ban', 'ad', 'pop'])}+er[0-9]${r.int(50)}/`;
    case 8: return `||${h}^$removeparam=${r.pick(['utm_source', 'fbclid', 'gclid'])}`;
    case 9: return `@@||${h}^$generichide`;
    case 10: return `@@||${h}^$elemhide,third-party`;
    case 11: return `@@||${h}^$generichide,badfilter`;
    case 12: return `||${h}^$badfilter`;
    case 13: return `${d}##.ad-${r.int(9)}`;
    case 14: return `##.banner-${r.int(9)}`;
    case 15: return `${d}#@#.ad-${r.int(9)}`;
    case 16: return `~${d}##.side-${r.int(9)}`;
    case 17: return `${d}##+js(set-constant, foo${r.int(3)}, 1)`;
    case 18: return `${d}#@#+js()`;
    case 19: return `${d}##div:has(> .ad-${r.int(9)})`;
    case 20: return `||${h}/path${r.int(5)}^$xmlhttprequest`;
    case 21: return `*$script,domain=${d}`;
    case 22: return `@@||${h}^$specifichide`;
    default: return `${d},${r.pick(DOMAINS)}##[data-ad="${r.int(9)}"]`;
  }
}

const BAD = [
  'bad line with spaces',
  '||ü.example^',
  '||x.example^$badmod',
  '||x.example^$domain=',
  '*',
  '||*^',
  '/a(?!b)/',
  'example.com##.a{}',
  'example.com##a /* x',
  'example.com##div:has-text(ad)',
  'example.com#$#body { color: red }',
  'example.com##^script:has-text(x)',
  'example.com#%#window.x=1',
  '||x.example^$redirect=noopjs',
  '||x.example^$replace=/a/b/',
  '@@||x.example^$urlblock',
  'example.com##+js(trusted-set-cookie, a, b)',
  'example.com##+js(no-such-scriptlet-here)',
  '~example.com#@#.ad',
  '@@$generichide',
  '||x.example^$generichide',
  '||x.example^$removeparam=über',
];
// agtree reads `##` alone as a comment, as a hosts file would.
const QUIET = ['', '   ', '##', '! a comment', '! Title: test list', '[Adblock Plus 2.0]', '!#if (adguard)', '!#endif'];

const canonRule = (out: CompiledList, rule: DnrRule) => JSON.stringify([rule.priority ?? 1, rule.action, rule.condition, out.sources[rule.id]]);
const ruleBag = (out: CompiledList) => out.rules.map((x) => canonRule(out, x)).sort();
const sortedCosmetic = (out: CompiledList) =>
  JSON.stringify(out.cosmetic, (_, v) => (Array.isArray(v) ? [...v].map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).sort() : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort()) : v));

const EXTENDED = /:(?:-abp-contains|-abp-properties|has-text|contains|xpath|upward|remove|style|nth-ancestor)\(/;

function checkCompiled(out: CompiledList, lines: string[], firstId: number, regexLimit: number) {
  // Ids are consecutive from firstId; every rule names the input lines it came from.
  out.rules.forEach((x, i) => assert.equal(x.id, firstId + i));
  const input = new Set(lines.map((l) => l.trim()));
  for (const x of out.rules) for (const src of out.sources[x.id].split('\n')) assert.ok(input.has(src), `rule ${x.id} names a line not in the list: ${src}`);
  const allow = out.rules.filter((x) => x.action.type === 'allow' || x.action.type === 'allowAllRequests').map((x) => x.id);
  const modify = out.rules.filter((x) => !allow.includes(x.id) && !blocksRequest(x.action)).map((x) => x.id);
  assert.deepEqual(out.allowIds, allow);
  assert.deepEqual(out.modifyIds, modify);
  assert.equal(out.maxPriority, Math.max(0, ...out.rules.map((x) => x.priority ?? 1)));
  for (const x of out.rules) {
    const c = x.condition as Record<string, unknown>;
    assert.ok(!/[^\x00-\x7f]/.test(String(c.urlFilter ?? '')), `urlFilter is not ASCII: ${c.urlFilter}`);
    const everySite = blocksRequest(x.action) && /^[|*^]*$/.test(String(c.urlFilter ?? '')) && !c.regexFilter && !c.initiatorDomains && !c.requestDomains;
    assert.ok(!everySite, `rule ${x.id} blocks every site: ${out.sources[x.id]}`);
  }
  assert.ok(out.rules.filter((x) => (x.condition as Record<string, unknown>).regexFilter).length <= regexLimit);
  // Errors and skips sit on real filter lines, in order, each line at most once per list.
  const filterLineNos = new Set(lines.flatMap((l, i) => (l.trim() && !QUIET.includes(l) ? [i + 1] : [])));
  for (const list of [out.errors, out.skipped]) {
    assert.deepEqual(list.map((e) => e.line), [...list.map((e) => e.line)].sort((a, b) => a - b));
    for (const e of list) assert.ok(filterLineNos.has(e.line), `line ${e.line} is reported but is not a filter line`);
  }
  assert.equal(out.filterLines, filterLineNos.size);
  for (const sel of [...out.cosmetic.generic, ...Object.values(out.cosmetic.hide).flat(), ...Object.values(out.cosmetic.unhide).flat()]) {
    assert.ok(!EXTENDED.test(sel), `extended CSS reached the stylesheet: ${sel}`);
    assert.ok(!/[{};]|\/\*|\*\//.test(sel.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '')), `a selector that breaks the stylesheet: ${sel}`);
  }
  const hostKeys = [out.cosmetic.hide, out.cosmetic.unhide, out.cosmetic.scriptlets, out.cosmetic.scriptletExcept].flatMap(Object.keys).concat(out.cosmetic.generichide, out.cosmetic.elemhide);
  for (const h of hostKeys) assert.ok(h === '*' || h === h.toLowerCase() && !/[^\x00-\x7f]/.test(h), `cosmetic host is not as Chrome gives tab hosts: ${h}`);
}

test('the filter compiler under random filter lists: bad lines cost only themselves, order and comments change nothing', async () => {
  await checkRegexesWithRe2();
  for (let seed = 1; seed <= 600; seed++) {
    const r = rng(seed * 104729);
    const lines: string[] = [];
    for (let n = 5 + r.int(30); n > 0; n--) lines.push(r.chance(0.65) ? goodLine(r) : r.chance(0.5) ? r.pick(BAD) : r.pick(QUIET));
    if (r.chance(0.3)) lines.push(...lines.slice(0, r.int(lines.length))); // a list with repeated lines
    const firstId = r.pick([1, 1, 500, ALLOW_FIRST_ID - 100]);
    const regexLimit = r.pick([1, 2, 3, 1000]); // the converter reads 0 as no limit; Sieve never passes 0
    const opts = { firstId, regexLimit, scriptlets: r.chance(0.5) ? ['set-constant'] : undefined };
    const where = `seed ${seed} (firstId ${firstId}, regexLimit ${regexLimit}):\n${lines.map((l, i) => `${i + 1}: ${l}`).join('\n')}`;
    try {
      const out = await compileFilters(lines.join(r.chance(0.2) ? '\r\n' : '\n'), opts);
      checkCompiled(out, lines, firstId, regexLimit);
      const regexDropped = out.dropped['regex-limit'] ?? 0;

      // A line with an error or a skip adds nothing: the list without those lines compiles to the same rules and cosmetics.
      const bad = new Set([...out.errors, ...out.skipped].map((e) => e.line));
      const kept = lines.filter((_, i) => !bad.has(i + 1));
      const clean = await compileFilters(kept.join('\n'), opts);
      assert.deepEqual(ruleBag(clean), ruleBag(out), 'the rules changed when the bad lines were taken out');
      assert.equal(sortedCosmetic(clean), sortedCosmetic(out), 'the cosmetics changed when the bad lines were taken out');
      assert.deepEqual(clean.errors, []);

      // Comments and blank lines between filters change nothing but line numbers.
      const padded: string[] = [];
      const lineMap: number[] = [];
      for (const l of lines) {
        while (r.chance(0.3)) padded.push(r.pick(QUIET));
        padded.push(l);
        lineMap.push(padded.length);
      }
      const pad = await compileFilters(padded.join('\n'), opts);
      assert.deepEqual(ruleBag(pad), ruleBag(out), 'comments changed the rules');
      assert.equal(sortedCosmetic(pad), sortedCosmetic(out), 'comments changed the cosmetics');
      assert.deepEqual(pad.errors.map((e) => [e.line, e.reason]), out.errors.map((e) => [lineMap[e.line - 1], e.reason]));

      // Order: $badfilter and hide exceptions act wherever they come, so a shuffled list gives the same result
      // (with regexes past the limit, which ones are cut depends on order, so only then the counts are compared).
      const shuffled = await compileFilters(r.shuffle(lines).join('\n'), opts);
      if (regexDropped === 0 && (shuffled.dropped['regex-limit'] ?? 0) === 0) assert.deepEqual(ruleBag(shuffled), ruleBag(out), 'order changed the rules');
      else assert.equal(shuffled.rules.length, out.rules.length, 'order changed how many rules there are');
      assert.equal(sortedCosmetic(shuffled), sortedCosmetic(out), 'order changed the cosmetics');
      assert.deepEqual(shuffled.errors.map((e) => e.reason).sort(), out.errors.map((e) => e.reason).sort());
    } catch (e) {
      throw new Error(`${e instanceof Error ? e.message : String(e)}\n${where}`);
    }
  }
});
