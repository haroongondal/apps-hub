const test = require('node:test');
const assert = require('node:assert/strict');
const AiLayout = require('../ai-layout.js');

// A chat completion whose one tool call carries the arguments as a JSON string, as Groq sends them.
const reply = (input, name = 'make_layout') => ({
  choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name, arguments: JSON.stringify(input) } }] }, finish_reason: 'tool_calls' }],
});
const text = (o = {}) => ({ type: 'text', x: 0.5, y: 0.5, w: 0.8, h: 0.2, text: 'Hi', size: 0.08, ...o });

test('parses a good tool_use reply', () => {
  const items = [
    text({ font: 'Jost', bold: true, italic: false, align: 'center', fill: '#112233' }),
    { type: 'rect', x: 0.5, y: 0.9, w: 1, h: 0.2, fill: '#ffd43b', round: 0.1 },
  ];
  const out = AiLayout.parseReply(reply({ bg: '#eeeeee', items }));
  assert.equal(out.bg, '#eeeeee');
  assert.equal(out.items.length, 2);
  assert.deepEqual(out.items[0], items[0]);
  assert.deepEqual(out.items[1], items[1]);
});

test('repairs bad colours', () => {
  const items = ['red', '#fff', 'url(x)'].map((fill) => ({ type: 'rect', x: 0.5, y: 0.5, w: 0.2, h: 0.2, fill }));
  const out = AiLayout.parseReply(reply({ bg: 'blue', items }));
  assert.equal(out.bg, '#ffffff');
  assert.deepEqual(out.items.map((i) => i.fill), ['#1d2433', '#1d2433', '#1d2433']);
});

test('replaces unknown fonts with Atkinson Hyperlegible Next', () => {
  const out = AiLayout.parseReply(reply({ bg: '#ffffff', items: [text({ font: 'Comic Sans' }), text({ font: 'Jost' })] }));
  assert.equal(out.items[0].font, 'Atkinson Hyperlegible Next');
  assert.equal(out.items[1].font, 'Jost');
});

test('clamps numbers', () => {
  const out = AiLayout.parseReply(reply({
    bg: '#ffffff',
    items: [text({ x: 4, y: -2, size: 2 }), { type: 'rect', x: 0.5, y: 0.5, w: 0.2, h: 0.2, round: 9 }, { type: 'line', x: 0.5, y: 0.5, w: 0.5, h: 0, stroke: 5 }],
  }));
  assert.equal(out.items[0].x, 0.6); // centre pulled in so the 0.8 wide text stays on the page
  assert.equal(out.items[0].y, 0.1);
  assert.equal(out.items[0].size, 0.3);
  assert.equal(out.items[1].round, 0.5);
  assert.equal(out.items[2].stroke, 0.05);
});

test('cuts to 30 items and 300 characters of text', () => {
  const items = Array.from({ length: 40 }, () => text({ text: 'x'.repeat(500) }));
  const out = AiLayout.parseReply(reply({ bg: '#ffffff', items }));
  assert.equal(out.items.length, 30);
  assert.equal(out.items[0].text.length, 300);
});

test('drops unknown item types', () => {
  const out = AiLayout.parseReply(reply({ bg: '#ffffff', items: [{ type: 'image', x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, null, 'x', text()] }));
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].type, 'text');
});

test('throws "The reply had no layout. Try again." when there is no tool call', () => {
  const msg = 'The reply had no layout. Try again.';
  assert.throws(() => AiLayout.parseReply({ choices: [{ message: { role: 'assistant', content: 'Sure!' } }] }), { message: msg });
  assert.throws(() => AiLayout.parseReply(reply({ bg: '#fff', items: [] }, 'other_tool')), { message: msg });
  assert.throws(() => AiLayout.parseReply(reply({ bg: '#fff' })), { message: msg });
  assert.throws(() => AiLayout.parseReply({ choices: [{ message: { tool_calls: [{ function: { name: 'make_layout', arguments: '{oops' } }] } }] }), { message: msg });
  assert.throws(() => AiLayout.parseReply(null), { message: msg });
});

test('buildRequest offers the tool and names the page size', () => {
  const b = AiLayout.buildRequest('  a poster  ', 1080, 1350);
  assert.equal(b.model, AiLayout.MODEL);
  assert.equal(b.model, 'openai/gpt-oss-120b');
  assert.equal(b.tools.length, 1);
  assert.equal(b.tools[0].type, 'function');
  assert.equal(b.tools[0].function.name, 'make_layout');
  assert.equal(b.tools[0].function.parameters.type, 'object');
  const system = b.messages[0].content;
  assert.equal(b.messages[0].role, 'system');
  assert.ok(system.includes('1080×1350'));
  assert.ok(system.includes('make_layout'));
  for (const f of AiLayout.FONTS) assert.ok(system.includes(f));
  assert.deepEqual(b.messages[1], { role: 'user', content: 'a poster' });
  assert.ok(!('temperature' in b));
});

test('throws when no item survives the cleaning', () => {
  const msg = 'The reply had no layout. Try again.';
  assert.throws(() => AiLayout.parseReply(reply({ bg: '#000000', items: [{ type: 'image' }] })), { message: msg });
  assert.throws(() => AiLayout.parseReply(reply({ bg: '#000000', items: [] })), { message: msg });
  assert.throws(() => AiLayout.parseReply(reply({ bg: '#000000', items: [text({ text: '   ' }), text({ text: '' })] })), { message: msg });
});

test('marks its own messages as plain', () => {
  assert.throws(() => AiLayout.parseReply(null), { plain: true });
});

test('keeps every item fully inside the page', () => {
  const out = AiLayout.parseReply(reply({
    bg: '#ffffff',
    items: [{ type: 'rect', x: 1, y: 0.5, w: 1, h: 0.2 }, { type: 'rect', x: 0, y: 0, w: 0.5, h: 0.5 }, { type: 'line', x: 1, y: 1, w: 0.4, h: 0.1 }],
  }));
  for (const i of out.items) {
    assert.ok(i.x - i.w / 2 >= 0 && i.x + i.w / 2 <= 1, 'x range');
    assert.ok(i.y - i.h / 2 >= 0 && i.y + i.h / 2 <= 1, 'y range');
  }
  assert.deepEqual([out.items[0].x, out.items[1].x, out.items[1].y], [0.5, 0.25, 0.25]);
});

test('cuts text by characters, not by UTF-16 halves', () => {
  const out = AiLayout.parseReply(reply({ bg: '#ffffff', items: [text({ text: 'a'.repeat(299) + '😀😀' })] }));
  assert.equal(out.items[0].text, 'a'.repeat(299) + '😀');
});

test('the four AI hub states say what to do and which app the button opens, in plain words', () => {
  assert.deepEqual(AiLayout.hubNeeded('hubmissing'), { message: 'AI needs AI hub.', button: 'Install AI hub', open: 'store' });
  assert.deepEqual(AiLayout.hubNeeded('update'), { message: 'AI hub needs an update.', button: 'Update AI hub', open: 'store' });
  assert.deepEqual(AiLayout.hubNeeded('notallowed'), { message: 'AI hub has not allowed Design Editor yet.', button: 'Allow Design Editor in AI hub', open: 'aihub' });
  assert.deepEqual(AiLayout.hubNeeded('nokey'), { message: 'AI hub has no key yet.', button: 'Add a key in AI hub', open: 'aihub' });
  assert.equal(AiLayout.hubNeeded('timeout'), null);
  assert.equal(AiLayout.hubNeeded('constructor'), null);
});

test('the phone page tells the owner the description goes to Groq or Gemini, whichever AI hub uses for chat', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '../mobile.html'), 'utf8');
  const line = html.match(/<p class="hint">AI runs through AI hub\.[^<]*<\/p>/)?.[0] ?? '';
  for (const word of ['Groq', 'Gemini', 'whichever AI hub uses']) assert.ok(line.includes(word), word);
});

// ---- arrange: what the reply got wrong is put right before it reaches the page (review of 2026-12-27) ----
const top = (i) => i.y - i.h / 2, bottom = (i) => i.y + i.h / 2;
const besides = (a, b) => Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 1e-9;
const apart = (a, b) => besides(a, b) || top(b) >= bottom(a) - 1e-9 || top(a) >= bottom(b) - 1e-9;
const say = (y, h, o = {}) => ({ type: 'text', x: 0.5, y, w: 0.8, h, text: 'Hi', size: 0.05, fill: '#111111', ...o });
const rule = (y, o = {}) => ({ type: 'line', x: 0.5, y, w: 0.5, h: 0, stroke: 0.005, fill: '#111111', ...o });
const arrange = (items) => AiLayout.arrange({ bg: '#ffffff', items }, items.map((i) => i.h)).items;

test('a line through the subtitle moves beside it, and a card with an empty half is spread over the page', () => {
  const [title, sub, line, date] = arrange([say(0.12, 0.1), say(0.24, 0.06), rule(0.245), say(0.36, 0.05)]);
  for (const t of [title, sub, date]) assert.ok(apart(line, t), 'the line crosses no text');
  assert.ok(title.y < sub.y && sub.y < date.y, 'same order');
  const above = top(title), below = 1 - bottom(date);
  assert.ok(Math.abs(above - below) < 0.05, `even space above ${above} and below ${below}`);
  assert.ok(bottom(date) - top(title) > 0.4, 'spread, not only moved');
});

test('texts printed over each other are moved apart, with the badge behind each', () => {
  const badge = { type: 'rect', x: 0.5, y: 0.5, w: 0.4, h: 0.12, fill: '#ffd43b' };
  const [a, b, pill, c] = arrange([say(0.42, 0.12), say(0.62, 0.1), badge, say(0.5, 0.08, { w: 0.36 })]);
  for (const [p, q] of [[a, b], [a, c], [b, c]]) assert.ok(apart(p, q));
  assert.ok(Math.abs(pill.y - c.y) < 1e-9, 'the badge went along');
});

test('text too tall for the page gets smaller until it fits', () => {
  const out = arrange([say(0.3, 0.4), say(0.5, 0.4), say(0.7, 0.4)]);
  for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) assert.ok(apart(out[i], out[j]));
  assert.ok(out.every((i) => i.size < 0.05 && top(i) >= 0 && bottom(i) <= 1));
  const [alone] = arrange([say(0.5, 1.4)]);
  assert.ok(alone.size < 0.05 && alone.h <= 1, 'one text on its own too');
});

test('a good layout is left exactly as it is, and a header stays at the top of the page', () => {
  const good = [{ type: 'rect', x: 0.5, y: 0.5, w: 1, h: 1, fill: '#eeeeee' }, say(0.2, 0.12), rule(0.32), say(0.5, 0.2), say(0.84, 0.06)];
  assert.deepEqual(arrange(good), good);
  const head = { type: 'rect', x: 0.5, y: 0.12, w: 1, h: 0.24, fill: '#1d2433' };
  const out = arrange([head, say(0.12, 0.1), say(0.32, 0.06), say(0.42, 0.06)]);
  assert.deepEqual([out[0].y, out[1].y], [0.12, 0.12]);
  assert.ok(Math.abs((top(out[2]) - 0.24) - (1 - bottom(out[3]))) < 0.06, 'the rest is even in the space under it');
});

test('any reply comes out with nothing off the page, no text over text and no line through text', () => {
  let seed = 9;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 2000; k++) {
    const items = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => {
      const h = 0.03 + rnd() * 0.2, w = 0.3 + rnd() * 0.7, x = w / 2 + rnd() * (1 - w), y = h / 2 + rnd() * (1 - h);
      const r = rnd();
      return r < 0.6 ? say(y, h, { x, w }) : r < 0.8 ? rule(rnd(), { x, w }) : { type: rnd() < 0.5 ? 'rect' : 'circle', x, y, w, h, fill: '#ffd43b' };
    });
    const out = arrange(items);
    const texts = out.filter((i) => i.type === 'text');
    assert.equal(texts.length, items.filter((i) => i.type === 'text').length, 'no words are lost');
    for (const i of out) assert.ok(top(i) >= -1e-9 && bottom(i) <= 1 + 1e-9, `case ${k}: off the page`);
    for (let a = 0; a < texts.length; a++) for (let b = 0; b < a; b++) assert.ok(apart(texts[a], texts[b]), `case ${k}: text over text`);
    for (const l of out) if (l.type === 'line') for (const t of texts) assert.ok(apart(l, t), `case ${k}: line through text`);
  }
});

test('the page arranges every reply with the real text heights before showing it', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8');
  assert.match(app, /AiLayout\.arrange\(reply, buildItems\(reply\)\.map\(o => o\.getScaledHeight\(\) \/ H\)\)/);
  assert.match(app, /applyLayout\(layout\)/);
});
