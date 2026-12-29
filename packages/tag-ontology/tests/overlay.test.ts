import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { OverlayError, overlayIssues, planOverlayRename, readOverlay } from '../src/vault/index.ts';

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), 'tag-ontology-overlay-'));
  t.after(() => { rmSync(root, { recursive: true, force: true }); });
  return root;
}

test('readOverlay merges files in order, normalizes tags and strips one leading ./', t => {
  const root = tempRoot(t);
  writeFileSync(join(root, 'a.json'), JSON.stringify({ 'docs/A.md': { tags: ['#rag', ' rag '] } }));
  writeFileSync(join(root, 'b.json'), JSON.stringify({ './docs/A.md': { tags: ['ai'] } }));
  assert.deepEqual([...readOverlay(root, ['a.json', 'b.json'])], [['docs/A.md', ['rag', 'ai']]]);
});

test('readOverlay throws OverlayError, not a CLI error, for invalid JSON, shapes and paths', t => {
  const root = tempRoot(t);
  let n = 0;
  const write = (body: string) => {
    const file = join(root, `bad-${n++}.json`);
    writeFileSync(file, body);
    return file;
  };
  for (const body of ['{', '[]', '{"../x.md":{"tags":[]}}', '{"/abs.md":{"tags":[]}}', '{"a.md":{"tags":"x"}}']) {
    assert.throws(
      () => readOverlay(root, [write(body)]),
      (e: unknown) => e instanceof OverlayError && e.constructor === OverlayError,
    );
  }
});

test('readOverlay lets a missing file fail with its system error', t => {
  const root = tempRoot(t);
  assert.throws(
    () => readOverlay(root, ['absent.json']),
    (e: unknown) => !(e instanceof OverlayError) && (e as NodeJS.ErrnoException).code === 'ENOENT',
  );
});

test('overlayIssues warns only for keys whose exact-case file is missing', t => {
  const root = tempRoot(t);
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'docs/A.md'), '');
  const overlay = new Map<string, string[]>([['docs/A.md', []], ['docs/a.md', []], ['docs/Gone.md', []]]);
  assert.deepEqual(overlayIssues(root, overlay, new Set()).map(i => i.path), ['docs/a.md', 'docs/Gone.md']);
});

test('planOverlayRename skips unchanged entries on case-only renames and folds NFD Hangul', t => {
  const root = tempRoot(t);
  mkdirSync(join(root, '.tow'));
  writeFileSync(join(root, '.tow/documents.json'), JSON.stringify({
    'docs/same.md': { tags: ['rag'] },
  }));
  const noop = planOverlayRename(root, 'RAG', 'rag');
  assert.deepEqual(noop.paths, []);
  assert.equal(noop.writes.length, 0);

  writeFileSync(join(root, '.tow/documents.json'), JSON.stringify({
    'docs/same.md': { tags: ['rag'] },
    'docs/upper.md': { tags: ['RAG'] },
    'docs/both.md': { tags: ['RAG', 'rag'] },
    'docs/nfd.md': { tags: ['한글'.normalize('NFD')] },
  }));
  const caseRes = planOverlayRename(root, 'RAG', 'rag');
  assert.deepEqual(caseRes.paths.sort(), ['docs/both.md', 'docs/upper.md']);
  assert.equal(caseRes.writes.length, 1);

  const nfdRes = planOverlayRename(root, '한글', '국문');
  assert.deepEqual(nfdRes.paths, ['docs/nfd.md']);
});
