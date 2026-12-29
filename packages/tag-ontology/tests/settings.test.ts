import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { findVault, inDocs, isProject, parseVaultSettings, planOverlayRename, readProjectSettings, readVaultSettings, realPlace, scan, SettingsError, VAULT_DEFAULTS, vaultLayout, writeAll } from '../src/vault/index.ts';
import { DISKS, folder } from './disks.ts';

function write(root: string, files: Record<string, unknown>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

test('a vault is known by its settings, or by the dictionaries of older versions', t => {
  const at = folder(t);
  for (const [files, layout] of [
    [{}, 'plain'], [{ 'tow/config.json': { kind: 'vault' }, '.tow/config.json': { kind: 'vault' } }, 'tow'], [{ '.tow/config.json': { kind: 'vault' } }, 'dot'], [{ '.tow/config.json': { kind: 'project' } }, 'plain'],
    [{ 'tow.json': '{}' }, 'legacy'], [{ 'Category-Dictionary.md': '' }, 'legacy'], [{ 'Tag-Dictionary.json': '{\n}\n' }, 'plain'], [{ 'Tag-Dictionary.json': '{"a": {}}' }, 'legacy'], [{ 'Tag-Dictionary.json': '{' }, 'legacy'],
    [{ 'tow/config.json': '{', 'tow/tag-dictionary.json': '{}' }, 'plain'],
  ] as const) assert.equal(vaultLayout(write(join(at, String(Math.random())), { ...files, 'x': '' })), layout, JSON.stringify(files));
});

test('settings are checked, and join the defaults of the layout', t => {
  const at = folder(t);
  assert.equal(readVaultSettings(write(join(at, 'a'), { 'tow/config.json': { kind: 'vault', inbox: 'In', scope: 'vault' } })).inbox, 'In');
  assert.equal(readVaultSettings(join(at, 'a')).tagDictionary, 'tow/tag-dictionary.json');
  assert.equal(readVaultSettings(write(join(at, 'b'), { '.tow/config.json': { kind: 'vault' } })).tagDictionary, '.tow/tag-dictionary.json');
  assert.equal(readVaultSettings(write(join(at, 'c'), { 'Category-Dictionary.md': '' })).tagDictionary, 'Tag-Dictionary.json');
  assert.throws(() => readVaultSettings(write(join(at, 'd'), { 'tow/config.json': { kind: 'vault', nope: 'x' } })), { message: 'tow/config.json: unknown keys: nope' });
  assert.deepEqual(parseVaultSettings({}), VAULT_DEFAULTS);
  for (const [raw, message] of [
    [[], /JSON object/], [{ kind: 'project' }, /kind: must be/], [{ inbox: '' }, /inbox: must be a non-empty string/], [{ inbox: 'a/b' }, /single folder name/], [{ inbox: 'a\\b' }, /single folder name/], [{ inbox: 'C:tmp' }, /single folder name/], [{ inbox: '..' }, /single folder name/], [{ scope: 'all' }, /para, vault/],
    [{ tagDictionary: 'x/' }, /trailing/], [{ tagDictionary: '../x' }, /without '\.\.'/], [{ tagDictionary: 'a\\b.json' }, /vault-relative/], [{ tagDictionary: 'C:/x.json' }, /vault-relative/], [{ attachments: '/x' }, /vault-relative/], [{ dailyNotes: './' }, /vault-relative/],
  ] as const) assert.throws(() => parseVaultSettings(raw), (error: unknown) => error instanceof SettingsError && message.test(error.message), JSON.stringify(raw));
});

for (const disk of DISKS) test(`the vault of a command is found (${disk})`, t => {
  const at = realPlace(folder(t, disk)), home = write(join(at, 'home'), { 'notes.txt': '' }), vault = write(join(at, '볼트'), { 'tow/config.json': { kind: 'vault' }, '문서/a.md': '' });
  const other = write(join(home, 'other'), { '.tow/config.json': { kind: 'vault' } }), project = write(join(home, 'project'), { 'a.md': '' });
  const find = (cwd: string, env = {}, root?: string) => { const found = findVault({ cwd, home, env, root }); return found && [found.root, found.source]; };
  assert.equal(find(project), null);
  assert.deepEqual(find(join(vault, '문서')), [vault, 'ancestor']);
  assert.deepEqual(find(project, { TOW_VAULT: vault }), [vault, 'TOW_VAULT']);
  assert.deepEqual(find(vault, { TOW_VAULT: other }), [vault, 'ancestor']);
  assert.deepEqual(find(vault, {}, '~/other'), [other, 'root']);
  write(home, { '.tow/config.json': { kind: 'user', vault: other } });
  assert.deepEqual(find(project), [other, 'user']);
  write(home, { 'tow/config.json': { kind: 'vault' } });
  assert.deepEqual(find(project), [other, 'user'], 'the home folder itself is not looked at');
  assert.throws(() => find(project, { TOW_VAULT: join(at, 'gone') }), /does not exist/);
  write(home, { '.tow/config.json': { kind: 'user', vault: 'relative' } });
  assert.throws(() => find(project), /invalid user config/);
});

test('settings that can not be read never lead to another vault', t => {
  const at = realPlace(folder(t)), home = join(at, 'home'), other = write(join(at, 'other'), { 'tow/config.json': { kind: 'vault' } });
  write(home, { '.tow/config.json': { kind: 'user', vault: other } });
  const find = (root: string) => findVault({ cwd: join(root, 'notes'), home, env: {} });
  const broken = (name: string, files: Record<string, unknown>) => write(join(at, name), { ...files, 'notes/a.md': 'x' });
  for (const [i, file] of ['tow/config.json', '.tow/config.json'].entries()) {
    // Another encoding: the vault is known, and reading its settings says why they can't be used.
    const encoded = broken(`encoded${i}`, { [file]: '' });
    writeFileSync(join(encoded, file), Buffer.from('{"kind": "vault", "inbox": "\xb0\xa1"}', 'latin1'));
    assert.equal(find(encoded)?.root, encoded);
    assert.throws(() => readVaultSettings(encoded), /not UTF-8 text/);
    const cut = broken(`cut${i}`, { [file]: '{"kind": "vault", "inbox": ' });
    assert.throws(() => find(cut), (error: Error) => error instanceof SettingsError && error.message.includes(`${join(cut, file)} is there but can't be read`));
    // Nor when it is the vault that the user named or connected.
    assert.throws(() => findVault({ cwd: at, home, env: {}, root: cut }), /can't be read/);
    assert.throws(() => findVault({ cwd: at, home, env: { TOW_VAULT: cut } }), /can't be read/);
  }
  // Broken settings that nothing uses stop nobody: those of an older version beside the new ones, and tow/ in a project.
  const moved = broken('moved', { 'tow/config.json': { kind: 'vault' }, '.tow/config.json': '{"kind": "vault",' });
  assert.equal(find(moved)?.root, moved);
  assert.equal(find(broken('tool', { '.tow/config.json': { kind: 'project' }, 'tow/config.json': '{' }))?.root, other);
  assert.equal(find(broken('directory', { 'tow/config.json/x': '' }))?.root, other);
  // Something else named tow, in the folder or above it, such as the launcher ~/.local/bin/tow.
  for (const files of [{ tow: 'a script' }, { '.tow': 'a file' }, { 'tow/config.json': '{ // of another tool\n}' }]) assert.equal(find(broken(String(Math.random()), files))?.root, other);
  // A vault shows by its other files when its settings say nothing, also when it is a project too.
  for (const files of [
    { 'tow/config.json': '', 'tow/tags.md': '' }, { '.tow/config.json': '', '.tow/categories.md': '' },
    { 'tow/config.json': '', 'tow/tag-dictionary.json': '{}', '.tow/config.json': { kind: 'project' } }, { 'tow/config.json': '\ufeff{"kind": "vault"}' },
  ]) assert.throws(() => find(broken(String(Math.random()), files)), SettingsError, JSON.stringify(files));
  // Valid JSON with a missing or wrong kind beside vault files is still a broken vault, while a project, user config or another tool passes.
  for (const files of [
    { 'tow/config.json': { scope: 'vault' }, 'tow/tag-dictionary.json': '{}' },
    { 'tow/config.json': { kind: 'vaul' }, 'tow/tag-dictionary.json': '{}' },
    { 'tow/config.json': {}, 'tow/tag-dictionary.json': '{}' },
    { '.tow/config.json': {}, '.tow/categories.md': '' },
  ]) assert.throws(() => find(broken(String(Math.random()), files)), /kind: must be "vault"/, JSON.stringify(files));
  for (const raw of [[], null, 'x', 42]) {
    assert.throws(() => find(broken(String(Math.random()), { 'tow/config.json': JSON.stringify(raw), 'tow/tag-dictionary.json': '{}' })), /must be a JSON object/, JSON.stringify(raw));
  }
  assert.equal(find(broken('proj-cats', { '.tow/config.json': { kind: 'project' }, '.tow/categories.md': '' }))?.root, other);
  const userHome = broken('user-cats', { '.tow/config.json': { kind: 'user', vault: other }, '.tow/categories.md': '' });
  assert.equal(findVault({ cwd: userHome, home: userHome, env: {}, root: userHome })?.layout, 'plain');
  assert.equal(find(broken('dir-tags', { 'tow/config.json': {}, 'tow/tags.md/x': '' }))?.root, other);
  for (const files of [{ 'tow/config.json': { other: 1 } }, { 'tow/config.json': { kind: 'project' } }]) {
    assert.equal(find(broken(String(Math.random()), files))?.root, other);
  }
  // UTF-16LE/BE settings without sibling files, BOM-only UTF-16LE beside a dictionary, and truncated Latin-1 are reported as non-UTF-8.
  for (const [name, bytes, extra] of [
    ['utf16le', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('{"kind":"vault"}', 'utf16le')]), {}],
    ['utf16be', Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('{"kind":"vault"}', 'utf16le').swap16()]), {}],
    ['utf16le-bom', Buffer.from([0xff, 0xfe]), { 'tow/tag-dictionary.json': '{}' }],
    ['latin1-cut', Buffer.from('{"kind":"vault","inbox":"\xb0\xa1"', 'latin1'), {}],
  ] as const) {
    const dir = broken(name, { 'tow/config.json': '', ...extra });
    writeFileSync(join(dir, 'tow/config.json'), bytes);
    assert.throws(() => find(dir), /not UTF-8 text/, name);
  }
  if (process.platform !== 'win32') {
    const unplugged = broken('unplugged', { 'tow/tags.md': '' });
    symlinkSync(join(at, 'gone.json'), join(unplugged, 'tow/config.json'));
    assert.throws(() => find(unplugged), /can't be read/);
  }
  // A project in another encoding is still one. One with broken settings is not a vault, and has the connected one.
  const project = broken('project', { '.tow/config.json': '' });
  writeFileSync(join(project, '.tow/config.json'), Buffer.from('{"kind": "project", "docs": ["\xb0\xa1"]}', 'latin1'));
  assert.equal(isProject(project), true);
  assert.throws(() => readProjectSettings(project), /not UTF-8 text/);
  assert.equal(find(broken('cut project', { '.tow/config.json': '{"kind": "project", ' }))?.root, other);
});

test('a project says which documents it has', t => {
  const at = folder(t);
  assert.equal(readProjectSettings(at), null);
  write(at, { '.tow/config.json': { kind: 'project', docs: ['docs/'], exclude: ['x'] } });
  assert.ok(isProject(at));
  const settings = readProjectSettings(at)!;
  assert.deepEqual(settings, { docs: ['docs/'], exclude: ['x'] });
  assert.deepEqual(['docs/a.md', 'docs', 'docs2/a.md'].map(path => inDocs(path, settings.docs)), [true, true, false]);
  for (const [raw, message] of [['[]', /JSON object/], ['{', /can't read/], [{ kind: 'vault' }, /kind "project"/], [{ kind: 'project', docs: 'x' }, /lists of strings/]] as const) {
    write(at, { '.tow/config.json': raw });
    assert.throws(() => readProjectSettings(at), message);
  }
});

for (const disk of DISKS) test(`a tag is renamed in .tow/ (${disk})`, t => {
  const at = write(folder(t, disk), { '문서/한글.md': 'x', 'b.md': 'x', 'c.md': 'x' });
  const shared = { '문서/한글.md': { tags: ['RAG', 'llm'], sha256: '0', more: 1 }, './b.md': { tags: ['rag', 'New'] }, 'c.md': { tags: ['ragged'] } };
  write(at, { '.tow/documents.json': shared, '.tow/documents.local.json': '{\r\n"문서/한글.md": {"tags": ["#rag"]}\r\n}\r\n' });
  const before = readFileSync(join(at, '.tow/documents.json'), 'utf8'), plan = planOverlayRename(at, 'rag', 'new');
  assert.deepEqual(plan.paths, ['문서/한글.md', 'b.md']);
  assert.equal(readFileSync(join(at, '.tow/documents.json'), 'utf8'), before, 'nothing is written yet');
  assert.deepEqual(planOverlayRename(at, 'rag', 'new', ['c.md']).writes, []);
  writeAll(plan.writes);
  assert.deepEqual(JSON.parse(readFileSync(join(at, '.tow/documents.json'), 'utf8')), { '문서/한글.md': { tags: ['new', 'llm'], sha256: '0', more: 1 }, './b.md': { tags: ['New'] }, 'c.md': { tags: ['ragged'] } });
  assert.equal(readFileSync(join(at, '.tow/documents.local.json'), 'utf8'), '{\r\n"문서/한글.md": {"tags": ["new"]}\r\n}\r\n');
  write(at, { '.tow/documents.local.json': '{,' });
  assert.throws(() => planOverlayRename(at, 'new', 'x'), /not valid JSON/);
});

for (const disk of DISKS) test(`settings name folders as the scan does (${disk})`, t => {
  const at = folder(t, disk), loose = '문서'.normalize('NFD');
  write(at, { [`${loose}/a.md`]: 'x', 'tow/config.json': { kind: 'vault', projects: loose, tagDictionary: `${loose}/새로운.json` }, '.tow/config.json': { kind: 'project', docs: [`${loose}/`] } });
  const [note] = scan(at).notes.map(({ path }) => path), settings = readVaultSettings(at);
  assert.equal(`${settings.projects}/a.md`, note);
  assert.equal(settings.tagDictionary, `${settings.projects}/새로운.json`);
  assert.ok(inDocs(note!, readProjectSettings(at)!.docs));
});
