import { byPerson, carriedEmail, namesUser, passwordToSave, usernameBox } from './capture-rules.ts';
import type { Edit, UserBox } from './capture-rules.ts';
import { foldDigits, isCodeBox } from './otp-words.ts';
import { newPasswordBoxes, pageMakesAccount, saysEye, saysSubmit } from './signup-rules.ts';
import { generatePassword, suggestionLength } from 'strongroom-core';

type Row = { id: string; name: string; username: string; totp?: boolean };
type Candidates = { locked: boolean; rows: Row[]; noVault?: boolean };
type MenuItem = { text: [string, string]; run: () => void };
type TotpState = { code: string; secondsLeft: number; period: number };

// The host is an element of the page, but its rules here are !important, which nothing the page writes can beat: no style, pseudo-element or animation of
// the page's own changes how the menu looks. As a popover it is in the top layer, out of reach of what is done to <html> and everything else around it.
// Flex: a flex box has no ::first-line or ::first-letter for the page to style.
const PINNED = 'all: initial !important; direction: ltr !important; unicode-bidi: isolate !important; position: fixed !important; display: flex !important;';
const MENU_CSS = `
  :host(:not(:popover-open)) { display: none !important; }
  :host::before, :host::after { content: none !important; }
  :host::backdrop { display: none !important; }
  .menu { font: 13px system-ui, sans-serif; background: #fff; color: #1a1a1a; border: 1px solid #a21cafaa; border-radius: 8px;
    box-shadow: 0 6px 20px #0004; overflow: hidden; flex: 1; min-width: 0; user-select: none; }
  button { display: block; width: 100%; text-align: left; padding: 8px 12px; border: 0; background: none; color: inherit; font: inherit; cursor: pointer;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button:hover { background: #f5e6f7; }
  .even { height: 102px; overflow-y: auto; }
  b { font-weight: 600; } span { opacity: .7; } b::before, span::before { content: attr(data-text); }
  @media (prefers-color-scheme: dark) { .menu { background: #1d1d20; color: #f2f2f2; } button:hover { background: #3a2640; } }`;

const send = async <T>(message: object): Promise<T | null> => {
  try {
    const reply = await chrome.runtime.sendMessage(message);
    return reply?.ok ? (reply.data as T) : null;
  } catch {
    return null; // the service worker is starting or the extension was reloaded
  }
};

const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
};
// A site built from web components keeps its boxes in shadow trees: a query from outside skips them, and an event names only the component.
const origin = (e: Event): EventTarget | undefined => e.composedPath()[0];
/** Every element in scope, in page order. */
function elementsIn(scope: ParentNode): Element[] {
  return [...scope.querySelectorAll('*')].flatMap((el) => (el.shadowRoot ? [el, ...elementsIn(el.shadowRoot)] : [el]));
}
const inputsIn = (scope: ParentNode) => elementsIn(scope).filter((el) => el instanceof HTMLInputElement);
/** The form an element is in, through the components around it; the page when there is none. */
function scopeOf(el: Element): ParentNode {
  for (let at = el; ; ) {
    const form = at.closest('form');
    if (form) return form;
    const root = at.getRootNode();
    if (!(root instanceof ShadowRoot)) return document;
    at = root.host;
  }
}
/** The open modal dialog or popover an element is shown in: a click outside it goes nowhere, or closes it. */
function layerAround(el: Element): Element | null {
  let at: Element | null = el;
  while (at && !at.matches('dialog:modal, :popover-open')) at = at.assignedSlot ?? at.parentElement ?? (at.getRootNode() as ShadowRoot).host ?? null;
  return at;
}
function focused(): Element | null {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

// "Show password" turns a password box into a text box, often under another name or placeholder, or puts a text box with the same value in its
// place. So two questions are kept apart: does this box hold a password (it is saved), and may it hold a username (it is shown in lists and kept
// in plain sight)? In doubt the answer to the second is no: a box that was a password stays out until the page itself has emptied and renamed it,
// which is what a page does that reuses the element for its next step.
const wasPassword = new WeakMap<HTMLInputElement, { name: string | null; held: boolean }>();
/** What each password box held last, whoever put it there, also one the page has taken away. Only for this: no username may equal one of these. */
const known = new Map<HTMLInputElement, string>();
const isKnown = (value: string) => value !== '' && [...known.values()].some((p) => p.trim() === value.trim());
/** Boxes the person typed other text into, and password boxes they emptied themselves. */
const typedText = new WeakSet<HTMLInputElement>();
const emptied = new WeakSet<HTMLInputElement>();
/**
 * Password boxes the person typed or pasted into, or Chrome or Strongroom filled for them, with the value that made. It counts only while the box
 * still holds exactly that: a value the page put there, before, after or in between, could be its own, offered for saving.
 */
const typedBoxes = new Map<HTMLInputElement, string>();
const holdsTyped = (el: HTMLInputElement) => typedBoxes.get(el) === el.value;
const edits = new WeakMap<HTMLInputElement, Edit>();
const isTyped = (value: string) => [...typedBoxes.values()].includes(value);
const nameOf = (el: HTMLInputElement) => (el.name || el.id ? `${el.name}\n${el.id}` : el.placeholder);

function noteBox(el: HTMLInputElement) {
  const before = wasPassword.get(el);
  if (el.type === 'password') {
    wasPassword.set(el, { name: nameOf(el), held: el.value !== '' || before?.held === true });
    if (el.value !== '') known.set(el, el.value);
  } else if (before) {
    if (before.held && el.value === '' && !emptied.has(el) && nameOf(el) !== before.name) wasPassword.delete(el);
  } else if (el.type === 'text' && !typedText.has(el) && isKnown(el.value)) {
    // It took over a password box. With what the person typed it is their password; with a value the page chose it is only barred from being a username.
    const theirs = isTyped(el.value);
    wasPassword.set(el, theirs ? { name: nameOf(el), held: true } : { name: null, held: false });
    if (theirs) typedBoxes.set(el, el.value);
  }
}
const noteBoxes = () => inputsIn(document).forEach(noteBox);
// Before the page sees the press that shows a password, and before the first letter goes into a box that may have changed its use.
window.addEventListener('pointerdown', noteBoxes, true);
window.addEventListener('focusin', noteBoxes, true);
window.addEventListener('beforeinput', (e) => {
  const el = origin(e);
  if (!e.isTrusted || !(el instanceof HTMLInputElement)) return;
  noteBox(el);
  edits.set(el, { type: e.inputType, data: e.data, value: el.value, start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
}, true);
/** The person's own edit of a box that held nothing but their own, or Chrome's autofill: a plain event on a box Chrome marks, and any script write takes that mark away. */
function isTheirs(e: Event, el: HTMLInputElement): boolean {
  if (!(e instanceof InputEvent)) return el.matches(':autofill');
  const before = edits.get(el);
  edits.delete(el);
  const all = before?.start === 0 && before.end === before.value.length;
  return byPerson(before, e.inputType, e.data, el.value) && (all || before?.value === typedBoxes.get(el));
}
window.addEventListener('input', (e) => {
  const el = origin(e);
  if (!e.isTrusted || !(el instanceof HTMLInputElement)) return;
  if (el.type !== 'password' && !wasPassword.has(el)) return void typedText.add(el);
  known.set(el, el.value);
  if (el.value === '') emptied.add(el);
  else emptied.delete(el);
  if (takesPassword(el) && isTheirs(e, el)) typedBoxes.set(el, el.value);
}, true);

/** The box holds a password. One that was never seen with a value and has another name by now could be either, so it is neither. */
function takesPassword(el: HTMLInputElement): boolean {
  const was = wasPassword.get(el);
  return el.type === 'password' || (el.type === 'text' && was !== undefined && (was.held || was.name === nameOf(el)));
}
const SAYS_PASSWORD = /pass(word|wd|code|phrase)?(?![a-z])|pwd|psw/i;
const mayNameUser = (el: HTMLInputElement): boolean =>
  el.type !== 'password' && !wasPassword.has(el) && !isKnown(el.value) && !SAYS_PASSWORD.test([el.name, el.id, el.placeholder].join(' '));
const isPassword = (el: unknown): el is HTMLInputElement => el instanceof HTMLInputElement && takesPassword(el);
const passwordsIn = (scope: ParentNode) => inputsIn(scope).filter(takesPassword);
const passwordFields = () => passwordsIn(document).filter(visible);
const isUserField = (el: Element): el is HTMLInputElement =>
  el instanceof HTMLInputElement && ['text', 'email', 'tel'].includes(el.type) && mayNameUser(el) && !el.disabled && !el.readOnly && visible(el);

// DESIGN §15.2's bounded keyword heuristic, mirroring FormDetector.kt (Roman-Urdu, Urdu and Arabic words included); the lists live in otp-words.ts.
const camelLower = (text: string) => text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

function fieldText(el: HTMLInputElement): string {
  const parts = [el.name, el.id, el.getAttribute('aria-label') ?? '', el.placeholder];
  for (const id of (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)) parts.push(document.getElementById(id)?.textContent ?? '');
  if (el.labels) for (const label of el.labels) parts.push(label.textContent ?? '');
  return parts.join(' ');
}

/** autocomplete="one-time-code" first, then a named code box (rules in otp-words.ts). */
function isOtpField(el: Element): boolean {
  if (!(el instanceof HTMLInputElement) || el.type === 'password' || el.disabled || el.readOnly || !visible(el)) return false;
  return isCodeBox({
    type: el.type, text: camelLower(foldDigits(fieldText(el))), autocomplete: el.autocomplete,
    inputMode: el.inputMode, pattern: el.getAttribute('pattern') ?? '', maxLength: el.maxLength,
  });
}

const otpFields = (scope: ParentNode) =>
  [...scope.querySelectorAll<HTMLInputElement>('input')].filter((field): field is HTMLInputElement => isOtpField(field));
const formScope = (field: HTMLInputElement): ParentNode => field.form ?? document;

const userBox = (i: HTMLInputElement): UserBox => ({ type: i.type, text: fieldText(i), autocomplete: i.getAttribute('autocomplete') ?? '' });

function usernameFor(pw: HTMLInputElement): HTMLInputElement | null {
  const all = inputsIn(scopeOf(pw));
  const before = all.slice(0, all.indexOf(pw)).filter(isUserField);
  return before[usernameBox(before.map(userBox))] ?? null;
}

function setValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function fillPassword(box: HTMLInputElement, password: string) {
  setValue(box, password);
  typedBoxes.set(box, password);
  known.set(box, password);
}

function fillForm(username: string, password: string, near?: HTMLInputElement): ParentNode {
  const all = passwordFields();
  // From the page menu, never a password box in another form: on a username-only step beside a sign-up form, the chosen box alone is filled.
  const pw = (near && all.find((p) => p === near || usernameFor(p) === near)) ?? all.find((p) => !near || scopeOf(p) === scopeOf(near));
  const user = pw ? usernameFor(pw) : near && isUserField(near) ? near : null;
  if (user && username) setValue(user, username);
  if (pw) fillPassword(pw, password);
  return pw ? scopeOf(pw) : near ? scopeOf(near) : document;
}

/** §15.2: a chosen login's code targets every otp field in that form, never another form on the page. */
function fillCodes(state: TotpState | null, scope: ParentNode) {
  if (!state) return;
  const fields = otpFields(scope);
  // A row of one-digit boxes takes one digit each; often only the first box names itself a code box, so its one-digit neighbours count too.
  const digits = fields.some((f) => f.maxLength === 1)
    ? [...scope.querySelectorAll<HTMLInputElement>('input')].filter((i) => i.maxLength === 1 && ['text', 'tel', 'number'].includes(i.type) && !i.disabled && !i.readOnly && visible(i))
    : [];
  if (digits.length === state.code.length) return digits.forEach((box, i) => setValue(box, state.code[i]!));
  for (const field of fields) if (field.maxLength !== 1) setValue(field, state.code);
}

let menu: HTMLElement | null = null;
let menuField: HTMLInputElement | null = null;
// The page can focus a box itself, and cover and measure the menu. So the menu opens only when the person reached the box, and a click in it
// counts only where it was put and once it has been there in plain sight for a moment, in every frame up to the click.
const SETTLE_MS = 500;
const STALE_MS = 200;
let placed: DOMRect | null = null;
let steadySince = 0;
let seenAt = 0;
/** How the person last reached for something: a press, on this box or its label, or the Tab key. */
let reached: { box: HTMLInputElement | null; tab: boolean; at: number } = { box: null, tab: false, at: -Infinity };
const reachedBy = (el: HTMLInputElement): 'press' | 'tab' | null => {
  const ago = performance.now() - reached.at;
  return reached.tab ? (ago < 500 ? 'tab' : null) : reached.box === el && ago < 1500 ? 'press' : null;
};
let home: Element | null = null;
function inPlace(): boolean {
  if (!menu || !placed || menu.parentNode !== home) return false;
  const now = menu.getBoundingClientRect();
  return (['left', 'top', 'width', 'height'] as const).every((side) => Math.abs(now[side] - placed![side]) < 1);
}
let look: IntersectionObserver | null = null;
/**
 * Intersection Observer v2 reports isVisible=false when the page hides, fades or covers the menu. A gap between two looks is no better: a page that
 * keeps the browser busy could show anything meanwhile.
 */
function judge(looks: IntersectionObserverEntry[]) {
  for (const { isVisible, time } of looks as (IntersectionObserverEntry & { isVisible?: boolean })[]) {
    if (isVisible !== true || !inPlace() || time - seenAt > STALE_MS) steadySince = performance.now();
    if (isVisible === true) seenAt = time;
  }
}
/** One observer reports at most every 100 ms, so a cover could blink between two reports. A new one each frame looks at every frame. */
function watch(host: HTMLElement, list: HTMLElement) {
  if (menu !== host) return;
  judge(look?.takeRecords() ?? []);
  look?.disconnect();
  look = new IntersectionObserver(judge, { trackVisibility: true, delay: 100 } as IntersectionObserverInit);
  look.observe(list);
  requestAnimationFrame(() => watch(host, list));
}
function inPlainSight(item: HTMLElement): boolean {
  judge(look?.takeRecords() ?? []);
  const now = performance.now();
  // The page chooses where the box is, so it could leave a strip of the menu too thin to read at the edge of the window, or a wide piece without the words, which start at the left.
  const r = item.getBoundingClientRect();
  const readable = r.left >= 0 && Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) >= 20 && Math.min(r.right, innerWidth) - Math.max(r.left, 0) >= 60;
  return readable && inPlace() && now - seenAt <= STALE_MS && now - steadySince >= SETTLE_MS;
}

function hideMenu() {
  look?.disconnect();
  look = null;
  menu?.remove();
  menu = null;
  menuField = null;
}

function showMenu(field: HTMLInputElement, items: MenuItem[]) {
  hideMenu();
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const list = document.createElement('div');
  // The page can measure the menu: its width never depends on the names in it, or a page could try out usernames. The Tab key is easily led into a box:
  // reached that way the height is always the same too, however many logins there are.
  list.className = reachedBy(field) === 'press' ? 'menu' : 'menu even';
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    // Drawn by the style sheet, because window.find() searches the text of a closed shadow tree and tells the page.
    const [b, span] = [document.createElement('b'), document.createElement('span')];
    [b.dataset.text, span.dataset.text] = item.text;
    button.ariaLabel = item.text.join(' ').trim();
    button.append(b, ' ', span);
    button.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (e.isTrusted && inPlainSight(button)) item.run();
    });
    list.append(button);
  }
  const parent = (home = layerAround(field) ?? document.documentElement);
  const r = field.getBoundingClientRect();
  const width = Math.max(r.width, 220);
  const style = document.createElement('style');
  style.textContent = `:host { ${PINNED} zoom: ${1 / parent.currentCSSZoom} !important; top: ${r.bottom + 2}px !important; left: ${r.left}px !important; width: ${width}px !important; }${MENU_CSS}`;
  root.append(style, list);
  host.popover = 'manual';
  parent.append(host);
  host.showPopover();
  menu = host;
  menuField = field;
  placed = host.getBoundingClientRect();
  steadySince = performance.now();
  watch(host, list);
}

const wordsOf = (button: Element) => (button instanceof HTMLInputElement ? button.value : button.textContent ?? '');

/** The boxes of the field's form that take a new password, when the field is one of them and none has been typed in. */
function newBoxesOf(field: HTMLInputElement): HTMLInputElement[] {
  const scope = scopeOf(field);
  const boxes = passwordsIn(scope).filter(visible);
  const buttons = elementsIn(scope).filter((el) => el.matches('button, input:is([type=submit], [type=button]), [role=button]'));
  const sends = (el: Element) => (el as HTMLButtonElement).type === 'submit';
  const words = [...buttons.filter(sends), ...buttons.filter((el) => !sends(el))].map(wordsOf);
  const form = scope instanceof HTMLFormElement ? ['id', 'name', 'action'].map((a) => scope.getAttribute(a) ?? '') : [];
  const chosen = newPasswordBoxes(boxes.map((b) => ({ autocomplete: b.getAttribute('autocomplete') ?? '', text: fieldText(b) })), pageMakesAccount([...words, ...form, location.pathname])).map((i) => boxes[i]!);
  return chosen.includes(field) && chosen.every((b) => b.value === '') ? chosen : [];
}

function suggestion(field: HTMLInputElement): MenuItem[] {
  const boxes = newBoxesOf(field);
  const length = suggestionLength(boxes.map((b) => b.maxLength));
  if (boxes.length === 0 || length === null) return [];
  return [{
    text: ['Use a strong password', ''],
    run: async () => {
      const password = generatePassword(length);
      // Held before it is filled: if the site takes it and this page goes away, it is not lost.
      const held = await send<boolean>({ type: 'capture', username: accountName(boxes[0]!, scopeOf(field)), password, suggested: true });
      hideMenu();
      if (!held) return;
      for (const box of boxes) fillPassword(box, password);
    },
  }];
}

async function offerLogins(field: HTMLInputElement) {
  const found = await send<Candidates>({ type: 'candidates' });
  if (!found || focused() !== field || field.value !== '') return;
  const items: MenuItem[] = found.locked ? [{ text: ['Strongroom is locked', 'Click to unlock'], run: () => void send({ type: 'openPopup' }) }] : found.rows.map((row) => ({
    text: [row.name, row.username],
    run: async () => {
      const creds = await send<{ username: string; password: string; code: TotpState | null }>({ type: 'fill', id: row.id });
      hideMenu();
      if (creds) fillCodes(creds.code, fillForm(creds.username, creds.password, field));
    },
  }));
  if (!found.noVault) items.push(...suggestion(field)); // with no vault there is nowhere to keep one
  if (items.length > 0) showMenu(field, items);
}

async function offerCodes(field: HTMLInputElement) {
  const found = await send<Candidates>({ type: 'candidates' });
  if (!found || focused() !== field || field.value !== '') return;
  if (found.locked) return showMenu(field, [{ text: ['Strongroom is locked', 'Click to unlock'], run: () => void send({ type: 'openPopup' }) }]);
  const coded = found.rows.filter((row) => row.totp);
  if (coded.length === 0) return;
  // No code is shown before the pick: this menu opens on any press the page can invite.
  showMenu(field, coded.map((row) => ({
    text: ['Use code', `· ${row.name}`],
    run: async () => {
      const current = await send<TotpState | null>({ type: 'totpCode', id: row.id });
      const scope = formScope(field);
      hideMenu();
      if (current) fillCodes(current, scope);
    },
  })));
}

window.addEventListener('pointerdown', (e) => {
  if (!e.isTrusted) return;
  const el = origin(e);
  const label = el instanceof Element ? el.closest('label')?.control : null;
  const box = el instanceof HTMLInputElement ? el : label instanceof HTMLInputElement ? label : null;
  reached = { box, tab: false, at: performance.now() };
  if (box && focused() === box && menuField !== box) offerFor(box); // it had the caret already, so no focus event follows
}, true);
window.addEventListener('keydown', (e) => {
  if (e.isTrusted) reached = { box: null, tab: e.key === 'Tab', at: performance.now() };
}, true);
document.addEventListener('focusin', (e) => {
  const el = origin(e);
  if (el instanceof HTMLInputElement && reachedBy(el)) offerFor(el);
});
function offerFor(el: HTMLInputElement) {
  if (!visible(el)) return;
  if (isOtpField(el)) return void offerCodes(el);
  const isLoginField = takesPassword(el) || (isUserField(el) && (el.autocomplete.includes('username') || passwordFields().some((p) => usernameFor(p) === el)));
  if (isLoginField) void offerLogins(el);
}
document.addEventListener('focusout', (e) => origin(e) === menuField && hideMenu());
document.addEventListener('input', (e) => origin(e) === menuField && hideMenu(), true);
document.addEventListener('keydown', (e) => e.key === 'Escape' && hideMenu(), true);
window.addEventListener('scroll', hideMenu, true);
window.addEventListener('resize', hideMenu);

// Email first: the step with the password often shows no username, so the last email or username typed on this page names the account.
let lastName = '';
const noteName = (el: EventTarget | undefined) => {
  if (el instanceof HTMLInputElement && isUserField(el) && el.value.trim() !== '' && namesUser(userBox(el))) lastName = el.value;
};
window.addEventListener('focusout', (e) => noteName(origin(e)), true);
// On a page of its own, the password step carries the email along in a hidden or read-only box.
const carried = (scope: ParentNode) => carriedEmail(inputsIn(scope).filter((i) => i.type === 'hidden' || i.readOnly).map((i) => ({ name: `${i.name} ${i.id}`, value: i.value })));

/** The first of these that is there and is not a password typed on this page. */
const firstName = (...names: (string | undefined)[]) => names.find((n) => n && !isKnown(n)) ?? '';
const accountName = (pw: HTMLInputElement, scope: ParentNode) => firstName(usernameFor(pw)?.value, namedUsername(scope), lastName, carried(scope));

type SignIn = { username: string; password: string; change: boolean; current?: string };
let lastReport = { value: '', at: 0 };
// A change-password page often keeps the account name in a hidden autocomplete=username box rather than a visible one.
const namedUsername = (scope: ParentNode) => inputsIn(scope)
  .find((i) => i.value && mayNameUser(i) && (i.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).includes('username'))?.value ?? '';
/** The password capture-rules.ts picks from the form's password boxes: on a change form the new one, never the current one. */
function signInOf(scope: ParentNode): SignIn | null {
  noteBoxes();
  const boxes = passwordsIn(scope);
  const chosen = passwordToSave(boxes.map((b) => ({ value: b.value, autocomplete: b.getAttribute('autocomplete') ?? '', typed: holdsTyped(b) })));
  const pw = chosen && boxes[chosen.index];
  if (!pw) return null;
  const current = chosen.current === undefined ? {} : { current: boxes[chosen.current].value };
  // A change form without a username is told by its current password instead (service.ts): a name found elsewhere could be another account's.
  const username = chosen.change ? firstName(usernameFor(pw)?.value, namedUsername(scope)) : accountName(pw, scope);
  return { username, password: pw.value, change: chosen.change, ...current };
}
function report(signIn: SignIn | null) {
  if (!signIn || (signIn.password === lastReport.value && Date.now() - lastReport.at < 2000)) return;
  lastReport = { value: signIn.password, at: Date.now() };
  void send({ type: 'capture', ...signIn });
}

// A link that leads somewhere is no button; one that only runs the page's script is.
const BUTTONS = 'button, input:is([type=submit], [type=button], [type=image]), [role=button], a:is(:not([href]), [href="#"], [href^="javascript:"])';
/** The button a click pressed, or the bare element whose own words say it sends the form. */
function pressed(target: Element): Element | null {
  const button = target.closest(BUTTONS);
  if (button || target.closest('a, label')) return button;
  return [target, target.parentElement].find((el) => el && saysSubmit(el.textContent ?? '')) ?? null;
}

/** Buttons that have shown a password: the next press hides it again, and that is no sign-in either. */
const eyes = new WeakSet<Element>();
/** An eye by its own words or label: a page can draw a new button on every press, which `eyes` does not know. */
const isEye = (button: Element) => {
  const words = [wordsOf(button), button.getAttribute('aria-label') ?? '', button.getAttribute('title') ?? ''];
  return words.some(saysEye) && !words.some(saysSubmit);
};

// A script's own el.click() or synthetic key event is not a sign-in; only the person's real input counts.
// On window, registered at document_start, so a page that stops the event in its own early capture listener cannot hide the sign-in.
window.addEventListener('submit', (e) => {
  if (e.isTrusted && e.target instanceof HTMLFormElement) report(signInOf(e.target));
}, true);
window.addEventListener('keydown', (e) => {
  const el = origin(e);
  if (e.key === 'Enter') noteName(el);
  if (e.isTrusted && e.key === 'Enter' && isPassword(el)) report(signInOf(scopeOf(el)));
}, true);
window.addEventListener('click', (e) => {
  const el = origin(e);
  const button = e.isTrusted && el instanceof Element ? pressed(el) : null;
  if (!button || eyes.has(button)) return;
  // Read before the page's own listeners run, which may clear the form or leave; sent after them, because a press that only shows the password is no sign-in. Hiding it again is no reason to skip: many pages do that as they send it.
  const scope = scopeOf(button);
  const signIn = signInOf(scope);
  if (!signIn) return;
  const boxes = passwordsIn(scope).map((el) => ({ el, type: el.type, value: el.value }));
  const eye = isEye(button);
  setTimeout(() => {
    const texts = inputsIn(document).filter((i) => i.type === 'text' && i.value !== '').map((i) => i.value);
    const shown = boxes.some(({ el, type, value }) => (type === 'password' && el.type !== type) || (!el.isConnected && texts.includes(value)));
    // The words alone are not enough: "Show" can open what the password is for. And only in the same box does what was typed still count when it is sent.
    const hidden = eye && boxes.some(({ el, type }) => type !== 'password' && el.type === 'password' && el.isConnected);
    if (!shown && !hidden) report(signIn);
    else if (shown && !saysSubmit(wordsOf(button))) eyes.add(button); // "Continue" can show it for a last look, and sends it next time
  });
}, true);

// The popup names a login by id only; the worker then checks the page this script is really running on.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'fillForm') return;
  void send<{ username: string; password: string; code: TotpState | null }>({ type: 'fill', id: String(message.id) }).then((creds) => {
    if (creds) fillCodes(creds.code, fillForm(creds.username, creds.password));
    sendResponse({ filled: creds !== null });
  });
  return true;
});
export {};
