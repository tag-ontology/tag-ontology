import assert from 'node:assert/strict';
import fs, { lstatSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { ChangedError, createFile, fileWrite, LinkError, NotTextError, noteWrite, readText, replaceFile, StuckError, writeAll, WriteError } from '../src/vault/index.ts';
import { DISKS, folder } from './disks.ts';

// Runs with some functions of node:fs replaced.
function broken(changes: Partial<typeof fs>, run: () => void): void {
  const old = Object.fromEntries(Object.keys(changes).map(name => [name, fs[name as keyof typeof fs]]));
  Object.assign(fs, changes);
  syncBuiltinESMExports();
  try { run(); } finally { Object.assign(fs, old); syncBuiltinESMExports(); }
}

for (const disk of DISKS) {
  test(`files are written whole, and nothing else is left (${disk})`, context => {
    const root = folder(context, disk), file = join(root, '한글.json'), note = join(root, 'a.md');
    createFile(file, 'one');
    assert.throws(() => { createFile(file, 'two'); }, { code: 'EEXIST' });
    replaceFile(file, 'three, longer');
    writeFileSync(note, 'a long note');
    const born = statSync(note).ino;
    writeAll([noteWrite(note, 'a long note', 'short'), fileWrite(file, 'three, longer', 'four')]);
    assert.deepEqual([readFileSync(note, 'utf8'), readFileSync(file, 'utf8'), statSync(note).ino], ['short', 'four', born], 'a note stays the same file');
    // macOS keeps notes of its own beside files on USB disks.
    assert.equal(readdirSync(root).filter(name => !name.startsWith('._')).length, 2);
  });

  test(`a note that something else saved is left to it (${disk})`, context => {
    const root = folder(context, disk), [a, b] = [join(root, 'a.md'), join(root, 'b.md')];
    writeFileSync(a, 'a');
    writeFileSync(b, 'saved by Obsidian');
    assert.throws(() => { writeAll([noteWrite(a, 'a', 'new'), noteWrite(b, 'b', 'new')]); }, (error: unknown) => error instanceof WriteError && error.cause instanceof ChangedError && error.file === b && !error.stuck.length);
    assert.deepEqual([readFileSync(a, 'utf8'), readFileSync(b, 'utf8')], ['a', 'saved by Obsidian']);
  });
}

test('a full disk leaves every file as it was, and names one it could not put back', context => {
  const root = folder(context), files = ['a.md', 'b.md', 'c.json'].map(name => join(root, name)), before = files.map(file => `${file} before`), after = files.map(file => `${file} after, and longer`);
  const reset = () => { files.forEach((file, i) => { writeFileSync(file, before[i]!); }); }, read = () => files.map(file => readFileSync(file, 'utf8'));
  const writes = () => [noteWrite(files[0]!, before[0]!, after[0]!), noteWrite(files[1]!, before[1]!, after[1]!), fileWrite(files[2]!, before[2]!, after[2]!)];
  const { writeSync, renameSync } = fs;
  reset();
  let calls = 0;
  // The second note is cut off after three bytes.
  broken({ writeSync: ((handle: number, buffer: Uint8Array, at: number, length: number, position: number) => {
    if (++calls === 2) { writeSync(handle, buffer, at, 3, position); throw new Error('ENOSPC'); }
    return writeSync(handle, buffer, at, length, position);
  }) as typeof writeSync }, () => {
    assert.throws(() => { writeAll(writes()); }, (error: unknown) => error instanceof WriteError && error.message === 'ENOSPC' && error.file === files[1] && !error.stuck.length);
  });
  assert.deepEqual(read(), before);

  broken({ renameSync: () => { throw new Error('EPERM'); } }, () => { assert.throws(() => { writeAll(writes()); }, /EPERM/); });
  assert.deepEqual(read(), before);
  assert.equal(readdirSync(root).length, 3, 'no temporary file is left');
  assert.equal(fs.renameSync, renameSync);

  calls = 0;
  broken({ writeSync: ((handle: number, buffer: Uint8Array, at: number, length: number, position: number) => {
    if (++calls >= 2) throw new Error('EIO');
    return writeSync(handle, buffer, at, length, position);
  }) as typeof writeSync }, () => {
    assert.throws(() => { writeAll(writes()); }, (error: unknown) => error instanceof WriteError && error.stuck.length === 2 && error.stuck[0] === files[1]);
  });
});

test('a link is replaced by the file without copying its target mode, and overwrite rejects symlinks', { skip: process.platform === 'win32' }, context => {
  const root = folder(context), target = join(root, 'target'), link = join(root, 'link');
  writeFileSync(target, 'x', { mode: 0o600 });
  symlinkSync(target, link);
  replaceFile(link, 'y');
  assert.deepEqual([readFileSync(target, 'utf8'), readFileSync(link, 'utf8'), lstatSync(link).isSymbolicLink()], ['x', 'y', false]);
  replaceFile(target, 'z');
  assert.equal(statSync(target).mode & 0o777, 0o600);

  const noteLink = join(root, 'note-link.md');
  symlinkSync(target, noteLink);
  assert.throws(() => { writeAll([noteWrite(noteLink, 'z', 'evil')]); }, (error: unknown) => error instanceof WriteError && error.cause instanceof LinkError);
  assert.equal(readFileSync(target, 'utf8'), 'z');
});

test('text in another encoding is not read as text', context => {
  const root = folder(context), file = join(root, 'a.md');
  writeFileSync(file, Buffer.from('\ufeffok\r\n'));
  assert.equal(readText(file), '\ufeffok\r\n');
  writeFileSync(file, Buffer.from([0xb3, 0xbb]));
  assert.throws(() => readText(file), NotTextError);
});

test('a note that is moved while it is written keeps its text', { skip: process.platform === 'win32' }, context => {
  const root = folder(context), [a, b, moved] = ['a.md', 'b.md', 'moved.md'].map(name => join(root, name)) as [string, string, string];
  for (const file of [a, b]) writeFileSync(file, 'old');
  const { ftruncateSync, writeSync } = fs;
  let calls = 0;
  broken({ ftruncateSync: (handle, length) => { ftruncateSync(handle, length); if (++calls === 2) fs.renameSync(b, moved); } }, () => {
    assert.throws(() => { writeAll([noteWrite(a, 'old', 'new'), noteWrite(b, 'old', 'new')]); }, (error: unknown) => error instanceof WriteError && !error.stuck.length);
  });
  assert.deepEqual([readFileSync(a, 'utf8'), readFileSync(moved, 'utf8')], ['old', 'old']);

  // Restore failure after move surfaces as StuckError so writeAll reports the file in stuck.
  writeFileSync(a, 'old');
  writeFileSync(b, 'old');
  calls = 0;
  let writes = 0;
  broken({
    ftruncateSync: (handle, length) => { ftruncateSync(handle, length); if (++calls === 2) fs.renameSync(b, join(root, 'moved2.md')); },
    writeSync: ((handle: number, buffer: Uint8Array, at: number, length: number, position: number) => {
      if (++writes === 3) throw new Error('EIO');
      return writeSync(handle, buffer, at, length, position);
    }) as typeof writeSync,
  }, () => {
    assert.throws(() => { writeAll([noteWrite(a, 'old', 'new'), noteWrite(b, 'old', 'new')]); }, (error: unknown) => error instanceof WriteError && error.cause instanceof StuckError && error.stuck.includes(b));
  });
});

test('permissions stay, also those the system would not give a new file', { skip: process.platform === 'win32' }, context => {
  const file = join(folder(context), 'a.json');
  writeFileSync(file, 'x');
  fs.chmodSync(file, 0o664);
  replaceFile(file, 'y');
  assert.equal(statSync(file).mode & 0o777, 0o664);
  broken({ chmodSync: () => { throw new Error('EPERM'); } }, () => { replaceFile(file, 'z'); });
  assert.equal(readFileSync(file, 'utf8'), 'z');
});
