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
const arrange = (items) => AiLayout.arrange({ bg: '#ffffff', items }, (its) => its.map(({ x, w, h }) => ({ x, w, h })), 1).items;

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

// ---- words that can be read (phone test of 2026-12-29) ----
const { contrastRatio } = require('../image-maths.js');

// A stand-in for the page's own measuring: a letter is half the text size wide, a line 1.13 high, words wrap at the box.
const measureOn = (a) => (items) => items.map((i) => {
  if (i.type !== 'text') return { x: i.x, w: i.w, h: i.h };
  const em = i.size * Math.min(1, 1 / a) * 0.5, lines = [];
  for (const word of i.text.split(' ')) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && longer.length * em <= i.w) lines[lines.length - 1] = longer; else lines.push(word);
  }
  const w = Math.max(...lines.map((l) => l.length)) * em, free = (i.w - w) / 2;
  return { x: i.x + (i.align === 'left' ? -free : i.align === 'right' ? free : 0), w, h: lines.length * i.size * Math.min(a, 1) * 1.13 };
});
// Is this point of the page on the shape? (a: page width / height)
const isOn = (s, px, py, a) => {
  const dx = (px - s.x) * a, dy = py - s.y, r = Math.min(s.w * a, s.h) / 2;
  if (s.type === 'circle') return Math.hypot(dx, dy) < r;
  if (s.type === 'star') {
    const step = Math.PI / 5, turn = Math.abs(((Math.atan2(dx, -dy) + 11 * step) % (2 * step)) - step); // from a point (step) to a notch (0)
    const [nx, ny, tx, ty] = [0.45 * r, 0, r * Math.cos(step), r * Math.sin(step)], d = Math.hypot(dx, dy);
    return (tx - nx) * (d * Math.sin(turn) - ny) - (ty - ny) * (d * Math.cos(turn) - nx) > 0;
  }
  const c = 2 * (s.round || 0) * r, x = Math.abs(dx) - s.w * a / 2, y = Math.abs(dy) - s.h / 2;
  return x < 0 && y < 0 && (x <= -c || y <= -c || Math.hypot(x + c, y + c) < c);
};
const grid = (b, n, m) => Array.from({ length: n * m }, (_, k) => [b.x + b.w * ((k % n + 0.5) / n - 0.5), b.y + b.h * ((Math.floor(k / n) + 0.5) / m - 0.5)]);
// Looks at the finished page point by point, as an eye would: which words cannot be read, and which shapes bite into a box with words.
function faults({ bg, items }, a) {
  const out = [], at = measureOn(a)(items), shapes = items.filter((i) => !['text', 'line'].includes(i.type));
  const texts = items.filter((i) => i.type === 'text');
  items.forEach((t, n) => {
    if (t.type !== 'text') return;
    const w = { ...at[n], y: t.y };
    if (w.x - w.w / 2 < -1e-6 || w.x + w.w / 2 > 1 + 1e-6) out.push(`"${t.text}" runs off the page`);
    for (const [px, py] of grid(w, 40, 9)) {
      const on = shapes.filter((s) => isOn(s, px, py, a)).at(-1);
      if (on && items.indexOf(on) > n) { out.push(`a ${on.type} covers "${t.text}"`); break; }
      const under = on ? on.fill : bg;
      if (contrastRatio(t.fill, under) < 3) { out.push(`"${t.text}" is ${t.fill} on ${under}`); break; }
    }
  });
  const inner = (s) => (s.type === 'star' ? { ...s, type: 'circle', w: s.w * 0.45, h: s.h * 0.45 } : s);
  const words = (s) => texts.some((t) => isOn(inner(s), at[items.indexOf(t)].x, t.y, a));
  for (const s of shapes) for (const box of shapes.slice(0, shapes.indexOf(s))) {
    if (words(s) || !words(box)) continue;
    const pts = grid(s, 40, 40).filter(([x, y]) => isOn(s, x, y, a)), hit = pts.filter(([x, y]) => isOn(box, x, y, a)).length;
    if (hit > pts.length * 0.02 && hit < pts.length * 0.98) out.push(`a ${s.type} bites into the box of the words`);
  }
  return out;
}
const tidy = (layout, a = 1) => AiLayout.arrange(layout, measureOn(a), a);

const PAGE_RECT = { type: 'rect', x: 0.5, y: 0.5, w: 1, h: 1 };

// The flyer of 2026-12-29, "red mug sale, 20 percent off, Saturday 10 am", measured from its picture.
const flyer = () => {
  const white = { fill: '#ffffff', align: 'center', w: 0.8 };
  return { bg: '#ffffff', items: [
    { type: 'rect', x: 0.5, y: 0.5, w: 0.6, h: 0.6, fill: '#d32f2f', round: 0.1 },
    { type: 'circle', x: 0.2, y: 0.2, w: 0.12, h: 0.12, fill: '#ffffff' },
    { type: 'text', x: 0.5, y: 0.344, h: 0.15, text: 'Red Mug Sale', size: 0.11, font: 'Playfair Display', bold: true, ...white },
    { type: 'line', x: 0.5, y: 0.425, w: 0.5, h: 0, stroke: 0.005, fill: '#ffffff' },
    { type: 'text', x: 0.5, y: 0.494, h: 0.12, text: '20% OFF', size: 0.097, font: 'Playfair Display', bold: true, ...white },
    { type: 'text', x: 0.5, y: 0.65, h: 0.08, text: 'Saturday 10 AM', size: 0.07, font: 'Jost', ...white },
  ] };
};

test('the flyer: the title comes inside its red box in its own white, and the white circle no longer bites the corner', () => {
  assert.deepEqual(faults(flyer(), 1), ['"Red Mug Sale" is #ffffff on #ffffff', 'a circle bites into the box of the words'], 'as it was on the phone');
  const out = tidy(flyer());
  assert.deepEqual(faults(out, 1), []);
  const title = out.items.find((i) => i.text === 'Red Mug Sale'), box = out.items.find((i) => i.type === 'rect');
  assert.equal(title.fill, '#ffffff');
  assert.ok(title.size > 0.11 * 0.8, 'no smaller than it has to be');
  assert.deepEqual([box.x, box.y, box.w, box.h, box.fill], [0.5, 0.5, 0.6, 0.6, '#d32f2f'], 'the box is as it was');
  assert.deepEqual(out.items.filter((i) => /OFF|AM/.test(i.text)), flyer().items.slice(4).map((i) => ({ ...i, h: measureOn(1)([i])[0].h })), 'the other lines too');
});

test('words that cannot be read where they are get a colour that can, also across two colours', () => {
  const one = (fill, ...shapes) => tidy({ bg: '#ffffff', items: [...shapes, { ...say(0.5, 0.1, { fill, size: 0.08, text: 'Open on Sunday morning' }) }] });
  const half = { type: 'rect', x: 0.25, y: 0.5, w: 0.5, h: 1, fill: '#111111' };
  for (const out of [one('#fff8c5'), one('#222222', { ...PAGE_RECT, fill: '#101820' }), one('#ffffff', half), one('#111111', half)]) assert.deepEqual(faults(out, 1), []);
  // three bands no single colour reads on: the words get a plain box of their own
  const bands = ['#000000', '#767676', '#ffffff'].map((fill, n) => ({ type: 'rect', x: 0.5, y: 0.47 + n * 0.03, w: 1, h: 0.03, fill }));
  assert.deepEqual(faults(one('#ffffff', ...bands), 1), []);
});

test('words are never under a shape, and a drawing inside a box stays in front of it', () => {
  const card = { type: 'rect', x: 0.5, y: 0.5, w: 0.8, h: 0.8, fill: '#ffe8cc' }, star = { type: 'star', x: 0.5, y: 0.75, w: 0.2, h: 0.2, fill: '#d32f2f' };
  const under = tidy({ bg: '#ffffff', items: [say(0.3, 0.1, { size: 0.06 }), card, star] });
  assert.deepEqual(faults(under, 1), []);
  assert.deepEqual(under.items.map((i) => i.type), ['rect', 'text', 'star']);
});

test('one long word wider than the page gets smaller until all of it is on the page', () => {
  assert.deepEqual(faults(tidy({ bg: '#ffffff', items: [say(0.5, 0.3, { size: 0.3, text: 'Congratulations' })] }), 1), []);
});

test('on any reply, on any page shape, all words can be read and no shape bites into a box of words', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const colours = ['#ffffff', '#000000', '#d32f2f', '#ffd43b', '#1864ab', '#767676', '#fff0f6', '#2b8a3e'];
  for (let k = 0; k < 1500; k++) {
    const a = pick([1, 0.5625, 1.7778, 0.7071]);
    const items = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => {
      const w = 0.1 + rnd() * 0.9, h = 0.05 + rnd() * 0.6, type = pick(['text', 'text', 'rect', 'circle', 'star']);
      const o = { type, w, h, x: w / 2 + rnd() * (1 - w), y: h / 2 + rnd() * (1 - h), fill: pick(colours) };
      if (type === 'text') Object.assign(o, { text: pick(['Sale', 'Red Mug Sale', 'Saturday 10 AM at the old market hall', 'Congratulations']), size: 0.02 + rnd() * 0.15, align: pick(['left', 'center', 'right']) });
      if (type === 'rect') o.round = pick([0, 0.1, 0.5]);
      return o;
    });
    const layout = { bg: pick(colours), items }, out = tidy(layout, a);
    assert.deepEqual(faults(out, a), [], `case ${k}: ${JSON.stringify(layout)}`);
    assert.deepEqual(out.items.filter((i) => i.text).map((i) => i.text).sort(), items.filter((i) => i.text).map((i) => i.text).sort(), 'no words are lost');
  }
});

test('the page arranges every reply with its real text sizes before showing it', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8');
  assert.match(app, /AiLayout\.arrange\(reply, measureItems, W \/ H\)/);
  assert.match(app, /const measureItems = items => buildItems\(\{ items \}\)/);
  assert.match(app, /applyLayout\(layout\)/);
});
