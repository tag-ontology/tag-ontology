// Which note a link target names, by Obsidian's rules as far as docs/cli.md (Links) says.
import { posix } from 'node:path';
import { fold } from '../core/guards.ts';

function normalizeVaultPath(path: string): string | null {
  const normalized = posix.normalize(path);
  return normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.startsWith('/')
    ? null
    : normalized;
}

// Code-unit order, so ties never depend on the host locale.
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface LinkResolver {
  resolve(from: string, target: string): string | null;
}

export function createLinkResolver(paths: readonly string[]): LinkResolver {
  const pathSet = new Set(paths);
  const pathByNfc = new Map<string, string>();
  const byBase = new Map<string, { path: string; lower: string }[]>();

  for (const path of paths) {
    const nfc = path.normalize('NFC');
    if (!pathByNfc.has(nfc)) pathByNfc.set(nfc, path);
    const lower = fold(path);
    const slash = lower.lastIndexOf('/');
    const base = slash === -1 ? lower : lower.slice(slash + 1);
    let bucket = byBase.get(base);
    if (!bucket) byBase.set(base, bucket = []);
    bucket.push({ path, lower });
  }

  const tryExact = (candidate: string | null): string | null => {
    if (candidate === null) return null;
    if (pathSet.has(candidate)) return candidate;
    return pathByNfc.get(candidate.normalize('NFC')) ?? null;
  };

  return {
    resolve(from: string, target: string): string | null {
      if (!target) return null;
      const candidates = /\.md$/i.test(target) ? [target] : [target, `${target}.md`];
      const relativeOnly = target.startsWith('./') || target.startsWith('../');
      const fromDir = posix.dirname(from);
      const folderRelative = (candidate: string) =>
        candidate.startsWith('/') ? null : normalizeVaultPath(posix.join(fromDir, candidate));

      if (relativeOnly) {
        for (const candidate of candidates) {
          const hit = tryExact(folderRelative(candidate));
          if (hit !== null) return hit;
        }
        return null;
      }

      for (const candidate of candidates) {
        const hit = tryExact(normalizeVaultPath(candidate));
        if (hit !== null) return hit;
      }
      for (const candidate of candidates) {
        const hit = tryExact(folderRelative(candidate));
        if (hit !== null) return hit;
      }

      const needle = fold(/\.md$/i.test(target) ? target : `${target}.md`);
      const slash = needle.lastIndexOf('/');
      const base = slash === -1 ? needle : needle.slice(slash + 1);
      const bucket = byBase.get(base);
      if (!bucket) return null;
      let best: string | null = null;
      for (const entry of bucket) {
        if (entry.lower !== needle && !entry.lower.endsWith(`/${needle}`)) continue;
        if (best === null || entry.path.length < best.length || (entry.path.length === best.length && compare(entry.path, best) < 0)) {
          best = entry.path;
        }
      }
      return best;
    },
  };
}

export function resolveLink(paths: readonly string[], from: string, target: string): string | null {
  return createLinkResolver(paths).resolve(from, target);
}
