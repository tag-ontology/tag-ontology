import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findBodyTagSpans, readBody } from '../src/vault/body.ts';
import { rewriteNoteTag } from '../src/vault/rewrite.ts';

test('findBodyTagSpans returns exact character offsets matching readBody', () => {
  const body = [
    '# Heading with #alpha',
    '',
    'Paragraph with #alpha, *#beta*, _#gamma_, ==#delta==, ~~#epsilon~~.',
    'Inline `#not-a-tag` and [[note#heading]] and [link #in-link](https://example.com/#not-a-tag).',
    'Math $#math-tag$ and $$#block-math$$ and <!-- #html-comment --> and <span>#in-span</span>.',
    '```ts',
    'const x = "#fenced";',
    '```',
    '',
    '| Col | Tag |',
    '| --- | --- |',
    '| row |#table-tag|',
    '',
    '%%',
    'Obsidian indexes #in-percent-comment',
    '%%',
  ].join('\n');

  const spans = findBodyTagSpans(body);
  const { tags } = readBody(body);
  assert.deepEqual([...new Set(spans.map(s => s.tag))], tags);
  for (const span of spans) {
    assert.equal(body.slice(span.start, span.end), '#' + span.tag);
  }
  assert.equal(spans.some(s => s.tag === 'not-a-tag' || s.tag === 'fenced' || s.tag === 'math-tag' || s.tag === 'html-comment'), false);
  assert.equal(spans.some(s => s.tag === 'in-link'), true);
  assert.equal(spans.some(s => s.tag === 'table-tag'), true);
  assert.equal(spans.some(s => s.tag === 'in-percent-comment'), true);
});

test('rewriteNoteTag updates YAML frontmatter tags while preserving comments, style, and deduplicating', () => {
  const input = [
    '---',
    'title: Example # keep comment',
    'tags:',
    '  - alpha # first tag',
    '  - old-tag',
    '  - beta',
    '---',
    'Body text without tags.',
  ].join('\n');

  const res = rewriteNoteTag(input, 'old-tag', 'new-tag');
  assert.equal(res.changed, true);
  assert.equal(res.frontmatterChanges, 1);
  assert.equal(res.bodyChanges, 0);
  assert.match(res.text, /title: Example # keep comment/);
  assert.match(res.text, /- alpha # first tag/);
  assert.match(res.text, /- new-tag/);
  assert.doesNotMatch(res.text, /old-tag/);

  // Deduplicates when target tag already exists in the list.
  const dup = ['---', 'tags: [new-tag, OLD-TAG, beta]', '---', ''].join('\n');
  const deduped = rewriteNoteTag(dup, 'old-tag', 'new-tag');
  assert.equal(deduped.changed, true);
  assert.equal(deduped.frontmatterChanges, 1);
  assert.match(deduped.text, /tags: \[new-tag, beta\]/);

  // Scalar string frontmatter preserves optional leading #.
  const scalar = ['---', 'tags: "#old-tag"', '---', ''].join('\n');
  const scalarRes = rewriteNoteTag(scalar, 'old-tag', 'new-tag');
  assert.equal(scalarRes.changed, true);
  assert.match(scalarRes.text, /tags: "#new-tag"/);
});

test('rewriteNoteTag updates body inline tags safely without touching code, links, math, or slash tags', () => {
  const input = [
    '---',
    'tags:',
    '  - old-tag',
    '---',
    'Use #old-tag and *#OLD-TAG* and [see #old-tag](https://example.com/#old-tag).',
    'Do not touch `#old-tag`, [[page#old-tag]], #old-tag/child, or $#old-tag$.',
    '```',
    '#old-tag',
    '```',
  ].join('\n');

  const res = rewriteNoteTag(input, 'old-tag', 'new-tag');
  assert.equal(res.changed, true);
  assert.equal(res.frontmatterChanges, 1);
  assert.equal(res.bodyChanges, 3);
  assert.match(res.text, /Use #new-tag and \*#new-tag\* and \[see #new-tag\]\(https:\/\/example\.com\/#old-tag\)\./);
  assert.match(res.text, /`#old-tag`/);
  assert.match(res.text, /\[\[page#old-tag\]\]/);
  assert.match(res.text, /#old-tag\/child/);
  assert.match(res.text, /\$#old-tag\$/);
  assert.match(res.text, /```\n#old-tag\n```/);
});

test('rewriteNoteTag preserves BOM, CRLF line endings, and returns untouched text on no-op', () => {
  const crlf = '\uFEFF---\r\ntags: [old-tag]\r\n---\r\nHello #old-tag\r\n';
  const res = rewriteNoteTag(crlf, 'old-tag', 'new-tag');
  assert.equal(res.changed, true);
  assert.equal(res.text, '\uFEFF---\r\ntags: [new-tag]\r\n---\r\nHello #new-tag\r\n');

  const untouched = '---\ntitle: No match\n---\nJust #other-tag\n';
  const noop = rewriteNoteTag(untouched, 'old-tag', 'new-tag');
  assert.equal(noop.changed, false);
  assert.equal(noop.text, untouched);
});

test('rewriteNoteTag handles case-only renames in YAML arrays and preserves empty frontmatter', () => {
  const caseOnly = '---\ntags: [OLD-TAG, beta]\n---\nBody #OLD-TAG\n';
  const res = rewriteNoteTag(caseOnly, 'OLD-TAG', 'old-tag');
  assert.equal(res.changed, true);
  assert.equal(res.frontmatterChanges, 1);
  assert.equal(res.bodyChanges, 1);
  assert.equal(res.text, '---\ntags: [old-tag, beta]\n---\nBody #old-tag\n');

  const emptyFm = '---\n---\nBody #old-tag\n';
  const emptyRes = rewriteNoteTag(emptyFm, 'old-tag', 'new-tag');
  assert.equal(emptyRes.changed, true);
  assert.equal(emptyRes.frontmatterChanges, 0);
  assert.equal(emptyRes.bodyChanges, 1);
  assert.equal(emptyRes.text, '---\n---\nBody #new-tag\n');
});

test('rewriteNoteTag changes only the tag itself, never other frontmatter', () => {
  const note = (tags: string) => [
    '---',
    'tweet_id: 1234567890123456789',
    'zip: 01234',
    'pi: 3.14159265358979323846',
    "title:   'Hello'   # c",
    'items:',
    '- a',
    'summary: >',
    '  one',
    '  two',
    '',
    tags,
    'date: 2026-12-28',
    '---',
    'Body  ',
    '',
  ].join('\n');
  for (const [before, after] of [
    ['tags: [ old , x ]', 'tags: [ new , x ]'],
    ['tags: old', 'tags: new'],
    ["tags: '#old'", "tags: '#new'"],
    ['tags:\n- x\n- "old"   # why', 'tags:\n- x\n- "new"   # why'],
    ['tags:\n  - &t old\n  - x', 'tags:\n  - &t new\n  - x'],
    ['tags:\n  - |\n    old\n  - x', 'tags:\n  - new\n  - x'],
    // The target is already there, so the old tag goes.
    ['tags:\n  - new\n  - old # gone\n  # stays\n  - x', 'tags:\n  - new\n  # stays\n  - x'],
    ['tags:\n  - old\n  - new', 'tags:\n  - new'],
    ['tags: [old, OLD, new, x]', 'tags: [new, x]'],
    ['tags: [x, new, old, OLD]', 'tags: [x, new]'],
    ['tags: [old, x, OLD]', 'tags: [new, x]'],
    // Comments of the entries that stay are kept.
    ['tags: [\n  new,\n  x, # keep\n  old\n]', 'tags: [\n  new,\n  x, # keep\n]'],
    ['tags: [new, # why\n  old]', 'tags: [new, # why\n]'],
    ['tags: [old, # c\n  new]', 'tags: [ # c\n  new]'],
  ] as const) {
    for (const eol of ['\n', '\r\n']) {
      const res = rewriteNoteTag(note(before).replaceAll('\n', eol), 'old', 'new');
      assert.equal(res.text, note(after).replaceAll('\n', eol));
    }
  }
});

test('rewriteNoteTag quotes a new name that YAML would read as something else', () => {
  assert.equal(rewriteNoteTag('---\ntags: [old]\n---\n', 'old', 'true').text, '---\ntags: ["true"]\n---\n');
  assert.equal(rewriteNoteTag('---\ntags:\n  - old\n---\n', 'old', '#null').text, '---\ntags:\n  - "null"\n---\n');
});

test('rewriteNoteTag keeps mixed line endings and leaves tags it cannot edit safely', () => {
  assert.equal(rewriteNoteTag('---\r\ntags: [old]\r\n---\r\na #old\nb\r\n', 'old', 'new').text, '---\r\ntags: [new]\r\n---\r\na #new\nb\r\n');
  // Removing an anchored item would break the alias that points to it.
  const anchored = '---\ntags: [new, &a old]\nother: *a\n---\n';
  assert.deepEqual(rewriteNoteTag(anchored, 'old', 'new'), { text: anchored, changed: false, frontmatterChanges: 0, bodyChanges: 0 });
});

test('rewriteNoteTag matches NFD Hangul tags against NFC names', () => {
  const nfd = '한글'.normalize('NFD');
  const input = `---\ntags: [${nfd}]\n---\nBody #${nfd}\n`;
  const res = rewriteNoteTag(input, '한글', '국문');
  assert.equal(res.changed, true);
  assert.equal(res.frontmatterChanges, 1);
  assert.equal(res.bodyChanges, 1);
  assert.equal(res.text, '---\ntags: [국문]\n---\nBody #국문\n');
});
