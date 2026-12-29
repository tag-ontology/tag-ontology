// Where a path leads, on any disk: links, other spellings of a folder, and names that a disk writes in another form.
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, parse, relative, resolve, sep } from 'node:path';

// What stops this package from reading or writing the user's files; its subclasses say what.
export class VaultError extends Error {}

// The path without links, also when its end, or what a link leads to, does not exist yet. It keeps the drive or share it
// was given by: on Windows the native name would turn Z: into the server's path. Node's own realpathSync is not used: it
// takes the .. of a link's target as text, where the system first follows the link before it.
function resolvePlace(path: string): { path: string; looped: boolean } {
  const full = resolve(path), split = (text: string): string[] => text.split(process.platform === 'win32' ? /[\\/]/ : '/').filter(part => part && part !== '.');
  let at = parse(full).root, links = 0;
  const left = split(full.slice(at.length));
  while (left.length) {
    const part = left.shift()!, next = join(at, part);
    if (part === '..') { at = dirname(at); continue; }
    let target: string | undefined;
    try { target = readlinkSync(next); } catch { /* A file, a folder, or nothing. */ }
    if (target === undefined) { at = next; continue; }
    // A circle leads nowhere, and nothing can be opened by it.
    if (++links > 100) return { path: full, looped: true };
    // Windows takes .. as text, also here.
    if (process.platform === 'win32') target = normalize(target);
    if (isAbsolute(target)) { at = parse(target).root; target = target.slice(at.length); }
    left.unshift(...split(target));
  }
  // The system has the last word about what is there.
  const [found, wanted] = [idOf(at), idOf(full)];
  if (wanted !== null && found !== wanted) try { return { path: realpathSync.native(full), looped: false }; } catch { /* It is gone. */ }
  return { path: at, looped: false };
}

export function realPlace(path: string): string {
  return resolvePlace(path).path;
}

// The number the disk has for a file or folder. It is the same by every name (d: and D:, RUNNER~1, Z: and \\server\share).
// null when there is none; some network disks answer 0.
function idOf(path: string): string | null {
  try {
    const { dev, ino } = statSync(path, { bigint: true });
    return ino === 0n ? null : `${String(dev)}:${String(ino)}`;
  } catch {
    return null;
  }
}

export function isSamePlace(a: string, b: string): boolean {
  const [one, two] = [idOf(a), idOf(b)];
  // `relative` ignores case on Windows.
  return one !== null && two !== null ? one === two : relative(realPlace(a), realPlace(b)) === '';
}

// The way from `root` to `path` with every link followed, with /; '' for the root itself, null when it lies elsewhere or loops.
export function pathWithin(root: string, path: string): string | null {
  const resolved = resolvePlace(path);
  if (resolved.looped || resolvePlace(root).looped) return null;
  const parts: string[] = [];
  for (let at = resolved.path; ; at = dirname(at)) {
    if (isSamePlace(at, root)) return parts.join('/');
    if (dirname(at) === at) return null;
    parts.unshift(basename(at));
  }
}

export const isInside = (root: string, path: string): boolean => pathWithin(root, path) !== null;

// The first link on the way from `root` to `path`, relative to `root`; null when there is none.
export function linkBetween(root: string, path: string): string | null {
  let at = root;
  for (const part of relative(root, path).split(sep)) {
    at = join(at, part);
    if (lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) return posixPath(relative(root, at));
  }
  return null;
}

// `path` as messages show it: from `root`, with / on Windows too.
export const shownPath = (root: string, path: string): string => posixPath(relative(root, path));

// A link leads somewhere that must not be written.
export class LinkError extends VaultError {}

// Why `files`, which a link leads out of `root`, were left as they are. It says nothing about other files.
export function leadsOutMessage(root: string, files: readonly string[]): string {
  const names = files.map(file => shownPath(root, file)), links = [...new Set(files.map(file => linkBetween(root, file) ?? shownPath(root, file)))];
  const why = names.join() === links.join() ? ', which is a link that leads' : `, because ${links.join(', ')} is a link that leads`;
  return `Left as it is: ${names.join(', ')}${why} out of this folder. Replace the link with a file or folder of its own.`;
}

// Throws when `folder` lies outside `root` or can't be reached because of a link. A project from somewhere else can hold
// one, such as `.tow/` itself, that leads a write to any file of the user.
export function requireInside(root: string, folder: string): void {
  for (let at = folder; !isSamePlace(at, root) && dirname(at) !== at; at = dirname(at)) requireTarget(root, at);
  if (!isInside(root, folder)) throw new LinkError(`Nothing was written. ${leadsOutMessage(root, [folder])}`);
}

// Throws when `path` is a link to something that does not exist.
export function requireTarget(root: string, path: string): void {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() && !existsSync(path)) {
    throw new LinkError(`Nothing was written: ${shownPath(root, path)} is a link to something that does not exist. Remove the link first.`);
  }
}

export const posixPath = (path: string): string => path.split(sep).join('/');

// ---- Names. macOS writes 한글.md on USB disks (exFAT, FAT) as decomposed letters, and Git, editors and stored paths have
// the composed ones. Both open the file there, so the composed name is used wherever it names the same file. On Linux they
// can be two files, and each keeps its own name.

// `name` of an entry of `folder`, composed when that names the same entry.
export function plainName(folder: string, name: string): string {
  const composed = name.normalize('NFC');
  if (composed === name) return name;
  const id = idOf(join(folder, name));
  return id !== null && id === idOf(join(folder, composed)) ? composed : name;
}

// The same for each part of a path below `root`, with / between them.
export function plainPath(root: string, path: string): string {
  if (path === path.normalize('NFC')) return path;
  const parts: string[] = [];
  for (const part of path.split('/')) parts.push(plainName(join(root, ...parts), part));
  return parts.join('/');
}

// Whether a file is there by exactly this name, also on a disk that takes a.md for A.md.
export function hasFile(root: string, path: string): boolean {
  let folder = root;
  for (const part of path.split('/')) {
    let entries: string[];
    try { entries = readdirSync(folder); } catch { return false; }
    if (!entries.includes(part) && !entries.some(entry => entry.normalize('NFC') === part && plainName(folder, entry) === part)) return false;
    folder = join(folder, part);
  }
  return statSync(folder, { throwIfNoEntry: false })?.isFile() ?? false;
}

// Whether `path` is a path below a root as TOW stores it: relative, with /, and without . and ..
export const isStoredPath = (path: string): boolean =>
  path !== '' && !isAbsolute(path) && !/^[A-Za-z]:\//.test(path) && !path.includes('\\') && !path.split('/').some(part => !part || part === '.' || part === '..');
