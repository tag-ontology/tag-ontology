import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { hasFile, isInside, isSamePlace, isStoredPath, linkBetween, pathWithin, plainPath, readOverlay, realPlace, scan } from '../src/vault/index.ts';
import { DISKS, folder } from './disks.ts';

for (const disk of DISKS) {
  const at = (name: string, run: (root: string, context: TestContext) => void) => {
    test(`${name} (${disk})`, context => { run(folder(context, disk), context); });
  };
  // A junction needs no rights on Windows, but can't lead to a share; a link to a folder can.
  const link = (target: string, path: string): boolean => {
    try { symlinkSync(target, path, target.startsWith('\\\\') ? 'dir' : 'junction'); return lstatSync(path).isSymbolicLink(); } catch { return false; }
  };

  at('a path is inside its folder, by every name of the folder', root => {
    for (const name of ['a', 'ab', 'a/deep']) mkdirSync(join(root, name));
    assert.ok(isInside(root, root) && isInside(root, join(root, 'a/deep')) && isInside(root, join(root, 'a/new/file.md')));
    assert.ok(!isInside(join(root, 'a'), join(root, 'ab')) && !isInside(join(root, 'a'), root) && !isInside(join(root, 'a'), join(root, 'a/../ab/x')));
    assert.ok(isSamePlace(join(root, 'a'), join(root, 'a/deep/..')) && !isSamePlace(join(root, 'a'), join(root, 'ab')));
    assert.deepEqual([pathWithin(root, join(root, 'a/new/한글.md')), pathWithin(root, root), pathWithin(join(root, 'a'), join(root, 'ab'))], ['a/new/한글.md', '', null]);
    const spellings = [realpathSync.native(root), ...process.platform === 'win32' ? [root.toUpperCase(), root.toLowerCase()] : []];
    for (const other of spellings) {
      assert.ok(isSamePlace(root, other), other);
      assert.ok(isInside(other, join(root, 'a/x')) && isInside(root, join(other, 'a/x')), other);
    }
  });

  at('links are followed, also those that lead nowhere yet', (root, context) => {
    for (const name of ['in', 'in/real', 'out']) mkdirSync(join(root, name));
    const inside = join(root, 'in');
    if (!link(join(root, 'out'), join(inside, 'leaves'))) { context.skip('this disk has no links'); return; }
    link(join(inside, 'real'), join(inside, 'stays'));
    link(join(root, 'nothing'), join(inside, 'dangles'));
    link(join(inside, 'later'), join(inside, 'waits'));
    assert.deepEqual(['leaves', 'leaves/x.json', 'dangles', 'dangles/x.json', 'stays/x.json', 'waits/x.json'].map(path => isInside(inside, join(inside, path))), [false, false, false, false, true, true]);
    // What counts: nothing that is called inside can be written outside.
    for (const path of ['leaves/w', 'dangles', 'stays/w']) {
      const file = join(inside, path), called = isInside(inside, file);
      try { writeFileSync(file, 'x'); } catch { /* Not every link can be written through. */ }
      if (called) assert.ok(!existsSync(join(root, 'out/w')) && !existsSync(join(root, 'nothing')), path);
      for (const made of ['out/w', 'nothing']) rmSync(join(root, made), { force: true });
    }
    assert.equal(linkBetween(inside, join(inside, 'leaves/deep/x.json')), 'leaves');
    assert.equal(linkBetween(inside, join(inside, 'real/x.json')), null);
    link(join(inside, 'b'), join(inside, 'a'));
    link(join(inside, 'a'), join(inside, 'b'));
    assert.equal(typeof realPlace(join(inside, 'a/x')), 'string', 'a circle of links ends');
    assert.equal(pathWithin(inside, join(inside, 'a/x')), null, 'a circle of links fails closed');
    assert.equal(isInside(inside, join(inside, 'a/x')), false, 'a circle of links is not inside');
  });

  at('.. after a link leaves the folder that the link leads to', (root, context) => {
    for (const name of ['user/deep', 'user/conf', 'p/conf']) mkdirSync(join(root, name), { recursive: true });
    const p = join(root, 'p');
    try { symlinkSync('../user/deep', join(p, 'x')); symlinkSync('x/../conf', join(p, 'tow')); symlinkSync('x/../new', join(p, 'later')); } catch { context.skip('this disk has no such links'); return; }
    // The system decides: what is written by the link lands in one of the two folders.
    writeFileSync(join(p, 'tow/w'), '');
    const lands = existsSync(join(p, 'conf/w'));
    assert.notEqual(lands, existsSync(join(root, 'user/conf/w')));
    assert.equal(isInside(p, join(p, 'tow')), lands);
    assert.equal(isInside(p, join(p, 'tow/w')), lands);
    try { writeFileSync(join(p, 'later'), ''); } catch { return; }
    const here = existsSync(join(p, 'new'));
    for (const made of [join(p, 'new'), join(root, 'user/new')]) rmSync(made, { force: true });
    assert.equal(isInside(p, join(p, 'later')), here);
  });

  at('a folder that is left out stays out, in either form of its name', root => {
    for (const stored of ['개인', '비밀'.normalize('NFD')]) { mkdirSync(join(root, stored)); writeFileSync(join(root, stored, 'a.md'), ''); }
    for (const form of ['NFC', 'NFD'] as const) {
      assert.deepEqual(scan(root, { exclude: ['개인'.normalize(form), '비밀'.normalize(form)] }).notes, []);
    }
    assert.deepEqual(scan(root, { exclude: readdirSync(root) }).notes, []);
  });

  at('a Korean name is one name, composed or not', root => {
    const composed = '문서/한글 노트.md', loose = composed.normalize('NFD');
    mkdirSync(join(root, '문서'));
    writeFileSync(join(root, composed), '---\ntags: [rag]\n---\n');
    assert.deepEqual(scan(root).notes.map(note => note.path), [composed]);
    assert.deepEqual(scan(root, { paths: [composed] }).notes.map(note => note.path), [composed]);
    assert.ok(hasFile(root, composed));
    writeFileSync(join(root, 'tags.json'), JSON.stringify({ [composed]: { tags: ['ai'] } }));
    assert.deepEqual([...readOverlay(root, ['tags.json'])], [[composed, ['ai']]]);
    // Where the disk opens the file by its other form too, that is the same note.
    let opens = true;
    try { readFileSync(join(root, loose)); } catch { opens = false; }
    assert.equal(plainPath(root, loose), opens ? composed : loose);
    assert.deepEqual(opens ? scan(root, { paths: [loose] }).notes.map(note => note.path) : [composed], [composed]);
  });

  at('two files whose names differ only in form stay two', (root, context) => {
    writeFileSync(join(root, '한.md'), 'one');
    writeFileSync(join(root, '한.md'.normalize('NFD')), 'two');
    if (readdirSync(root).filter(name => !name.startsWith('.')).length < 2) { context.skip('one file on this disk'); return; }
    assert.equal(scan(root).notes.length, 2);
  });

  at('hasFile wants the name as it is written', root => {
    mkdirSync(join(root, 'Docs'));
    writeFileSync(join(root, 'Docs/a.md'), '');
    assert.deepEqual(['Docs/a.md', 'Docs/A.md', 'docs/a.md', 'Docs', 'Docs/b.md'].map(path => hasFile(root, path)), [true, false, false, false, false]);
  });
}

test('stored paths are relative, with / and without dots', () => {
  for (const path of ['a.md', 'docs/한글.md', '.tow/x']) assert.ok(isStoredPath(path), path);
  for (const path of ['', '/a', 'a//b', './a', 'a/../b', 'a\\b', 'C:/a', 'a/']) assert.ok(!isStoredPath(path), path);
});
