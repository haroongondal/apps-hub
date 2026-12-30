import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addressToOpen, columnWidths, linkLabel, MAX_CELLS, MAX_COLUMNS, parseInline, parseMarkdown, readsRightToLeft, rowLabel, type Block } from '../markdown.ts';

const plain = (blocks: Block[]) =>
  blocks
    .map((b) => {
      if (b.kind === 'rule') return '';
      if (b.kind === 'code') return b.text;
      if (b.kind === 'table') return [b.head, ...b.rows].map((r) => r.map((c) => c.map((s) => s.text).join('')).join(' ')).join('\n');
      return `${b.kind === 'item' ? `${b.marker} ` : ''}${b.spans.map((s) => s.text).join('')}`;
    })
    .join('\n');

test('headings, paragraphs and a dashed line become their own blocks, and line breaks stay', () => {
  assert.deepEqual(parseMarkdown('## Your car\nIt expires\nin March.\n\n---\n\n### About C#'), [
    { kind: 'heading', level: 2, spans: [{ text: 'Your car' }] },
    { kind: 'text', spans: [{ text: 'It expires\nin March.' }] },
    { kind: 'rule' },
    { kind: 'heading', level: 3, spans: [{ text: 'About C#' }] },
  ]);
  assert.deepEqual(parseMarkdown('# Title ##')[0], { kind: 'heading', level: 1, spans: [{ text: 'Title' }] });
  assert.deepEqual(parseMarkdown(''), []);
  assert.deepEqual(parseMarkdown('\r\none\r\n\r\ntwo').map((b) => b.kind), ['text', 'text']);
});

test('text that only looks like markdown stays as it was written', () => {
  for (const same of ['Dial *777# or *699*5*2#', '3 * 4 ** 2', 'a ** b ** c', '#1 on the list', 'open **', '****', 'It costs 5 [2] and 7 [1, 3].', 'snake_case_name', '-5 degrees', 'a | b', '2025. was a year']) {
    assert.deepEqual(parseMarkdown(same), [{ kind: 'text', spans: [{ text: same }] }], same);
  }
  assert.deepEqual(parseInline('Dial ***777#** now'), [{ text: 'Dial ' }, { text: '*777#', bold: true }, { text: ' now' }]);
});

test('bold and code, alone and together', () => {
  assert.deepEqual(parseInline('The plot is **Plot No 10**[5], file `a**b**.txt`.'), [
    { text: 'The plot is ' },
    { text: 'Plot No 10', bold: true },
    { text: '[5], file ' },
    { text: 'a**b**.txt', code: true },
    { text: '.' },
  ]);
  assert.deepEqual(parseInline('**see `x`**'), [{ text: 'see ', bold: true }, { text: 'x', bold: true, code: true }]);
  assert.deepEqual(parseInline('\\*777# and \\[2\\]'), [{ text: '*777# and [2]' }]);
  assert.deepEqual(parseInline('**a **b** c** **d**'), [{ text: 'a **b', bold: true }, { text: ' c** ' }, { text: 'd', bold: true }]);
  const long = 'x'.repeat(2000);
  assert.deepEqual(parseInline(`**${long}**`), [{ text: long, bold: true }]);
  for (const open of [`**${long}x**`, '**a\nb**', '**a **']) assert.deepEqual(parseInline(open), [{ text: open }]);
  assert.deepEqual(parseInline('one<br>two<br/>three'), [{ text: 'one\ntwo\nthree' }]);
});

test('lists keep their numbers and depth, and an indented line belongs to its item', () => {
  assert.deepEqual(parseMarkdown('Do this:\n1. Call **Sara**\n   before noon\n   - about rent\n2) Pay\n* milk\n• eggs\nDone.'), [
    { kind: 'text', spans: [{ text: 'Do this:' }] },
    { kind: 'item', marker: '1.', depth: 0, spans: [{ text: 'Call ' }, { text: 'Sara', bold: true }, { text: '\nbefore noon' }] },
    { kind: 'item', marker: '•', depth: 1, spans: [{ text: 'about rent' }] },
    { kind: 'item', marker: '2)', depth: 0, spans: [{ text: 'Pay' }] },
    { kind: 'item', marker: '•', depth: 0, spans: [{ text: 'milk' }] },
    { kind: 'item', marker: '•', depth: 0, spans: [{ text: 'eggs' }] },
    { kind: 'text', spans: [{ text: 'Done.' }] },
  ]);
  const depths = parseMarkdown('- a\n    - b\n        - c\n    - d\n- e').map((b) => (b.kind === 'item' ? b.depth : -1));
  assert.deepEqual(depths, [0, 1, 2, 1, 0]);
});

test('a code block is shown as it is, also when the closing marks are missing', () => {
  assert.deepEqual(parseMarkdown('```sh\nls **x**\n\n  # not a heading\n```\nafter'), [
    { kind: 'code', text: 'ls **x**\n\n  # not a heading' },
    { kind: 'text', spans: [{ text: 'after' }] },
  ]);
  assert.deepEqual(parseMarkdown('```\nopen'), [{ kind: 'code', text: 'open' }]);
});

test('a table keeps every cell, also from uneven rows, and names each value for a screen reader', () => {
  const [t, after] = parseMarkdown('| Bill | Due |\n|:---|---:|\n| **Gas** | 3 Jan [1] |\n| Water |\n| a \\| b | `x|y` | extra |\n\nThat is all.');
  assert.ok(t.kind === 'table');
  assert.deepEqual(t.head, [[{ text: 'Bill' }], [{ text: 'Due' }]]);
  assert.deepEqual(t.rows, [
    [[{ text: 'Gas', bold: true }], [{ text: '3 Jan [1]' }]],
    [[{ text: 'Water' }], []],
    [[{ text: 'a | b' }], [{ text: 'x|y', code: true }, { text: ' | extra' }]],
  ]);
  assert.equal(after.kind, 'text');
  assert.equal(rowLabel(t, 0), 'Bill: Gas, Due: 3 Jan [1]');
  assert.equal(rowLabel(t, 1), 'Bill: Water');
  const widths = columnWidths(t);
  assert.equal(widths.length, 2);
  assert.ok(widths.every((w) => w >= 64 && w <= 240));
  assert.deepEqual(columnWidths({ kind: 'table', head: [[{ text: 'x'.repeat(500) }], []], rows: [] }), [240, 64]);
  // Without the dashed line, or with another number of columns, it is only text with bars.
  assert.deepEqual(parseMarkdown('a | b\nc | d').map((b) => b.kind), ['text']);
  assert.deepEqual(parseMarkdown('a | b\n---').map((b) => b.kind), ['text', 'rule']);
});

test('a table too big to draw quickly is shown as its own text, and many small ones do not add up to one', () => {
  const table = (columns: number, rows: number) => {
    const line = (x: string) => `|${Array.from({ length: columns }, () => x).join('|')}|`;
    return [line('h'), line('---'), ...Array.from({ length: rows }, () => line('c'))].join('\n');
  };
  const cells = (blocks: Block[]) => blocks.reduce((n, b) => n + (b.kind === 'table' ? b.head.length * (b.rows.length + 1) : 0), 0);
  assert.deepEqual(parseMarkdown(table(MAX_COLUMNS, 3)).map((b) => b.kind), ['table']);
  for (const [c, r] of [[MAX_COLUMNS + 1, 1], [200, 200], [4, 1000]] as const) {
    const src = table(c, r);
    assert.deepEqual(parseMarkdown(`before\n${src}\n\nafter`), [{ kind: 'text', spans: [{ text: `before\n${src}` }] }, { kind: 'text', spans: [{ text: 'after' }] }], `${c} by ${r}`);
  }
  const many = parseMarkdown(Array.from({ length: 300 }, () => table(4, 3)).join('\n\n'));
  assert.equal(many.length, 300);
  assert.ok(cells(many) <= MAX_CELLS && cells(many) > MAX_CELLS - 20, `${cells(many)}`);
});

test('a link carries its real address, and only a plain web address can be opened', () => {
  assert.deepEqual(parseInline('See [my bank](https://example.com/a_(b)?x=1 "title").'), [
    { text: 'See ' },
    { text: 'my bank', link: 'https://example.com/a_(b)?x=1' },
    { text: '.' },
  ]);
  assert.equal(linkLabel({ text: 'my bank', link: 'https://example.com/' }), 'my bank (https://example.com/)');
  assert.equal(linkLabel({ text: 'https://example.com/', link: 'https://example.com/' }), 'https://example.com/');
  assert.deepEqual(parseInline('Go to https://example.com/x, or (http://example.org).'), [
    { text: 'Go to ' },
    { text: 'https://example.com/x', link: 'https://example.com/x' },
    { text: ', or (' },
    { text: 'http://example.org', link: 'http://example.org' },
    { text: ').' },
  ]);
  assert.deepEqual(parseInline('[](https://example.com)'), [{ text: 'https://example.com', link: 'https://example.com' }]);
  assert.deepEqual(parseInline('**[a](https://example.com)**'), [{ text: 'a', bold: true, link: 'https://example.com' }]);
  for (const bad of ['javascript:alert(1)', 'intent://scan/#Intent;end', 'file:///sdcard/x', 'content://media/1', 'tel:*123%23', 'https://bank.example@evil.example/', 'https://bank.example\\@evil.example', 'https://example.com/\u202Egpj.exe']) {
    const spans = parseInline(`[tap](${bad})`);
    assert.ok(spans.every((s) => s.link === undefined), bad);
    assert.ok(spans.map((s) => s.text).join('').startsWith('tap'), bad);
  }
});

test('only an address on the list can be opened, compared by its real target and in full', () => {
  const allowed = ['https://bank.example/pay?id=7', 'https://bank.example'];
  const opens = (src: string, list: readonly string[] | undefined = allowed) => parseInline(src).map((s) => addressToOpen(s, list)).filter((x) => x !== null);
  assert.deepEqual(opens('[Pay](https://bank.example/pay?id=7)'), ['https://bank.example/pay?id=7']);
  assert.deepEqual(opens('See https://bank.example/pay?id=7.'), ['https://bank.example/pay?id=7']);
  assert.deepEqual(opens('**[Pay](https://bank.example)**'), ['https://bank.example']);

  // The name of a link never counts, only where it goes.
  assert.deepEqual(opens('[https://bank.example](https://evil.example)'), []);
  assert.equal(parseInline('[https://bank.example](https://evil.example)').map(linkLabel).join(''), 'https://bank.example (https://evil.example)');
  for (const other of [
    'https://evil.example/?q=4821',
    'https://bank.example/pay?id=7&q=4821',
    'https://bank.example/pay?id=71',
    'https://bank.example/pay',
    'https://bank.example.evil.example',
    'https://bank.example/',
    'http://bank.example',
    'https://bank.example@evil.example',
    'https://b\u0430nk.example',
    'https://bank\u3002example',
    'https://bank.example/pay?id=\uFF17',
  ]) {
    assert.deepEqual(opens(`[Pay](${other})`), [], other);
    assert.deepEqual(opens(`Go to ${other} now`), [], other);
  }
  for (const none of [undefined, []]) assert.deepEqual(opens('[Pay](https://bank.example)', none ?? []), []);
  assert.equal(addressToOpen({ link: 'https://bank.example' }), null, 'without a list nothing opens');
});

test('a list cannot allow what is no plain web address', () => {
  for (const bad of ['javascript:alert(1)', 'intent://scan/#Intent;end', 'tel:*123%23', 'content://media/1', 'https://bank.example@evil.example/', 'https://b\u0430nk.example']) {
    assert.deepEqual(parseInline(`[tap](${bad}) ${bad}`).map((s) => addressToOpen(s, [bad])).filter((x) => x !== null), [], bad);
    assert.equal(addressToOpen({ link: bad }, [bad]), null, bad);
  }
});

test('a picture is never a picture: it reads as a link with its address', () => {
  assert.deepEqual(parseInline('![chart](https://example.com/p.png?d=secret)'), [{ text: 'chart', link: 'https://example.com/p.png?d=secret' }]);
  assert.deepEqual(parseInline('![](https://example.com/p.png)'), [{ text: 'Picture', link: 'https://example.com/p.png' }]);
});

test('Urdu and Arabic text reads from the right, whatever marks come first', () => {
  assert.equal(readsRightToLeft([{ text: '12. ' }, { text: '\u06AF\u06CC\u0633 \u06A9\u0627 \u0628\u0644 Gas', bold: true }]), true);
  assert.equal(readsRightToLeft([{ text: 'Gas \u0628\u0644' }]), false);
  assert.equal(readsRightToLeft([{ text: '123' }]), false);
});

test('no letter or number the AI wrote is ever lost, and odd input ends quickly', () => {
  const bits = ['**', '*', '`', '#', '# ', '- ', '1. ', '|', '|---|', '\n', '\n\n', ' ', '    ', '[', ']', '(', ')', '!', '\\', '```\n', '---', 'abc', 'Q7', '\u06AF\u06CC\u0633', '<br>'];
  let seed = 7;
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const letters = (s: string) => s.replace(/<br>/g, '').match(/[\p{L}\p{N}]/gu)?.join('') ?? '';
  for (let i = 0; i < 4000; i++) {
    const src = Array.from({ length: 1 + next(14) }, () => bits[next(bits.length)]).join('');
    if (/```[^\n]/.test(src)) continue; // the word after an opening fence names the language and is not shown
    assert.equal(letters(plain(parseMarkdown(src))), letters(src), JSON.stringify(src));
  }
  const t0 = Date.now();
  for (const evil of ['**a '.repeat(8000), `${'**a '.repeat(8000)}b**`, '['.repeat(30000), '`'.repeat(30001), '[a]('.repeat(8000), '|'.repeat(30000), '![('.repeat(10000), `${'- '.repeat(10000)}x`, `# ${' '.repeat(30000)}#x`, `https://${'a.('.repeat(9000)}`]) parseMarkdown(evil);
  assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
});
