// The settings that TOW keeps in a vault (tow/, or .tow/ and the root in older ones) and in a project (.tow/), and where the
// user's vault is. The command line of this package uses none of it: which folders hold notes is up to its caller.
import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { isRecord, isStringList } from '../core/guards.ts';
import { isInside, isSamePlace, plainPath, realPlace, VaultError } from './place.ts';
import { readText } from './write.ts';

// Settings that are missing where they are needed, can't be read or are wrong.
export class SettingsError extends VaultError {}

export type VaultLayout = 'tow' | 'dot' | 'legacy' | 'plain';
export type VaultSettings = Record<typeof KEYS[number], string>;

export const PARA = ['projects', 'areas', 'resources', 'archives'] as const;
const KEYS = [...PARA, 'projectArchive', 'tagDictionary', 'categoryDictionary', 'inbox', 'attachments', 'dailyNotes', 'misc', 'scope'] as const;
const FOLDERS: readonly string[] = [...PARA, 'projectArchive', 'inbox', 'misc'];
const ROOT_DEFAULTS: VaultSettings = {
  projects: '01_Projects',
  areas: '02_Areas',
  resources: '03_Resources',
  archives: '04_Archives',
  projectArchive: 'archive',
  tagDictionary: 'Tag-Dictionary.json',
  categoryDictionary: 'Category-Dictionary.md',
  inbox: '00_Inbox',
  attachments: '99_Etc/attachments',
  dailyNotes: '02_Areas/daily-notes',
  misc: '99_Etc',
  scope: 'para',
};
const defaultsIn = (folder: string): VaultSettings => ({
  ...ROOT_DEFAULTS, tagDictionary: `${folder}/tag-dictionary.json`, categoryDictionary: `${folder}/category-dictionary.json`,
});
export const VAULT_DEFAULTS = defaultsIn('tow');

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error);
const isMissing = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === 'ENOENT';
const isFile = (path: string): boolean => { try { return statSync(path).isFile(); } catch { return false; } };

// Also of a file in another encoding: it is still the settings of this folder, and reading them says what is wrong.
function kindOf(folder: string): unknown {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(folder, 'config.json'), 'utf8'));
    return isRecord(raw) ? raw.kind : undefined;
  } catch {
    return undefined;
  }
}
export const isProject = (folder: string): boolean => kindOf(join(folder, '.tow')) === 'project';

export function vaultLayout(folder: string): VaultLayout {
  if (kindOf(join(folder, 'tow')) === 'vault') return 'tow';
  if (kindOf(join(folder, '.tow')) === 'vault') return 'dot';
  if (isFile(join(folder, 'tow.json')) || isFile(join(folder, 'Category-Dictionary.md'))) return 'legacy';
  const dictionary = join(folder, 'Tag-Dictionary.json');
  if (!isFile(dictionary)) return 'plain';
  // An empty dictionary is the Obsidian plugin's first one, not a sign of a vault.
  try {
    const raw: unknown = JSON.parse(readText(dictionary));
    return isRecord(raw) && !Object.keys(raw).length ? 'plain' : 'legacy';
  } catch {
    return 'legacy';
  }
}

// What only a vault has beside its settings. A project has a tag dictionary and tags.md in .tow/ too.
const VAULT_FILES = {
  tow: ['tag-dictionary.json', 'tags.md', 'category-dictionary.json', 'categories.md'],
  '.tow': ['category-dictionary.json', 'categories.md'],
} as const;

// Throws when `folder` is a vault whose settings can't be read. Going on to another vault, or with the default folders,
// would write to the wrong place and search notes that the user left out. Anything else named tow stops nobody, and a vault
// in tow/ no longer uses .tow/.
function requireReadable(folder: string): void {
  if (kindOf(join(folder, 'tow')) === 'vault') return;
  for (const [name, files] of Object.entries(VAULT_FILES)) {
    const file = join(folder, name, 'config.json');
    const hasVaultFile = () => files.some(item => isFile(join(folder, name, item)));
    let text = '';
    let utf8 = true;
    let raw: unknown;
    let parseError: unknown;
    try {
      const bytes = readFileSync(file);
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      } catch {
        utf8 = false;
        text = bytes.toString('utf8');
      }
      raw = JSON.parse(text);
    } catch (error) {
      parseError = error;
    }
    if (parseError === undefined) {
      const kind = isRecord(raw) ? raw.kind : undefined;
      if (kind === 'vault' || (name === '.tow' && (kind === 'project' || kind === 'user'))) continue;
      if (!hasVaultFile()) continue;
      const problem = isRecord(raw) ? 'kind: must be "vault"' : 'must be a JSON object';
      throw new SettingsError(`${file} is there but can't be read as the settings of a vault: ${problem}; correct it first`);
    }
    const code = parseError instanceof Error && 'code' in parseError ? parseError.code : '';
    // No such file. A link that leads nowhere is one, since its disk can be unplugged.
    if (code === 'ENOTDIR' || code === 'EISDIR' || code === 'ENOENT' && !lstatSync(file, { throwIfNoEntry: false })) continue;
    // What a closed folder holds can't be known.
    const closed = (code === 'EACCES' || code === 'EPERM') && !existsSync(file);
    const plain = text.replaceAll('\0', '');
    if (!closed && !/"kind"\s*:\s*"vault"/.test(plain) && !hasVaultFile()) continue;
    const why = text.startsWith('\ufeff') ? 'it starts with a byte order mark (BOM); save it as UTF-8 without one'
      : !utf8 || text.includes('\0') ? 'it is not UTF-8 text; save it as UTF-8 first'
      : `${messageOf(parseError)}; correct it first`;
    throw new SettingsError(`${file} is there but can't be read as the settings of a vault: ${why}`, { cause: parseError });
  }
}

// The file with a vault's settings, relative to it; null for a folder that isn't a vault yet.
export const settingsFile = (layout: VaultLayout): string | null =>
  ({ tow: 'tow/config.json', dot: '.tow/config.json', legacy: 'tow.json', plain: null })[layout];

export function readVaultSettings(root: string, layout = vaultLayout(root)): VaultSettings {
  const defaults = layout === 'tow' ? VAULT_DEFAULTS : layout === 'dot' ? defaultsIn('.tow') : ROOT_DEFAULTS, file = settingsFile(layout);
  if (file === null || layout === 'legacy' && !existsSync(join(root, file))) return { ...defaults };
  try {
    // Folders and files are named as `scan` names them.
    return Object.fromEntries(Object.entries(parseVaultSettings(JSON.parse(readText(join(root, file))), defaults)).map(([key, value]) => [key, plainPath(root, value)])) as VaultSettings;
  } catch (error) {
    throw new SettingsError(`${file}: ${messageOf(error)}`, { cause: error });
  }
}

export function parseVaultSettings(raw: unknown, defaults: VaultSettings = VAULT_DEFAULTS): VaultSettings {
  if (!isRecord(raw)) throw new SettingsError('must be a JSON object');
  const { kind, ...settings } = raw;
  if ('kind' in raw && kind !== 'vault') throw new SettingsError('kind: must be "vault"');
  const unknown = Object.keys(settings).filter(key => !(KEYS as readonly string[]).includes(key)).sort();
  if (unknown.length) throw new SettingsError(`unknown keys: ${unknown.join(', ')}`);
  for (const [key, value] of Object.entries(settings)) {
    if (typeof value !== 'string' || !value) throw new SettingsError(`${key}: must be a non-empty string`);
    if (FOLDERS.includes(key)) {
      if (value.includes('/') || value.includes('\\') || /^[A-Za-z]:/.test(value) || value === '.' || value === '..') throw new SettingsError(`${key}: must be a single folder name, without '/'`);
    } else if (key === 'scope') {
      if (value !== 'para' && value !== 'vault') throw new SettingsError('scope: must be one of para, vault');
    } else {
      const parts = value.split('/').filter(part => part && part !== '.');
      if (key.endsWith('Dictionary') && value.endsWith('/')) throw new SettingsError(`${key}: must name a file, without a trailing '/'`);
      if (value.includes('\\') || /^[A-Za-z]:/.test(value) || isAbsolute(value) || value.startsWith('/') || parts.includes('..') || !parts.length) throw new SettingsError(`${key}: must be a vault-relative path without '..'`);
    }
  }
  return { ...defaults, ...settings as Partial<VaultSettings> };
}

// `start` and the folders above it, without the home folder and what is above that when `start` is in it.
export function* foldersUp(start: string, home: string): Generator<string> {
  const underHome = isInside(home, start);
  for (let at = realPlace(start); !(underHome && isSamePlace(at, home)); at = dirname(at)) {
    yield at;
    if (dirname(at) === at) return;
  }
}

export interface FoundVault { root: string; layout: VaultLayout; source: 'root' | 'ancestor' | 'TOW_VAULT' | 'user' }
export interface VaultQuery { cwd: string; home: string; env: Readonly<Record<string, string | undefined>>; root?: string | undefined }

// `root` when it is given, then a vault around the current folder, TOW_VAULT, and the user's connection in ~/.tow. null when
// there is none.
export function findVault({ cwd, home, env, root }: VaultQuery): FoundVault | null {
  const found = (value: string, source: FoundVault['source']): FoundVault => {
    const place = realPlace(resolve(cwd, value.replace(/^~(?=$|[\\/])/, () => home)));
    if (!statSync(place, { throwIfNoEntry: false })?.isDirectory()) throw new SettingsError(`configured vault does not exist or is not a directory: ${place}`);
    requireReadable(place);
    return { root: place, layout: vaultLayout(place), source };
  };
  if (root !== undefined) return found(root, 'root');
  for (const folder of foldersUp(cwd, home)) {
    requireReadable(folder);
    if (vaultLayout(folder) !== 'plain') return found(folder, 'ancestor');
  }
  if (env.TOW_VAULT) return found(env.TOW_VAULT, 'TOW_VAULT');
  const connected = userVault(home);
  return connected === null ? null : found(connected, 'user');
}

export function userVault(home: string): string | null {
  const file = join(home, '.tow', 'config.json');
  let raw: unknown;
  try {
    raw = JSON.parse(readText(file));
  } catch (error) {
    if (isMissing(error)) return null;
    throw new SettingsError(`invalid user config ${file}: ${messageOf(error)}`, { cause: error });
  }
  if (!isRecord(raw) || Object.keys(raw).length !== 2 || raw.kind !== 'user' || typeof raw.vault !== 'string' || !isAbsolute(raw.vault)) {
    throw new SettingsError(`invalid user config ${file}: expected {"kind": "user", "vault": <absolute path>}`);
  }
  return raw.vault;
}

export interface ProjectSettings { docs: string[]; exclude: string[] }

// Which documents a project has. null when it has no .tow/config.json.
export function readProjectSettings(root: string): ProjectSettings | null {
  const file = join(root, '.tow', 'config.json');
  let raw: unknown;
  try {
    raw = JSON.parse(readText(file));
  } catch (error) {
    if (isMissing(error)) return null;
    throw new SettingsError(`can't read ${file}: ${messageOf(error)}`, { cause: error });
  }
  if (!isRecord(raw)) throw new SettingsError(`${file} must hold a JSON object`);
  if (raw.kind !== 'project') throw new SettingsError(`${file}: expected kind "project"`);
  const { docs = [], exclude = [] } = raw;
  if (!isStringList(docs) || !isStringList(exclude)) throw new SettingsError('project config docs and exclude must be lists of strings');
  return { docs: docs.map(doc => plainPath(root, doc)), exclude: [...exclude] };
}

export const inDocs = (path: string, docs: readonly string[]): boolean =>
  !docs.length || docs.map(doc => doc.replace(/\/+$/, '')).some(doc => path === doc || path.startsWith(`${doc}/`));
