// Writing files of the user: never half of one, never over what someone else saved, and several of them all or none.
import { chmodSync, closeSync, ftruncateSync, lstatSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { LinkError, VaultError } from './place.ts';

// The text of a file that will be written again. Another encoding would lose the characters that are not UTF-8.
export function readText(file: string): string {
  const bytes = readFileSync(file);
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new NotTextError(file);
  }
}
export class NotTextError extends VaultError {
  readonly file: string;
  constructor(file: string) { super(`${file} is not UTF-8 text; save it as UTF-8 first`); this.file = file; }
}
// The file was saved by something else in the meantime, so what is there now is not ours to replace.
export class ChangedError extends VaultError {
  readonly file: string;
  constructor(file: string) { super(`${file} was changed by another program; look at it, then try again`); this.file = file; }
}

// The file could be written neither whole nor back, and is broken now.
export class StuckError extends VaultError {
  readonly file: string;
  constructor(file: string, cause: unknown) { super(cause instanceof Error ? cause.message : String(cause), { cause }); this.file = file; }
}

let counter = 0;
// Through a new file that takes the place of the old one, so that a reader never sees half of it. A link is replaced, not
// followed: one that came with a project could lead to any file of the user. A file others can't read stays that way.
export function replaceFile(file: string, content: string | Uint8Array): void {
  // Hidden, so that Obsidian doesn't show it. Use lstatSync so a symlink does not pass on its target's permissions.
  const temporary = join(dirname(file), `.${basename(file)}.${process.pid}-${counter++}.tmp`);
  const existing = lstatSync(file, { throwIfNoEntry: false });
  const mode = existing && !existing.isSymbolicLink() ? existing.mode : undefined;
  try {
    writeFileSync(temporary, content, { flag: 'wx', ...mode === undefined ? {} : { mode } });
    // Some USB and network disks refuse this, and have no permissions to keep.
    if (mode !== undefined) try { chmodSync(temporary, mode); } catch { /* The file is what counts. */ }
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

// A new file, never over one that is there, also when it appeared meanwhile.
export function createFile(file: string, content: string | Uint8Array): void {
  const handle = openSync(file, 'wx');
  try {
    writeFileSync(handle, content);
  } catch (error) {
    closeSync(handle);
    rmSync(file, { force: true });
    throw error;
  }
  closeSync(handle);
}

// Written in place, for notes: Obsidian shows and sorts by the date that a file was made. When it can't be written whole,
// the old content is put back before this throws.
function overwrite(file: string, before: Uint8Array, after: Uint8Array): void {
  if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new LinkError(`Nothing was written: ${file} is a symbolic link. Replace the link with a file of its own.`);
  }
  const handle = openSync(file, 'r+');
  const put = (content: Uint8Array) => {
    for (let at = 0; at < content.length;) at += writeSync(handle, content, at, content.length - at, at);
    ftruncateSync(handle, content.length);
  };
  const now = () => readFileSync(file);
  try {
    if (!now().equals(before)) throw new ChangedError(file);
    try {
      put(after);
    } catch (error) {
      try { put(before); } catch { throw new StuckError(file, error); }
      throw error;
    }
    let found: Buffer;
    try { found = now(); } catch {
      // It was moved or deleted meanwhile. This still holds it, by whatever name, and leaves it as it was.
      try { put(before); } catch (error) { throw new StuckError(file, error); }
      throw new ChangedError(file);
    }
    if (!found.equals(after)) throw new ChangedError(file);
  } finally {
    closeSync(handle);
  }
}

// One file to write. `undo` leaves it alone when nothing was written, and throws when something else saved it since.
export interface Write { file: string; save: () => void; undo: () => void }

const bytes = (content: string | Uint8Array): Buffer => typeof content === 'string' ? Buffer.from(content) : Buffer.from(content);

export function noteWrite(file: string, before: string | Uint8Array, after: string | Uint8Array): Write {
  const [old, next] = [bytes(before), bytes(after)];
  return { file, save: () => { overwrite(file, old, next); }, undo: () => { if (!readFileSync(file).equals(old)) overwrite(file, next, old); } };
}

// A dictionary, or tags in .tow/. `before` is what the change was worked out from.
export function fileWrite(file: string, before: string | Uint8Array, after: string | Uint8Array): Write {
  const [old, next] = [bytes(before), bytes(after)];
  const swap = (from: Buffer, to: Buffer) => {
    if (!readFileSync(file).equals(from)) throw new ChangedError(file);
    replaceFile(file, to);
  };
  return { file, save: () => { swap(old, next); }, undo: () => { if (!readFileSync(file).equals(old)) swap(next, old); } };
}

// What a failed `writeAll` left: `stuck` are the files that could not be put back.
export class WriteError extends VaultError {
  readonly file: string;
  readonly stuck: readonly string[];
  constructor(file: string, stuck: readonly string[], cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.file = file;
    this.stuck = stuck;
  }
}

// All of it or nothing. A write that fails puts its own file back, and then the ones before it are undone.
export function writeAll(writes: readonly Write[]): void {
  const done: Write[] = [];
  for (const write of writes) {
    try {
      write.save();
      done.push(write);
    } catch (error) {
      const stuck = done.reverse().filter(item => { try { item.undo(); return false; } catch { return true; } });
      throw new WriteError(write.file, [...error instanceof StuckError ? [write.file] : [], ...stuck.map(item => item.file)], error);
    }
  }
}
