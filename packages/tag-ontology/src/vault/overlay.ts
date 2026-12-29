// Overlay tag files (TOW's .tow/documents*.json shape): note path -> { tags }. Format: docs/cli.md, Notes.
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fold, isRecord, isStringList } from '../core/guards.ts';
import { issue, type Issue } from '../core/validate.ts';
import { serialize, type RawDictionary } from '../core/dictionary.ts';
import { cleanTags } from './frontmatter.ts';
import { isInside, LinkError, plainName, plainPath, requireInside, shownPath, VaultError } from './place.ts';
import { fileWrite, readText, type Write } from './write.ts';

// A malformed overlay file or note path inside one, which the CLI reports as wrong usage.
export class OverlayError extends VaultError {}

export function readOverlay(root: string, files: readonly string[]): Map<string, string[]> {
  const overlay = new Map<string, string[]>();
  for (const file of files) {
    const path = isAbsolute(file) ? file : resolve(root, file);
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path, 'utf8')); }
    catch (error) {
      if (error instanceof SyntaxError) throw new OverlayError(`${path}: overlay file is not valid JSON.`);
      throw error;
    }
    if (!isRecord(raw)) throw new OverlayError(`${path}: expected an object mapping note paths to { tags: string[] }.`);
    for (const [key, value] of Object.entries(raw)) {
      const notePath = plainPath(root, key.replace(/^\.\//, ''));
      if (isAbsolute(key) || /^[A-Za-z]:\//.test(key) || key.includes('\\') || notePath.split('/').some(part => !part || part === '.' || part === '..')) {
        throw new OverlayError(`${path}: invalid overlay note path ${key}.`);
      }
      const resolved = resolve(root, notePath);
      const fromRoot = relative(root, resolved);
      if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
        throw new OverlayError(`${path}: overlay note path ${key} is outside the vault root.`);
      }
      if (!isRecord(value) || !isStringList(value.tags)) {
        throw new OverlayError(`${path}: overlay entry ${key} must have a tags array of strings.`);
      }
      const tags = overlay.get(notePath) ?? [];
      for (const tag of cleanTags(value.tags)) if (!tags.includes(tag)) tags.push(tag);
      overlay.set(notePath, tags);
    }
  }
  return overlay;
}

export function overlayIssues(root: string, overlay: Map<string, string[]>, scanned: ReadonlySet<string>): Issue[] {
  const issues: Issue[] = [];
  for (const path of overlay.keys()) {
    if (scanned.has(path)) continue;
    let parent = root, exists = true;
    for (const part of path.split('/')) {
      let entries: string[];
      try { entries = readdirSync(parent); }
      catch (error) {
        if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) { exists = false; break; }
        throw error;
      }
      const matched = entries.includes(part) ? part : entries.find(entry => plainName(parent, entry) === part);
      if (matched === undefined) { exists = false; break; }
      const child = resolve(parent, matched);
      const stat = lstatSync(child, { throwIfNoEntry: false });
      // In-vault symlinks stay silently ignored per docs/cli.md; never follow symlinks escaping the root, dangling, or looping.
      if (!stat || (stat.isSymbolicLink() && (!isInside(root, child) || !existsSync(child)))) { exists = false; break; }
      parent = child;
    }
    if (!exists) issues.push(issue('overlay-missing-note', `Overlay tags refer to missing file ${path}.`, { path }));
  }
  return issues;
}

// Where TOW keeps the tags of a project's documents. The second file stays out of Git in a shared project.
export const OVERLAY_FILES = ['.tow/documents.json', '.tow/documents.local.json'] as const;

// Replacing the tag `from` with `to` in the overlay files, of all documents or those at `paths`. Tags match as everywhere,
// without case and a leading #. Everything else of an entry stays. Throws before anything is
// written when a file can't be read or a link leads out of `root`.
export function planOverlayRename(root: string, from: string, to: string, paths?: readonly string[], files: readonly string[] = OVERLAY_FILES): { paths: string[]; writes: Write[] } {
  const plain = (tag: string): string => fold(tag.trim().replace(/^#/, ''));
  const old = plain(from), next = plain(to), wanted = paths && new Set(paths), changed = new Set<string>(), writes: Write[] = [];
  for (const name of files) {
    const file = resolve(root, name);
    let stat;
    try {
      stat = lstatSync(file, { throwIfNoEntry: false });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOTDIR') continue;
      throw error;
    }
    if (!stat) continue;
    requireInside(root, dirname(file));
    if (stat.isSymbolicLink()) throw new LinkError(`Nothing was written. ${shownPath(root, file)} is a symbolic link. Replace the link with a file of its own.`);
    const text = readText(file);
    readOverlay(root, [name]);
    const entries = JSON.parse(text) as Record<string, { tags: string[] }>;
    let any = false;
    for (const [key, entry] of Object.entries(entries)) {
      const path = plainPath(root, key.replace(/^\.\//, ''));
      if (wanted && !wanted.has(path) || !entry.tags.some(tag => plain(tag) === old)) continue;
      // An entry that has the new tag already, in any case, keeps its own.
      let present = old !== next && entry.tags.some(tag => plain(tag) === next);
      const updated = entry.tags.flatMap(tag => {
        if (plain(tag) !== old) return [tag];
        if (present) return [];
        present = true;
        return [to];
      });
      if (updated.length === entry.tags.length && updated.every((tag, i) => tag === entry.tags[i])) continue;
      entry.tags = updated;
      any = true;
      changed.add(path);
    }
    if (!any) continue;
    const content = serialize(entries as unknown as RawDictionary);
    writes.push(fileWrite(file, text, text.includes('\r\n') ? content.replaceAll('\n', '\r\n') : content));
  }
  return { paths: [...changed], writes };
}
