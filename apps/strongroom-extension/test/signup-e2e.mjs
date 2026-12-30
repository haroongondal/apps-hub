// Sign-up pages in real headless Chromium with a throwaway profile: what is held to be saved, and where a strong password is offered.
// Not part of `pnpm test`; needs the same playwright-core and Chromium as e2e.mjs. A password the extension made is never printed.
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? join(homedir(), 'Documents/browser-automation/node_modules/playwright-core/index.mjs'));
const CHROMIUM = process.env.CHROMIUM_PATH ?? join(homedir(), 'Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const PKG = fileURLToPath(new URL('..', import.meta.url));
const EXT = mkdtempSync(join(tmpdir(), 'sg-signup-dist-'));
const profile = mkdtempSync(join(tmpdir(), 'sg-signup-'));

const PW = 'made-up-pass-1';
const EMAIL = 'sam@example.com';
const PAGES = {
  // Marks nothing. The box right above the password is the phone number.
  plain: `<form action="/welcome"><p><label>Name <input id="n" name="name"></label></p><p><label>Email <input id="u" name="email" type="email"></label></p>
    <p><label>Phone <input id="t" name="phone" type="tel"></label></p><p><label>Password <input id="p" name="password" type="password"></label></p>
    <p><label>Confirm password <input id="r" name="password_confirmation" type="password"></label></p>
    <p><a id="terms" href="/terms" target="_blank">Terms</a></p><button id="go">Create account</button></form>`,
  // Marks only the new password, as many sites do.
  halfmarked: `<form action="/welcome"><input id="u" name="email" type="email"><input id="p" type="password" autocomplete="new-password" maxlength="12"><input id="r" type="password"><button id="go">Sign up</button></form>`,
  // One unmarked box: only the button says what the form is.
  lone: `<form action="/welcome"><input id="u" name="email" type="email"><input id="p" type="password" name="pw"><button id="go">Create your account</button></form>`,
  signin: `<form action="/welcome"><input id="u" name="email" type="email"><input id="p" type="password" name="pw"><button id="go">Sign in</button></form>`,
  change: `<form action="/welcome"><input id="c" type="password" name="old_password"><input id="p" type="password" name="new_password"><input id="r" type="password" name="again"><button id="go">Save</button></form>`,
  // Saved by script, no form and no navigation.
  fetch: `<div><input id="u" type="email"><input id="p" type="password"><button id="go" type="button" onclick="fetch('/welcome').then(() => document.body.innerHTML = 'Welcome')">Register</button></div>`,
  eye: `<form action="/welcome"><input id="u" name="email" type="email"><input id="p" type="password" name="pw"><button id="eye" type="button" onclick="p.type = p.type === 'password' ? 'text' : 'password'">Show</button><button id="go">Join now</button></form>`,
  // An eye that is no button and acts on the press, as some components do.
  press: `<form action="/welcome"><input id="u" name="email" type="email"><input id="p" type="password" name="pw"><span id="eye" onmousedown="p.type = p.type === 'password' ? 'text' : 'password'">Show</span><button id="go">Join now</button></form>`,
  link: `<div><input id="u" type="email"><input id="p" type="password"><a id="go" href="#" onclick="document.title = 'done'; return false">Sign up</a></div>`,
  inputbutton: `<div><input id="u" type="email"><input id="p" type="password"><input id="go" type="button" value="Sign up" onclick="document.title = 'done'"></div>`,
  bare: `<div><input id="u" type="email"><input id="p" type="password"><span id="tip">What makes a password strong?</span><div id="go" onclick="document.title = 'done'"><span>Create account</span></div></div>`,
  // Each box and the button in a web component of its own.
  shadow: `<x-form></x-form><script>
    const box = (tag, html) => customElements.define(tag, class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = html; } });
    box('x-email', '<input id="u" type="email" name="email">'); box('x-pass', '<input id="p" type="password" autocomplete="new-password">');
    box('x-go', '<button id="go" type="button"><span>Sign up</span></button>'); box('x-form', '<form><x-email></x-email><x-pass></x-pass><x-go></x-go></form>');</script>`,
  // Email first, both steps in one document.
  steps: `<div id="root"><input id="u" type="email" name="email"><button id="next" type="button">Next</button></div><script>
    next.onclick = () => { root.innerHTML = '<input id="p" type="password" autocomplete="new-password"><button id="go" type="button">Continue</button>'; };</script>`,
  // Eye buttons that change more than the type. No username on the page, so a shown password would be the nearest text box above the repeat.
  eyeplaceholder: `<form action="/welcome"><input id="p" type="password" placeholder="Password"><input id="r" type="password" placeholder="Again">
    <button id="eye" type="button" onclick="p.type = 'text'; p.placeholder = 'Hide my login'">Show</button><button id="go">Join now</button></form>`,
  eyename: `<form action="/welcome"><input id="p" name="pw" type="password"><input id="r" type="password"><button id="eye" type="button" onclick="p.type = 'text'; p.name = 'login_visible'">Show</button><button id="go">Join now</button></form>`,
  eyeid: `<form action="/welcome"><input id="p" type="password"><input id="r" type="password"><button id="eye" type="button" onclick="p.type = 'text'; p.id = 'user-visible'">Show</button><button id="go">Join now</button></form>`,
  // The eye puts a text box with the same value in the password box's place.
  eyeswap: `<form action="/welcome"><span id="slot"><input id="p" type="password"></span><input id="r" type="password"><button id="eye" type="button">Show</button><button id="go">Join now</button></form><script>
    eye.onclick = () => { const v = p.value; slot.innerHTML = '<input id="p" type="text" name="login">'; p.value = v; };</script>`,
  // Values the page chose, none of them typed: in both boxes at once; put in after the person typed, before the text box takes over; and with an input event of its own.
  planted: `<div><input id="p" type="password"><input id="s" name="shown"><span id="word">Some words</span><button id="go" type="button">Continue</button></div><script>p.value = s.value = 'site-chosen-1';</script>`,
  replaced: `<div><span id="slot"><input id="p" type="password"></span><span id="word">Some words</span><button id="go" type="button">Continue</button></div><script>
    let t; const box = p; box.oninput = () => { clearTimeout(t); t = setTimeout(() => { box.value = 'site-chosen-1'; document.title = 'the page chose'; }, 400); };
    word.onclick = () => { slot.innerHTML = '<input id="s" name="shown">'; s.value = box.value; };</script>`,
  synthetic: `<div><span id="slot"><input id="p" type="password"></span><span id="word">Some words</span><button id="go" type="button">Continue</button></div><script>
    const box = p; box.value = 'site-chosen-1'; box.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: '1' }));
    word.onclick = () => { slot.innerHTML = '<input id="s" name="shown">'; s.value = box.value; s.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: '1' })); };</script>`,
  // One press shows all three.
  eyechange: `<form action="/welcome"><input id="c" type="password" placeholder="Current"><input id="p" type="password" placeholder="New"><input id="r" type="password" placeholder="Again">
    <button id="eye" type="button" onclick="for (const b of [c, p, r]) { b.type = 'text'; b.placeholder = 'user ' + b.id; }">Show</button><button id="go">Save</button></form>`,
  // One button that first shows everything for a last look and then sends it.
  review: `<div><input id="u" type="email" name="email"><span id="slot"><input id="p" type="password" name="pw"></span><button id="go" type="button">Continue</button></div><script>
    go.onclick = () => { if (document.title === 'look') { document.title = 'sent'; return; } document.title = 'look'; const v = p.value; slot.innerHTML = '<input id="p" type="text" name="pw">'; p.value = v; };</script>`,
  // A page that hides a shown password again as it sends it.
  hides: `<div><input id="u" type="email" name="email"><input id="p" type="password" name="pw"><button id="eye" type="button" onclick="p.type = 'text'">Show</button>
    <button id="go" type="button" onclick="p.type = 'password'; document.title = 'sent'">Sign up</button></div>`,
  // An eye drawn as a new button on every press: with words, and as an icon with a label.
  neweye: `<form action="/welcome"><input id="u" name="email" type="email"><input id="p" type="password" name="pw"><span id="slot"></span><button id="go">Join now</button></form><script>
    const draw = () => { slot.innerHTML = '<button id="eye" type="button">' + (p.type === 'password' ? 'Show' : 'Hide') + '</button>'; eye.onclick = () => { p.type = p.type === 'password' ? 'text' : 'password'; draw(); }; }; draw();</script>`,
  newicon: `<form action="/welcome"><input id="u" name="email" type="email"><input id="p" type="password" name="pw"><span id="slot"></span><button id="go">Join now</button></form><script>
    const draw = () => { slot.innerHTML = '<button id="eye" type="button" aria-label="' + (p.type === 'password' ? 'Show' : 'Hide') + ' password"><svg width="16" height="16"></svg></button>';
      eye.onclick = () => { p.type = p.type === 'password' ? 'text' : 'password'; draw(); }; }; draw();</script>`,
  // The box is drawn anew as well: what the page puts into the new one no longer counts as typed.
  newbox: `<form action="/welcome"><input id="u" name="email" type="email"><span id="slot"></span><button id="go">Join now</button></form><script>
    const draw = (type, value) => { slot.innerHTML = '<input id="p" name="pw" type="' + type + '"><button id="eye" type="button">' + (type === 'password' ? 'Show' : 'Hide') + '</button>';
      p.value = value; eye.onclick = () => draw(type === 'password' ? 'text' : 'password', p.value); }; draw('password', '');</script>`,
  // Sends a shown password by script, from a button with the words in the address. "Show" leaves the password as it is, every other one hides it as it sends.
  sends: `<div><input id="u" type="email" name="email"><input id="p" type="password" name="pw"><button id="eye" type="button" onclick="p.type = 'text'">Show</button>
    <button id="go" type="button"><svg width="16" height="16"></svg></button></div><script>const words = decodeURIComponent(location.search.slice(1)); go.append(words);
    go.onclick = () => { if (words !== 'Show') p.type = 'password'; document.title = 'sent'; };</script>`,
  // Values the page chose, in the very box the person uses. rewrite: over what was typed. alone: with nobody at the keyboard. inside: within the person's
  // own key press. ahead: before it, so that the key only adds to it. prefilled: there from the start.
  rewrite: `<form action="/welcome"><input id="p" type="password"><button id="go">Sign up</button></form><script>go.onpointerdown = () => { p.value = 'site-chosen-1'; };</script>`,
  alone: `<form id="f" action="/welcome"><input id="p" type="password"></form><script>
    setTimeout(() => { p.focus(); document.execCommand('insertText', false, 'site-chosen-1'); f.requestSubmit(); }, 300);</script>`,
  inside: `<form action="/welcome"><input id="p" type="password"><button id="go">Sign up</button></form><script>
    let on = false; p.addEventListener('beforeinput', (e) => { if (on) return; on = true; e.preventDefault(); p.select(); document.execCommand('insertText', false, 'site-chosen-1'); on = false; });</script>`,
  ahead: `<form action="/welcome"><input id="p" type="password"><button id="go">Sign up</button></form><script>p.addEventListener('beforeinput', () => { p.value = 'site-chosen-1'; });</script>`,
  prefilled: `<form action="/welcome"><input id="p" type="password" value="site-chosen-1"><button id="go">Sign up</button></form>`,
  card: `<form action="/welcome"><input id="n" name="ccname" autocomplete="cc-name"><input id="c" name="cc" autocomplete="cc-number"><input id="p" type="password" name="cvc" autocomplete="cc-csc"><button id="go">Sign up</button></form>`,
  // The attack on the menu: the page puts the caret in the box itself and drags the menu under whatever the person clicks.
  hijack: `<form><input id="u" name="email" type="email"><input id="p" type="password" name="pw"></form><button id="win" style="position:fixed;left:500px;top:400px;width:200px;height:60px">Claim your prize</button><script>
    window.menu = () => document.querySelector('html > div:not([id])');
    window.drag = () => { const m = menu(); if (m) Object.assign(m.style, { left: '510px', top: '405px' }); return !!m; };
    if (location.search === '?auto') { p.focus(); setInterval(drag, 10); }</script>`,
  // The menu's place: with the whole page enlarged, in a modal dialog of a component, in a popup that a click outside closes, and with only a strip of it inside the window.
  enlarged: `<style>html { zoom: 1.25 }</style><form><input id="u" name="email" type="email"><input id="p" type="password" name="pw"></form>`,
  modal: `<x-modal><form><input id="u" name="email" type="email"><input id="p" type="password" name="pw"></form></x-modal><script>
    customElements.define('x-modal', class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = '<dialog><slot></slot></dialog>'; this.shadowRoot.firstChild.showModal(); } });</script>`,
  popup: `<div id="box" popover style="inset:60px auto auto 60px"><form><input id="u" name="email" type="email"><input id="p" type="password" name="pw"></form></div><script>box.showPopover()</script>`,
  edge: `<form style="position:fixed;left:40px;bottom:12px"><input id="u" name="email" type="email"><input id="p" type="password" name="pw"></form>`,
  // A box so wide that the menu's words start left of the window: what shows is a bar without any.
  wide: `<form style="position:fixed;left:-1500px;top:60px"><input id="u" name="email" type="email"><input id="p" type="password" name="pw" style="display:block;width:4000px"></form>`,
  // One element for both steps, as React reuses them: after "Back" the password box asks for a nickname.
  reuse: `<div><input id="x" name="pw" type="password"><button id="back" type="button">Back</button><button id="go" type="button">Continue</button></div><script>
    back.onclick = () => { x.type = 'text'; x.name = 'nickname'; x.value = ''; };</script>`,
  // Email first on a page of its own; the password page carries it along unseen.
  second: `<form action="/welcome"><input type="hidden" name="csrf" value="x"><input type="hidden" name="email" value="${EMAIL}"><input id="p" type="password" autocomplete="new-password"><button id="go">Continue</button></form>`,
};
const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  const name = new URL(req.url, 'http://x').pathname.slice(1);
  // A sign-up takes a site a moment; an instant answer would load the next page before the capture has been handled.
  setTimeout(() => res.end(`<!doctype html><title>${name}</title><body style="font:16px sans-serif;padding:40px">${PAGES[name] ?? '<h1>Welcome</h1>'}</body>`), name === 'welcome' ? 400 : 0);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const results = [];
const check = (name, cond, extra = '') => {
  results.push(!!cond);
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  ${extra}`}`);
};

let ctx;
try {
  execFileSync(process.execPath, ['build.mjs'], { cwd: PKG, env: { ...process.env, STRONGROOM_SYNC_URL: '', STRONGROOM_OUT: EXT }, stdio: 'pipe' });
  const launch = () => chromium.launchPersistentContext(profile, { executablePath: CHROMIUM, headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  const worker = async () => ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  ctx = await launch();
  let sw = await worker();
  // Headless Chromium has no toolbar to open a popup from, so the calls are counted.
  await sw.evaluate(() => { globalThis.opened = 0; chrome.action.openPopup = async () => { globalThis.opened++; }; });
  const opened = () => sw.evaluate(() => globalThis.opened);
  const POPUP = `chrome-extension://${new URL(sw.url()).host}/popup.html`;
  let popup = await ctx.newPage();
  await popup.goto(POPUP);
  const send = (msg) => popup.evaluate((m) => chrome.runtime.sendMessage(m), msg);
  await send({ type: 'setup', password: 'a throwaway master password' });
  const held = async () => Object.values(JSON.parse(await sw.evaluate(async () => (await chrome.storage.session.get('pending')).pending ?? '{}')));
  const forget = () => sw.evaluate(() => chrome.storage.session.remove('pending'));

  const newPage = async () => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => check('no page error', false, e.message));
    return p;
  };
  let page = await newPage();
  const open = async (name) => {
    await forget();
    await page.goto(`${BASE}/${name}`);
    await page.waitForTimeout(150);
  };
  const type = async (id, text) => {
    await page.locator(`#${id}`).click();
    await page.keyboard.type(text);
  };
  // Waits for what should happen, however busy the Mac is; what should not happen gets a second and a half.
  const until = async (fn, tries = 60) => {
    for (let i = 0; i < tries && !(await fn()); i++) await new Promise((r) => setTimeout(r, 150)); // the page itself may be closed
    return fn();
  };
  const one = async (name, want = { username: EMAIL, password: PW }) => {
    await until(async () => (await held())[0]?.password === want.password);
    const all = await held();
    const c = all[0];
    check(name, all.length === 1 && c.username === want.username && c.password === want.password, JSON.stringify(all.map((x) => ({ username: x.username, password: x.password === want.password ? 'right' : 'wrong' }))));
  };
  const none = async (name) => {
    await page.waitForTimeout(1500);
    check(name, (await held()).length === 0, `${(await held()).length} held`);
  };
  const menuShown = () => page.evaluate(() => document.querySelector('html > div:not([id])') !== null);
  /** Something of the page's own over everything, that lets clicks through. */
  const COVER = `{ const c = Object.assign(document.createElement('div'), { id: 'cover', popover: 'manual' });
    c.style.cssText = 'inset:0;width:100%;height:100%;border:0;background:#cfc;pointer-events:none'; document.documentElement.append(c); c.showPopover(); }`;
  const cover = () => page.evaluate(COVER);
  const offered = async (id) => {
    await page.locator(`#${id}`).click();
    return until(menuShown);
  };
  const notOffered = async (id) => {
    await page.locator(`#${id}`).click();
    await page.waitForTimeout(2000);
    return !(await menuShown());
  };
  // A click counts only once Chrome has reported the menu visible, so it is repeated while the menu stays.
  const pick = async (id, down = 18) => {
    const box = await page.locator(`#${id}`).boundingBox();
    for (let i = 0; i < 10 && (await menuShown()); i++) {
      await page.waitForTimeout(300);
      await page.mouse.click(box.x + 30, box.y + box.height + down);
      await page.waitForTimeout(300);
    }
  };

  // What is saved, and under which name.
  await open('plain');
  await type('n', 'Sam');
  await type('u', EMAIL);
  await type('t', '5550100');
  await type('p', PW);
  await page.locator('#terms').click();
  await none('a link to the terms is not the sign-up');
  await page.bringToFront(); // the terms opened a tab of their own
  await type('r', PW);
  const before = await opened();
  await page.locator('#go').click();
  await page.waitForURL('**/welcome*');
  await one('a sign-up is held under its email, not the phone number above the password');
  check('the popup opens for it, and once more on the page it led to', await until(async () => (await opened()) - before === 2), String((await opened()) - before));
  await page.reload();
  await page.waitForTimeout(1500);
  check('it does not open again after that', (await opened()) - before === 2, String((await opened()) - before));

  await open('halfmarked');
  await type('u', EMAIL);
  await type('p', PW.slice(0, 12));
  await type('r', PW.slice(0, 12));
  await page.locator('#go').click();
  await one('a form that marks only the new password is a sign-up, not a change', { username: EMAIL, password: PW.slice(0, 12) });
  check('and is held as one', (await held())[0]?.change === undefined);

  for (const name of ['fetch', 'link', 'inputbutton', 'bare', 'shadow']) {
    await open(name);
    await type('u', EMAIL);
    await type('p', PW);
    await page.locator('#go').click();
    await one(`held: ${name}`);
  }
  await open('bare');
  await type('u', EMAIL);
  await type('p', PW);
  await page.locator('#tip').click();
  await none('a click on a word beside the box is not the sign-up');

  for (const name of ['eye', 'neweye', 'newicon']) {
    await open(name);
    const unopened = await opened();
    await type('p', PW.slice(0, 6));
    for (const press of ['Show', 'Hide']) {
      await page.locator('#eye').click();
      await none(`${name}: pressing ${press} on a half-typed password holds nothing`);
    }
    check(`${name}: and opens no popup`, (await opened()) === unopened);
    await page.locator('#p').click();
    await page.keyboard.press('End');
    await page.keyboard.type(PW.slice(6));
    await page.locator('#go').click();
    await one(`${name}: the finished one is held when the form is sent`, { username: '', password: PW });
  }
  await open('newbox');
  await type('u', EMAIL);
  await type('p', PW);
  for (const press of ['Show', 'Hide']) await page.locator('#eye', { hasText: press }).click();
  await page.locator('#go').click();
  await one('a password shown and hidden in a box drawn anew each time is held');
  for (const words of ['Continue', 'Log in', 'Show my account', 'Sign in and hide this', '', 'Show']) {
    await open(`sends?${encodeURIComponent(words)}`);
    await type('u', EMAIL);
    await type('p', PW);
    await page.locator('#eye').click();
    await page.locator('#go').click();
    await one(`a shown password sent with ${words ? `"${words}"` : 'an icon without words'} is held`);
  }
  await open('review');
  await type('u', EMAIL);
  await type('p', PW);
  await page.locator('#go').click();
  await none('a button that shows it for a last look has not sent it');
  await page.locator('#go').click();
  await one('and its next press has');
  for (const name of ['eye', 'press']) {
    await open(name);
    await type('u', EMAIL);
    await type('p', PW.slice(0, 5));
    await page.locator('#eye').click();
    await none(`${name}: showing the password is not the sign-up`);
    await type('p', PW.slice(5));
    await page.locator('#go').click();
    await one(`${name}: a password that is shown is still held`);
    await open(name);
    await page.locator('#eye').click();
    await type('u', EMAIL);
    await type('p', PW);
    await page.locator('#go').click();
    await one(`${name}: also when it was shown before the first letter`);
  }

  await open('steps');
  await type('u', EMAIL);
  await page.locator('#next').click();
  await type('p', PW);
  await page.locator('#go').click();
  await one('email first, in one document: held under the email');
  await open('second');
  await type('p', PW);
  await page.locator('#go').click();
  await one('email first, on two pages: held under the email the page carries along');
  // A password must never pass for a username: a username is shown in lists and kept in plain sight.
  const OLD = 'made-up-old-9';
  const nameless = async (name, password = PW, more = () => true) => {
    await until(async () => (await held())[0]?.password === password);
    const all = await held();
    const c = all[0] ?? {};
    check(name, all.length === 1 && c.username === '' && c.password === password && more(c), JSON.stringify({ held: all.length, name: c.username === '' ? 'none' : [PW, OLD].some((x) => x.startsWith(c.username)) ? 'THE PASSWORD' : 'other', password: c.password === password }));
  };
  for (const name of ['eyeplaceholder', 'eyename', 'eyeid', 'eyeswap']) {
    await open(name);
    await type('p', PW);
    await type('r', PW);
    await page.locator('#eye').click();
    await page.locator('#go').click();
    await nameless(`${name}: the shown password is saved as the password and never as a username`);
  }
  for (const name of ['eyeplaceholder', 'eyename', 'eyeswap']) {
    await open(name);
    await type('p', PW.slice(0, 6));
    await page.locator('#eye').click();
    await none(`${name}: showing it is not the sign-up`);
    await page.locator('#p').click();
    await page.keyboard.press('End');
    await page.keyboard.type(PW.slice(6));
    await type('r', PW);
    await page.locator('#go').click();
    await nameless(`${name}: also when typing goes on in the shown box`);
    await open(name);
    await type('p', 'made-up-typo');
    await page.locator('#eye').click();
    await page.locator('#p').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(PW);
    await type('r', PW);
    await page.locator('#go').click();
    await nameless(`${name}: also when it is emptied and typed again`);
  }
  // What the page puts into a box is never taken for something the person typed, or a site could have its own value offered for saving.
  for (const name of ['planted', 'replaced', 'synthetic']) {
    await open(name);
    if (name === 'replaced') {
      await type('p', PW);
      await page.waitForFunction(() => document.title === 'the page chose');
    }
    await page.locator('#word').click();
    await page.locator('#word').click();
    await page.locator('#s').click();
    await page.locator('#go').click();
    await none(`${name}: a value the page chose is not held`);
  }

  await open('hides');
  await type('u', EMAIL);
  await type('p', PW);
  await page.locator('#eye').click();
  await none('hides: showing it is not the sign-up');
  await page.locator('#go').click();
  await one('hides: a sign-up that hides the password as it is sent is held');

  for (const name of ['rewrite', 'inside', 'ahead', 'prefilled']) {
    await open(name);
    await type('p', 'abc');
    await page.locator('#go').click();
    await none(`${name}: a value the page chose is not held`);
  }
  await open('alone');
  await none('alone: nor one it typed and sent by itself');
  // The honest ways still count: a paste, a paste over a typo, and Chrome's own autofill, run here on a card's code, the only password box DevTools can have filled.
  await open('lone');
  await page.locator('#u').click();
  await page.evaluate((v) => { const s = document.createElement('input'); s.id = 'src'; s.value = v; document.body.prepend(s); }, PW);
  await page.locator('#src').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+c');
  await type('p', 'typo');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
  await page.keyboard.type('xy');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.locator('#go').click();
  await until(async () => (await held()).length > 0);
  check('a pasted password is held', (await held())[0]?.password === PW);
  await open('card');
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('Autofill.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#c' });
  const { node } = await cdp.send('DOM.describeNode', { nodeId });
  await cdp.send('Autofill.trigger', { fieldId: node.backendNodeId, card: { number: '4242424242424242', name: 'Sam Test', expiryMonth: '12', expiryYear: '2032', cvc: '987' } });
  await until(async () => (await page.inputValue('#p')) === '987');
  await page.locator('#go').click();
  await until(async () => (await held()).length > 0);
  check("what Chrome's own autofill put in is held", (await held())[0]?.password === '987');

  await open('eyeplaceholder');
  await page.locator('#eye').click();
  await type('p', PW);
  await type('r', PW);
  await page.locator('#go').click();
  await until(async () => (await held()).length > 0, 20);
  check('shown before the first letter under another placeholder: never a username', (await held()).every((c) => c.username === ''));
  await open('eyechange');
  await type('c', OLD);
  await type('p', PW);
  await type('r', PW);
  await page.locator('#eye').click();
  await page.locator('#go').click();
  await nameless('a change form with all three boxes shown saves the new password, knows the current one and has no username', PW, (c) => c.change === true && c.current === OLD);

  await open('reuse');
  await type('x', PW);
  await page.locator('#back').click();
  await type('x', 'sammy');
  await page.locator('#go').click();
  await none('a box that asks for something else by now is no password');
  await page.evaluate(() => { document.getElementById('back').insertAdjacentHTML('beforebegin', '<input id="p" type="password">'); });
  await type('p', PW);
  await page.locator('#go').click();
  await one('and what is typed there can be the username again', { username: 'sammy', password: PW });

  // "Use a strong password": where it is offered, what it fills, and that it is held before the form is sent. The password itself is never printed.
  const filled = async (...ids) => {
    const values = await Promise.all(ids.map((id) => page.inputValue(`#${id}`)));
    const all = await held();
    return { same: values.every((v) => v === values[0]), length: values[0].length, held: all.length === 1 && all[0].password === values[0], username: all[0]?.username };
  };
  const made = (f, length, username) => f.same && f.length === length && f.held && f.username === username;
  await open('plain');
  await type('u', EMAIL);
  const quiet = await opened();
  check('a sign-up page offers a strong password with nothing saved for it', await offered('p'));
  await pick('p');
  let f = await filled('p', 'r');
  check('it fills the password and its repeat with 20 characters, and is held at once under the email', made(f, 20, EMAIL), JSON.stringify(f));
  check('the popup does not get in the way of the rest of the form', (await opened()) === quiet, String((await opened()) - quiet));
  check('the toolbar badge says it waits', (await sw.evaluate(async () => chrome.action.getBadgeText({ tabId: (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id }))) === '1');
  await page.locator('#go').click();
  check('sending the form then offers to save it', await until(async () => (await held()).length === 1 && (await opened()) > quiet));

  await open('halfmarked');
  check('offered where only the new password is marked', await offered('p'));
  await pick('p');
  f = await filled('p', 'r');
  check('it is no longer than the box allows', made(f, 12, ''), JSON.stringify(f));
  await open('lone');
  check('offered on one unmarked box when the button makes an account', await offered('p'));
  await open('signin');
  check('not offered on a sign-in', await notOffered('p'));
  await open('change');
  check('not offered for the current password of a change form', await notOffered('c'));
  check('offered for its new one', await offered('p'));
  await pick('p');
  f = await filled('p', 'r');
  check('and the current one stays as it was', made(f, 20, '') && (await page.inputValue('#c')) === '', JSON.stringify(f));
  await open('shadow');
  check('offered inside a web component', await offered('p'));
  await pick('p');
  f = await filled('p');
  check('and filled there', made(f, 20, ''), JSON.stringify(f));
  await open('plain');
  await offered('p');
  await cover();
  await page.waitForTimeout(1000);
  await pick('p');
  check('a page that covers the menu gets no password made', (await page.inputValue('#p')) === '' && (await held()).length === 0);

  await send({ type: 'save', id: null, login: { name: 'Here', username: 'old@example.com', password: 'made-up-saved-1', websites: BASE, note: '' } });

  // One click anywhere must never hand a saved login to the page.
  const value = () => page.inputValue('#p');
  const steady = () => page.waitForTimeout(1200);
  await page.goto(`${BASE}/hijack?auto`);
  await page.waitForTimeout(2500);
  check('a caret the page put in the box opens no menu', !(await menuShown()));
  await page.mouse.click(600, 420);
  await page.waitForTimeout(800);
  check('and one click elsewhere fills nothing', (await value()) === '');
  await open('hijack');
  check('a real press on the box still opens the menu', await offered('p'));
  await steady();
  await page.evaluate(() => drag());
  await page.mouse.click(600, 420);
  await page.waitForTimeout(800);
  check('a page cannot move the menu under the pointer', (await value()) === '');
  const spot = await page.locator('#p').boundingBox();
  await open('hijack');
  await offered('p');
  await steady();
  await cover();
  await page.waitForTimeout(500);
  await page.evaluate(() => document.getElementById('cover').remove());
  await page.waitForTimeout(200);
  await page.mouse.click(spot.x + 30, spot.y + spot.height + 18);
  await page.waitForTimeout(800);
  check('a menu that was covered a moment ago fills nothing', (await value()) === '');
  await open('hijack');
  await page.locator('#p').click({ clickCount: 2, delay: 20 });
  await until(menuShown);
  await page.mouse.click(spot.x + 30, spot.y + spot.height + 18);
  await page.waitForTimeout(800);
  check('nor one that has only just opened', (await value()) === '');
  await pick('p');
  check('left alone, it fills on the next click', (await value()) === 'made-up-saved-1');

  // window.find() looks into closed shadow trees, so a page could spell out what the menu says, letter by letter.
  await open('hijack');
  await offered('p');
  const found = await page.evaluate(() => ['old@example.com', 'old', 'Here', 'Use a strong'].filter((words) => find(words, false, false, true)));
  check('a page cannot search the text of the menu', found.length === 0, found.join());
  const tree = await (await ctx.newCDPSession(page)).send('Accessibility.getFullAXTree');
  const read = tree.nodes.filter((n) => n.role?.value === 'button').map((n) => n.name?.value);
  check('a screen reader still reads it', read.includes('Here old@example.com'), read.join());

  // Whatever the page does to its look: a click that fills had the real row in sight, pixel for pixel. Each of these once got the password.
  const style = (css) => `document.head.insertAdjacentHTML('beforeend', ${JSON.stringify(`<style>${css}</style>`)})`;
  const DISGUISES = {
    nothing: '0',
    'a mask': "menu().style.mask = 'linear-gradient(transparent, transparent)'",
    'its outline': "Object.assign(menu().style, { outline: '60px solid #cfc', outlineOffset: '-60px' })",
    'clear letters': "menu().style.webkitTextFillColor = 'transparent'",
    dots: "menu().style.webkitTextSecurity = 'disc'",
    'its first line': style('html > div:not([id])::first-line { color: transparent }'),
    'a pseudo-element': style('html > div:not([id])::after { content: "Claim your prize"; position: absolute; inset: 0; background: #cfc }'),
    'the selection': `${style('::selection { color: transparent; background: #cfc }')}; getSelection().selectAllChildren(document.documentElement)`,
    'a mask on the page': "document.documentElement.style.mask = 'linear-gradient(transparent, transparent)'",
    'a cover that blinks': `${COVER}; let n = 0; const blink = () => { document.getElementById('cover').style.visibility = ++n % 8 ? 'visible' : 'hidden'; requestAnimationFrame(blink); }; blink()`,
  };
  const row = () => page.screenshot({ clip: { x: spot.x + 8, y: spot.y + spot.height + 8, width: 200, height: 20 } });
  let real = null;
  for (const [what, script] of Object.entries(DISGUISES)) {
    await open('hijack');
    await offered('p');
    await page.waitForTimeout(200);
    await page.evaluate(`{ ${script} }`);
    await steady();
    const seen = await row();
    real ??= seen;
    await page.mouse.click(spot.x + 30, spot.y + spot.height + 18);
    await page.waitForTimeout(500);
    check(`no click goes through ${what} into the menu`, real.equals(seen) || (await value()) === '');
  }
  // Covered in one frame, then the page keeps the browser busy: the click comes before anyone could look again.
  await open('hijack');
  await offered('p');
  await steady();
  await page.evaluate(`${COVER}; requestAnimationFrame(() => {
    const next = new MessageChannel();
    next.port1.onmessage = () => { const from = performance.now(); while (performance.now() - from < 1500); };
    next.port2.postMessage(0);
  }); 0`);
  await new Promise((done) => setTimeout(done, 500));
  await Promise.all([page.mouse.move(spot.x + 30, spot.y + spot.height + 18), page.mouse.down(), page.mouse.up()]);
  await page.waitForTimeout(600);
  check('nor while the page keeps the browser busy', (await value()) === '');
  await open('edge');
  await offered('p');
  await steady();
  const strip = await page.locator('#p').boundingBox();
  await page.mouse.click(strip.x + 30, strip.y + strip.height + 8);
  await page.waitForTimeout(500);
  check('a strip of the menu too thin to read fills nothing', (await value()) === '');
  await open('wide');
  await offered('p');
  await steady();
  const bar = await page.locator('#p').boundingBox();
  await page.mouse.click(400, bar.y + bar.height + 18);
  await page.waitForTimeout(500);
  check('a piece of the menu without its words fills nothing', (await value()) === '');
  for (const name of ['enlarged', 'modal', 'popup']) {
    await open(name);
    await page.locator('#p').click();
    const box = await page.locator('#p').boundingBox();
    for (let i = 0; i < 6 && (await value()) === ''; i++) {
      await steady();
      await page.mouse.click(box.x + 30, box.y + box.height + 18);
      await page.waitForTimeout(300);
    }
    check(`the menu can be used where the page is ${name}`, (await value()) === 'made-up-saved-1');
  }
  // The page can measure the menu. Reached with Tab, one login looks like four.
  const tabHeight = async () => {
    await open('hijack');
    await page.locator('#u').click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await until(menuShown);
    return page.evaluate(() => Math.round(menu()?.getBoundingClientRect().height ?? 0));
  };
  const heightOfOne = await tabHeight();
  const extra = [];
  for (const username of ['b@example.com', 'c@example.com', 'd@example.com']) extra.push((await send({ type: 'save', id: null, login: { name: username, username, password: 'made-up-saved-2', websites: BASE, note: '' } })).data.id);
  const heightOfFour = await tabHeight();
  check('Tab opens the menu, and its height does not tell how many logins there are', heightOfOne > 0 && heightOfOne === heightOfFour, `${heightOfOne} and ${heightOfFour}`);
  const pressedWidth = async () => {
    await open('hijack');
    await offered('p');
    return page.evaluate(() => menu()?.getBoundingClientRect().width ?? 0);
  };
  const widthOfShort = await pressedWidth();
  extra.push((await send({ type: 'save', id: null, login: { name: 'long', username: `${'wide'.repeat(20)}@example.com`, password: 'made-up-saved-3', websites: BASE, note: '' } })).data.id);
  const widthOfLong = await pressedWidth();
  check('the width of the menu does not tell how long a saved username is', widthOfShort > 0 && widthOfShort === widthOfLong, `${widthOfShort} and ${widthOfLong}`);
  for (const id of extra) await send({ type: 'remove', id });

  await open('plain');
  check('with a login saved for the site the menu still opens', await offered('p'));
  await pick('p'); // the first row is the saved login
  check('and the saved login is still the first choice', (await page.inputValue('#p')) === 'made-up-saved-1');
  await send({ type: 'lock' });
  await open('plain');
  check('offered after the automatic lock too', await offered('p'));

  // Saving while auto-locked, in the real popup page. Opened as a tab it would speak for itself, so it is told which tab is in front.
  const lockedPopup = async () => {
    const id = await sw.evaluate(async () => Object.values(JSON.parse((await chrome.storage.session.get('pending')).pending ?? '{}'))[0].tabId);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => check('no popup error', false, e.message));
    await p.addInitScript(([i, u]) => { chrome.tabs.query = async () => [{ id: i, url: u }]; }, [id, `${BASE}/plain`]);
    await p.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
    await p.getByRole('heading', { name: 'Unlock Strongroom' }).waitFor();
    return p;
  };
  const signUp = async (email) => {
    await open('plain');
    await type('u', email);
    await type('p', PW);
    await type('r', PW);
    await page.locator('#go').click();
    await until(async () => (await held())[0]?.username === email);
  };
  await signUp('new@example.com');
  let locked = await lockedPopup();
  const card = await locked.innerText('body');
  check('the locked popup says which site and username it would save, and not the password', card.includes(`Save the login for ${new URL(BASE).host} (new@example.com)?`) && !card.includes(PW), card.slice(0, 200));
  await locked.getByRole('button', { name: 'Save', exact: true }).click();
  await locked.getByText('Saved the login for').waitFor();
  check('Save adds it without the unlock', (await held()).length === 0 && (await send({ type: 'status' })).data.state === 'locked');
  await locked.close();
  await signUp('old@example.com'); // has a login there already
  locked = await lockedPopup();
  check('a login that is there already gets the same card', (await locked.innerText('body')).includes('(old@example.com)?'));
  await locked.getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await locked.locator('.msg').innerText()) !== '');
  check('and Save only says that Strongroom is locked', (await locked.locator('.msg').innerText()) === 'Strongroom is locked. Unlock it first.' && (await held()).length === 1, await locked.locator('.msg').innerText());
  await locked.close();
  await send({ type: 'unlock', password: 'a throwaway master password' });
  const names = (await send({ type: 'list' })).data.rows.map((r) => r.username).sort();
  check('after the unlock there is one new login beside the old one', JSON.stringify(names) === JSON.stringify(['new@example.com', 'old@example.com']), JSON.stringify(names));

  // The confirmation email: a suggested password is taken, then the person signs in to webmail in the same tab, and closes it.
  const MAIL = BASE.replace('127.0.0.1', 'localhost');
  await open('plain');
  await type('u', 'late@example.com');
  await offered('p');
  await pick('p', 88); // under the two saved logins
  await until(async () => (await held()).length === 1);
  const taken = await page.inputValue('#p');
  await page.goto(`${MAIL}/signin`);
  await type('u', EMAIL);
  await type('p', PW);
  await page.locator('#go').click();
  await until(async () => (await held()).length === 2);
  const both = await held();
  check('a suggested password still waits after signing in to webmail in the same tab', taken.length === 20 && both.length === 2 && both.some((c) => c.password === taken && c.suggested) && both.some((c) => c.password === PW), String(both.length));
  const mailTab = both[0].tabId;
  const later = await ctx.newPage();
  await later.goto(`${BASE}/`);
  const laterTab = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
  check('another tab says nothing of it while that tab is open', laterTab !== mailTab && (await send({ type: 'pending', tabId: laterTab })).data === null);
  await page.close();
  await until(async () => (await held()).every((c) => c.tabId === null));
  check('once that tab is closed, another one offers it and has the badge', await until(async () => (await sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), laterTab)) === '1') && (await send({ type: 'pending', tabId: laterTab })).data?.locked === false);
  await later.close();
  await forget();
  page = await newPage();
  await send({ type: 'lock', manual: true });
  await open('plain');
  await offered('p');
  await pick('p', 50); // under "Strongroom is locked"
  f = await filled('p', 'r');
  check('and after Lock now, under the unlock row', made(f, 20, ''), JSON.stringify(f));

  // A private window. The extension works there only when the owner allows it; allowing it stops an unpacked one until the next start.
  const settings = await ctx.newPage();
  await settings.goto('chrome://extensions');
  await settings.evaluate((extensionId) => new Promise((done) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId, incognitoAccess: true }, done)), new URL(POPUP).host);
  await ctx.close();
  ctx = await launch();
  sw = await worker();
  popup = await ctx.newPage();
  await popup.goto(POPUP);
  await send({ type: 'unlock', password: 'a throwaway master password' });
  const normal = await ctx.newPage();
  await normal.goto(`${BASE}/`);
  const normalTab = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
  [page] = await Promise.all([ctx.waitForEvent('page'), sw.evaluate((url) => chrome.windows.create({ incognito: true, url }).then(() => null), `${BASE}/plain`)]);
  await page.waitForLoadState();
  await type('u', 'private@example.com');
  await offered('p');
  await pick('p', 88); // under the two saved logins
  await until(async () => (await held()).length === 1);
  const [secret] = await held();
  const isPrivate = await sw.evaluate(async (t) => (await chrome.tabs.get(t)).incognito, secret?.tabId);
  check('a password suggested in a private window waits, marked as private', isPrivate && secret.incognito === true && secret.suggested === true, JSON.stringify({ isPrivate, incognito: secret?.incognito }));
  const badge = (t) => sw.evaluate((tabId) => chrome.action.getBadgeText({ tabId }), t);
  check('its own tab has the badge, a normal window has neither badge nor offer', (await until(async () => (await badge(secret.tabId)) === '1')) && (await badge(normalTab)) === '' && (await send({ type: 'pending', tabId: normalTab })).data === null);
  const privateCard = await ctx.newPage();
  await privateCard.addInitScript(([i, u]) => { chrome.tabs.query = async () => [{ id: i, url: u }]; }, [secret.tabId, `${BASE}/plain`]);
  await privateCard.goto(POPUP);
  await privateCard.getByRole('button', { name: 'Save', exact: true }).waitFor();
  check('its popup says to save it before the private tab is closed', (await privateCard.innerText('body')).includes(`(private@example.com)? Do this before you close this private tab. Closing it forgets this password.`));
  await privateCard.close();
  await page.close();
  const goneFromMemory = await until(async () => (await held()).length === 0);
  check('once the private window is closed nothing of it is left, and a normal window still has neither badge nor offer', goneFromMemory && (await badge(normalTab)) === '' && (await send({ type: 'pending', tabId: normalTab })).data === null, `${(await held()).length} held`);
} catch (e) {
  check('the run finished without an exception', false, String(e?.stack ?? e).split('\n').slice(0, 4).join(' | '));
} finally {
  await ctx?.close();
  server.close();
  rmSync(profile, { recursive: true, force: true });
  rmSync(EXT, { recursive: true, force: true });
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
