// Pure request and reply handling for "Design with AI". No DOM, no Node API:
// it loads as a plain <script> (globalThis.AiLayout) and through require() in node --test.
(function (root) {
  const MODEL = 'openai/gpt-oss-120b'; // Groq's; the Mac swaps in the model of whichever key it uses (its own ai-keys.js), the phone's AI hub picks the model
  const FONTS = ['Atkinson Hyperlegible Next', 'Jost', 'Playfair Display', 'Dancing Script', 'Noto Naskh Arabic'];
  const TYPES = ['text', 'rect', 'circle', 'star', 'line'];
  const ALIGNS = ['left', 'center', 'right'];
  const MAX_ITEMS = 30;
  const MAX_TEXT = 300;
  const TOOL = 'make_layout';
  const DEFAULT_FILL = '#1d2433';
  const DEFAULT_BG = '#ffffff';
  // plain: true marks a message written for the person, so the page may show it as is
  const noLayout = () => Object.assign(new Error('The reply had no layout. Try again.'), { plain: true });

  const fraction = { type: 'number', minimum: 0, maximum: 1 };
  const INPUT_SCHEMA = {
    type: 'object',
    properties: {
      bg: { type: 'string', description: 'Page background as #rrggbb.' },
      items: {
        type: 'array',
        maxItems: MAX_ITEMS,
        description: 'Elements in paint order, back to front.',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: TYPES },
            x: { ...fraction, description: 'Centre, as a fraction of the page width.' },
            y: { ...fraction, description: 'Centre, as a fraction of the page height.' },
            w: { ...fraction, description: 'Width, as a fraction of the page width.' },
            h: { ...fraction, description: 'Height, as a fraction of the page height.' },
            text: { type: 'string', maxLength: MAX_TEXT },
            size: { type: 'number', minimum: 0.01, maximum: 0.3, description: 'Font size, as a fraction of the shorter page side.' },
            font: { type: 'string', enum: FONTS },
            bold: { type: 'boolean' },
            italic: { type: 'boolean' },
            align: { type: 'string', enum: ALIGNS },
            fill: { type: 'string', description: 'Colour as #rrggbb. Text colour for text, line colour for a line.' },
            round: { type: 'number', minimum: 0, maximum: 0.5, description: 'Rectangle corner rounding.' },
            stroke: { type: 'number', minimum: 0.002, maximum: 0.05, description: 'Line thickness, as a fraction of the shorter side.' },
          },
          required: ['type', 'x', 'y', 'w', 'h'],
        },
      },
    },
    required: ['bg', 'items'],
  };

  function systemPrompt(W, H) {
    return [
      `You lay out one design page of ${W}×${H} pixels by calling the ${TOOL} tool exactly once. Reply with the tool call only.`,
      'Use only these element types: text, rect, circle, star, line.',
      'Positions and sizes are fractions of the page from 0 to 1: x and y are the centre of the element, w and h its width and height. Text size is a fraction of the shorter page side (0.01 to 0.3).',
      `Fonts: ${FONTS.join(', ')}. Use Playfair Display or Dancing Script for display lines, Jost or Atkinson Hyperlegible Next for the rest. Use Noto Naskh Arabic for Urdu or Arabic text, and only for that.`,
      'Colours are #rrggbb. Make the page legible: strong contrast between text and what lies behind it, a clear title, generous margins, nothing outside the page, and elements listed back to front. Use the whole page with even space, and keep every line clear of the text.',
      `Use at most ${MAX_ITEMS} elements and at most ${MAX_TEXT} characters per text.`,
    ].join('\n');
  }

  // tool_choice stays 'auto': the system prompt asks for the call and parseReply checks it.
  function buildRequest(prompt, W, H) {
    return {
      model: MODEL,
      max_completion_tokens: 8000,
      reasoning_effort: 'low',
      messages: [
        { role: 'system', content: systemPrompt(W, H) },
        { role: 'user', content: String(prompt).trim() },
      ],
      tools: [{ type: 'function', function: { name: TOOL, description: 'Place the elements of the design on the page.', parameters: INPUT_SCHEMA } }],
      tool_choice: 'auto',
    };
  }

  const num = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  const colour = (v, def) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : def);

  function cleanItem(raw) {
    if (!raw || typeof raw !== 'object' || !TYPES.includes(raw.type)) return null;
    const w = num(raw.w, 0, 1, 0.2), h = num(raw.h, 0, 1, 0.2);
    // x and y are the centre (a line's bounding box too), so the whole item stays on the page
    const item = { type: raw.type, x: num(raw.x, w / 2, 1 - w / 2, 0.5), y: num(raw.y, h / 2, 1 - h / 2, 0.5), w, h };
    item.fill = colour(raw.fill, DEFAULT_FILL);
    if (raw.type === 'text') {
      const text = typeof raw.text === 'string' ? Array.from(raw.text).slice(0, MAX_TEXT).join('') : '';
      if (!text.trim()) return null;
      item.text = text;
      item.size = num(raw.size, 0.01, 0.3, 0.06);
      item.font = FONTS.includes(raw.font) ? raw.font : FONTS[0];
      item.bold = raw.bold === true;
      item.italic = raw.italic === true;
      item.align = ALIGNS.includes(raw.align) ? raw.align : 'left';
    } else if (raw.type === 'rect' && raw.round !== undefined) {
      item.round = num(raw.round, 0, 0.5, 0);
    } else if (raw.type === 'line') {
      item.stroke = num(raw.stroke, 0.002, 0.05, 0.005);
    }
    return item;
  }

  // reply is the parsed JSON of a chat completion. The tool's arguments arrive as a JSON string.
  function parseReply(reply) {
    const calls = reply && reply.choices && reply.choices[0] && reply.choices[0].message && reply.choices[0].message.tool_calls;
    const call = Array.isArray(calls) ? calls.find((c) => c && c.function && c.function.name === TOOL) : undefined;
    let input;
    try { input = call && JSON.parse(call.function.arguments); } catch { input = undefined; }
    if (!input || typeof input !== 'object' || !Array.isArray(input.items)) throw noLayout();
    const items = input.items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean);
    if (!items.length) throw noLayout();
    return { bg: colour(input.bg, DEFAULT_BG), items };
  }

  // ---- arrange: the checks a reply needs before it is a design. Every number is a fraction of the page. ----
  const GAP = 0.02, EDGE = 0.04;
  const top = (i) => i.y - i.h / 2, bottom = (i) => i.y + i.h / 2;
  const apart = (a, b) => Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || top(b) >= bottom(a) || top(a) >= bottom(b);
  const holds = (shape, i) => Math.abs(shape.x - i.x) <= shape.w / 2 && Math.abs(shape.y - i.y) <= shape.h / 2;
  const isText = (i) => i.type === 'text', isLine = (i) => i.type === 'line', isShape = (i) => !isText(i) && !isLine(i);
  const clear = (items) => {
    const texts = items.filter(isText);
    return texts.every((t, n) => items.every((i) => i === t || isShape(i) || (isText(i) && texts.indexOf(i) < n) || apart(t, i)));
  };

  // No text over text: each goes under the one it covers; if that runs off the page, over it, from the bottom up; if that
  // does not fit either, all the text gets a little smaller. A shape behind one text only (a badge, a button) goes along.
  function separate(items) {
    const texts = items.filter(isText);
    const behind = new Map(texts.map((t) => [t, []]));
    for (const s of items.filter(isShape)) { const on = texts.filter((t) => holds(s, t)); if (on.length === 1) behind.get(on[0]).push(s); }
    const from = new Map(texts.map((t) => [t, { ...t }]));
    const stack = (down) => {
      const placed = [];
      for (const t of [...texts].sort(down ? (a, b) => top(a) - top(b) : (a, b) => bottom(b) - bottom(a))) {
        if (!down) t.y = Math.min(t.y, 1 - EDGE - t.h / 2);
        for (let hit; (hit = placed.find((p) => !apart(p, t)));) t.y = down ? bottom(hit) + GAP + t.h / 2 : top(hit) - GAP - t.h / 2;
        placed.push(t);
      }
      return texts.every((t) => (down ? bottom(t) <= 1 : top(t) >= 0));
    };
    for (let k = 1; !stack(true) && !stack(false); k *= 0.9) for (const t of texts) { const o = from.get(t); Object.assign(t, { y: o.y, h: o.h * k * 0.9, size: o.size * k * 0.9 }); }
    for (const t of texts) for (const s of behind.get(t)) s.y = Math.min(1 - s.h / 2, Math.max(s.h / 2, s.y + t.y - from.get(t).y));
  }

  // A line that crosses a text goes to the nearest free place above or below a text, or away when there is none.
  function unstrike(items) {
    const texts = items.filter(isText);
    return items.filter((l) => {
      if (!isLine(l) || texts.every((t) => apart(l, t))) return true;
      if (l.h > GAP) return false; // a slanted or upright line through words
      const d = GAP / 2 + l.h / 2, y = l.y;
      const free = texts.flatMap((t) => [top(t) - d, bottom(t) + d]).filter((c) => c >= GAP && c <= 1 - GAP && texts.every((t) => apart({ ...l, y: c }, t)));
      l.y = free.sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0];
      return l.y !== undefined;
    });
  }

  // Everything crowded at one end of the page: spread the groups (things that touch move as one) and put them in the middle of
  // the space they have. Backgrounds, and bands along the top or bottom with what is on them, stay.
  function balance(items) {
    const back = (i) => isShape(i) && (i.w >= 0.95 || i.w * i.h >= 0.5);
    let lo = 0, hi = 1;
    const bands = [];
    for (const b of items.filter(back)) {
      if (b.w * b.h >= 0.5) { lo = Math.max(lo, top(b)); hi = Math.min(hi, bottom(b)); continue; }
      bands.push(b);
      if (top(b) <= GAP) lo = Math.max(lo, bottom(b)); else if (bottom(b) >= 1 - GAP) hi = Math.min(hi, top(b));
    }
    const groups = [];
    for (const i of items.filter((x) => !back(x) && !bands.some((b) => holds(b, x)))) {
      const touching = groups.filter((g) => g.some((x) => !apart(x, i)));
      for (const g of touching) groups.splice(groups.indexOf(g), 1);
      groups.push([i, ...touching.flat()]);
    }
    if (!groups.length || hi - lo < 0.2) return items;
    const room = hi - lo, all = groups.flat();
    const a = Math.min(...all.map(top)), b = Math.max(...all.map(bottom));
    const over = (a - lo) / room, under = (hi - b) / room;
    if (Math.max(over, under) <= 0.3 || Math.abs(over - under) <= 0.15) return items;
    const mid = (a + b) / 2, to = (lo + hi) / 2;
    const boxes = groups.map((g) => ({ g, from: Math.min(...g.map(top)), until: Math.max(...g.map(bottom)) }));
    const spread = Math.max(1, Math.min(1.6, ...boxes.map((x) => (0.42 * room - (x.until - x.from) / 2) / Math.abs((x.from + x.until) / 2 - mid)).filter(Number.isFinite)));
    const moved = new Map(boxes.flatMap(({ g, from, until }) => { const c = (from + until) / 2; return g.map((i) => [i, i.y + to + (c - mid) * spread - c]); }));
    const next = items.map((i) => (moved.has(i) ? { ...i, y: moved.get(i) } : i));
    return clear(next) && next.every((i) => top(i) >= 0 && bottom(i) <= 1) ? next : items;
  }

  // heights: how tall each item really is once its words are wrapped (a reply only guesses).
  function arrange(layout, heights) {
    let items = layout.items.map((i, n) => {
      const h = isText(i) ? heights[n] : i.h;
      return { ...i, h, y: h < 1 ? Math.min(1 - h / 2, Math.max(h / 2, i.y)) : 0.5 };
    });
    if (!clear(items) || items.some((i) => isText(i) && i.h > 1)) { separate(items); items = unstrike(items); }
    return { ...layout, items: balance(items) };
  }

  // The phone's four AI hub states (the Mac keeps its own keys and never calls this). open: which app the button opens.
  const HUB_NEEDED = {
    hubmissing: { message: 'AI needs AI hub.', button: 'Install AI hub', open: 'store' },
    update: { message: 'AI hub needs an update.', button: 'Update AI hub', open: 'store' },
    notallowed: { message: 'AI hub has not allowed Design Editor yet.', button: 'Allow Design Editor in AI hub', open: 'aihub' },
    nokey: { message: 'AI hub has no key yet.', button: 'Add a key in AI hub', open: 'aihub' },
  };
  const hubNeeded = (error) => Object.hasOwn(HUB_NEEDED, error) ? HUB_NEEDED[error] : null;

  const AiLayout = { MODEL, FONTS, buildRequest, parseReply, arrange, hubNeeded };
  root.AiLayout = AiLayout;
  if (typeof module !== 'undefined' && module.exports) module.exports = AiLayout;
})(typeof globalThis !== 'undefined' ? globalThis : this);
