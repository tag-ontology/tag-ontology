import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { DocumentSearch, Ontology, SearchError, type Conditions, type SearchNote, type SearchOptions } from '../src/index.ts';
import { cli, json } from './cli-helper.ts';

const dictionary = {
  authentication: { description: 'Knowing who the user is', aliases: ['인증', 'sign in'], broader: [] },
  'session-expiry': { description: '로그인 유지가 끝나는 조건', aliases: ['세션 만료'], broader: ['authentication'] },
  oauth: { description: 'Signing in with another account', broader: ['authentication'] },
  redis: { description: 'In-memory store', broader: [], related: ['session-expiry'] },
};
const files: Record<string, string> = {
  'a/timeout.md': '---\ntitle: 세션 만료 시간 조정\ndescription: 로그인이 30분마다 풀리는 원인\ntags: [session-expiry, redis]\ntype: note\n---\nTTL을 늘린다.\n',
  'a/oauth.md': '---\ntitle: OAuth setup\ndescription: 외부 계정으로 로그인\ntags: [oauth]\ntype: guide\n---\n토큰 발급 절차\n',
  'b/cache.md': '---\ntitle: Clearing the cache\ndescription: 배포 뒤 캐시\ntags: [redis, archive]\n---\nredis-cli flushall\n',
  'b/plain.md': 'A note without frontmatter. Error E8624\n',
};
const note = (path: string, tags: string[], frontmatter: Record<string, unknown> | null, body: string): SearchNote => ({ path, tags, frontmatter, body });
const notes = [
  note('a/timeout.md', ['session-expiry', 'redis'], { title: '세션 만료 시간 조정', description: '로그인이 30분마다 풀리는 원인', type: 'note' }, 'TTL을 늘린다.'),
  note('a/oauth.md', ['oauth'], { title: 'OAuth setup', description: '외부 계정으로 로그인', type: 'guide' }, '토큰 발급 절차'),
  note('b/cache.md', ['redis', 'archive'], { title: 'Clearing the cache', description: '배포 뒤 캐시' }, 'redis-cli flushall'),
  note('b/plain.md', [], null, 'A note without frontmatter. Error E8624'),
];
const search = (options?: SearchOptions, items = notes, dict: unknown = dictionary) => new DocumentSearch(new Ontology(dict, []), items, options);
const paths = (conditions: Conditions, options?: SearchOptions, items = notes) => search(options, items).searchDocs(conditions).documents.map(item => item.path);

test('a tag condition brings aliases and narrower tags, and joins them', () => {
  for (const [tags, expected] of [
    ['authentication', ['a/oauth.md', 'a/timeout.md']], ['인증', ['a/oauth.md', 'a/timeout.md']], ['"세션 만료"', ['a/timeout.md']],
    ['=authentication', []], ['#Redis', ['a/timeout.md', 'b/cache.md']], ['authentication AND redis', ['a/timeout.md']],
    ['redis NOT archive', ['a/timeout.md']], ['oauth OR redis AND archive', ['a/oauth.md', 'b/cache.md']],
    ['(oauth OR redis) AND NOT archive', ['a/oauth.md', 'a/timeout.md']], ['NOT authentication', ['b/cache.md', 'b/plain.md']],
  ] as const) assert.deepEqual(paths({ tags }), expected, tags);
});

test('every condition must hold', () => {
  assert.deepEqual(paths({ title: '세션' }), ['a/timeout.md']);
  assert.deepEqual(paths({ where: ['type=Guide'] }), ['a/oauth.md']);
  for (const path of ['b', 'b/', 'b/*']) assert.deepEqual(paths({ path }), ['b/cache.md', 'b/plain.md']);
  assert.deepEqual(paths({ path: '*' }), []);
  assert.deepEqual(paths({ tags: 'redis', about: '로그인' }), ['a/timeout.md']);
  assert.equal(paths({ about: '로그인이 자꾸 풀리는 문제' })[0], 'a/timeout.md');
});

test('the body is searched only when asked, and the line that matched is shown', () => {
  assert.deepEqual(paths({ about: 'E8624' }), []);
  const [found] = search().searchDocs({ body: 'e8624' }).documents;
  assert.deepEqual([found?.path, found?.match, found?.excerpt], ['b/plain.md', 'A note without frontmatter. Error E8624', 'A note without frontmatter. Error E8624']);
  assert.deepEqual(paths({ body: '"발급 절차"' }), ['a/oauth.md']);
  const both = [...notes, note('c/one.md', [], null, '토큰 토큰 토큰'), note('c/two.md', [], null, '토큰과 캐시')];
  assert.equal(paths({ body: '토큰 캐시' }, {}, both)[0], 'c/two.md');
});

test('the body is ranked by how often and how rarely its words occur, with the title', () => {
  const long = 'filler words here '.repeat(60);
  const some = [note('long.md', [], null, `${long} redis`), note('often.md', [], null, 'redis keeps redis keys'), note('Redis.md', [], null, 'an in-memory store'), note('none.md', [], null, 'nothing')];
  assert.deepEqual(paths({ body: 'the redis' }, {}, some).slice(0, 2).sort(), ['Redis.md', 'often.md']);
  assert.equal(search({}, some).searchDocs({ body: 'the redis' }).total, 3);
  assert.equal(search({}, some).searchDocs({ body: 'redis' }).documents.find(item => item.path === 'Redis.md')?.match, '');
  // Words that say nothing count only when there is nothing else.
  assert.deepEqual(paths({ body: 'an' }, {}, some), ['Redis.md']);
  const korean = [note('1.md', [], null, '캐시를 비운다'), note('2.md', [], null, '열쇠를 바꾼다')];
  assert.deepEqual(paths({ body: '캐시' }, {}, korean), ['1.md']);
});

test('a quoted phrase is found as it is written, and any of several is enough', () => {
  const some = [note('1.md', [], null, 'see [[Old title|it]]'), note('2.md', [], null, 'an old title'), note('3.md', [], null, 'getUserName() -> x'), note('4.md', [], null, 'user, name')];
  assert.deepEqual(paths({ body: '"[[old title"' }, {}, some), ['1.md']);
  assert.deepEqual(paths({ body: '"[[Old title" "UserName"' }, {}, some).sort(), ['1.md', '3.md']);
  assert.deepEqual(paths({ body: '->' }, {}, some), ['3.md']);
  const long = [note('1.md', [], null, `Many countries signed. ${'More followed later. '.repeat(20)}`)];
  assert.match(search({}, long).searchDocs({ body: 'countries' }).documents[0]?.match ?? '', /^Many countries signed/);
  assert.equal(search({}, some).searchDocs({ body: '"username"' }).documents[0]?.match, 'getUserName() -> x');
});

test('any property can be a condition', () => {
  const some = [note('1.md', [], { Status: 'Active', category: ['dev/git'] }, ''), note('2.md', [], { status: 'done', category: 'dev', year: 2026 }, ''), note('3.md', [], { category: 'development' }, '')];
  for (const [where, expected] of [
    [['status=active'], ['1.md']], [['category=dev'], ['1.md', '2.md']], [['category = dev', 'status!=done'], ['1.md']],
    [['status!=done'], ['1.md', '3.md']], [['year=2026'], ['2.md']], [['none=x'], []],
  ] as const) assert.deepEqual(paths({ where: [...where] }, {}, some), expected, where.join());
  for (const wrong of ['status', 'status=', '=x', '', '!=x', ' =ok', ' !=ok']) assert.throws(() => search({}, some).searchDocs({ where: [wrong] }), SearchError, wrong);
  assert.throws(() => search({}, some).searchDocs({ where: [] }), SearchError);
});

test('a single first-level heading is the title, and the file name is still found', () => {
  const heading = (path: string, ...texts: string[]) => ({ ...note(path, [], null, ''), headings: texts.map(text => ({ level: 1, text })) });
  const some = [heading('cli.md', 'The command line'), heading('daily.md', 'Morning', 'Evening'), note('own.md', [], { title: 'Own', aliases: ['무선랜 보안', 'WEP'] }, '')];
  assert.deepEqual(search({}, some).searchDocs({ path: '**' }).documents.map(item => item.title), ['The command line', 'daily', 'Own']);
  for (const given of [{ title: 'command' }, { title: 'cli' }, { about: 'cli' }]) assert.deepEqual(paths(given, {}, some), ['cli.md']);
  for (const given of [{ title: 'wep' }, { about: '무선랜' }, { body: '"무선랜 보안"' }]) assert.deepEqual(paths(given, {}, some), ['own.md']);
});

test('when about finds nothing, the same words are tried in the text', () => {
  assert.deepEqual(search().searchDocs({ about: 'E8624', path: 'b' }).next[0], { conditions: { path: 'b', body: 'E8624' }, total: 1, because: 'the words may be in the text' });
});

test('a card is the frontmatter, without the body', () => {
  assert.deepEqual(search().searchDocs({ path: 'a/timeout.md' }).documents, [{
    path: 'a/timeout.md', title: '세션 만료 시간 조정', description: '로그인이 30분마다 풀리는 원인',
    tags: ['session-expiry', 'redis'], properties: { type: 'note' }, length: 9,
  }]);
});

test('about looks at the fields it is given', () => {
  // The title and description by default; tags have their own condition.
  assert.deepEqual([paths({ about: 'expiry' }), paths({ about: '만료' }), paths({ about: '외부' })], [[], ['a/timeout.md'], ['a/oauth.md']]);
  assert.deepEqual(paths({ about: '인증 sign' }), []);
  assert.deepEqual(paths({ about: '만료' }, { about: ['description'] }), []);
  assert.deepEqual(paths({ about: '만료' }, { about: ['title'] }), ['a/timeout.md']);
  assert.deepEqual(paths({ about: 'expiry' }, { about: ['tags'] }), ['a/timeout.md']);
  assert.deepEqual(paths({ about: '만료' }, { about: ['aliases'] }), ['a/timeout.md']);
});

test('narrower tags stop at the depth given', () => {
  const deep = { ...dictionary, security: { description: '', broader: [] }, authentication: { ...dictionary.authentication, broader: ['security'] } };
  const count = (depth?: number) => search(depth === undefined ? {} : { depth }, notes, deep).searchDocs({ tags: 'security' }).total;
  assert.deepEqual([count(0), count(1), count(2), count()], [0, 0, 2, 2]);
});

test('an unknown tag and a broken condition are errors, not empty results', () => {
  assert.throws(() => search().searchDocs({ tags: 'session' }), (error: Error) => error instanceof SearchError && error.message.includes('session-expiry'));
  for (const tags of ['(redis', 'redis AND', 'redis )', 'OR redis', 'NOT']) assert.throws(() => search().searchDocs({ tags }), SearchError, tags);
  for (const given of [{ about: ' ' }, { title: '""' }, { body: '" "' }, {}]) assert.throws(() => search().searchDocs(given), SearchError);
  assert.equal(search().searchDocs({ tags: 'oauth AND redis' }).total, 0);
});

test('tags are found by name, alias and description, or listed by use', () => {
  const first = (query: string) => search().searchTags(query).tags[0]?.tag;
  assert.deepEqual(['세션 만료', 'Session Expiry', '로그인 유지', '인증', 'account'].map(first), ['session-expiry', 'session-expiry', 'session-expiry', 'authentication', 'oauth']);
  const all = search().searchTags();
  assert.deepEqual([all.total, all.tags[0]?.tag, search().searchTags('nothing-like-it-xyz').total], [5, 'redis', 0]);
  assert.deepEqual(search().searchTags('session-expiry').tags[0], {
    tag: 'session-expiry', documents: 1, aliases: ['세션 만료'], description: '로그인 유지가 끝나는 조건',
    broader: [{ tag: 'authentication', documents: 2 }], narrower: [], related: [{ tag: 'redis', documents: 2 }],
  });
  assert.equal(search().searchTags('', { limit: 1, offset: 4 }).tags.length, 1);
});

test('next searches run, find something and differ from the result', () => {
  for (const given of [{ tags: 'oauth AND redis' }, { tags: 'session-expiry' }, { path: '**' }, { tags: '"세션 만료" OR oauth', title: 'none' }]) {
    const engine = search(), all = { limit: 100 }, now = engine.searchDocs(given, all).documents.map(item => item.path).sort();
    const { next } = engine.searchDocs(given, { limit: 1 });
    assert.ok(next.length > 0 && next.length <= 5, JSON.stringify(given));
    for (const item of next) {
      const again = engine.searchDocs(item.conditions, all);
      assert.equal(again.total, item.total);
      assert.ok(again.total > 0);
      assert.notDeepEqual(again.documents.map(found => found.path).sort(), now);
    }
  }
  // The two notes found share no tag, so there is nothing to suggest.
  assert.deepEqual(search().searchDocs({ about: '로그인' }).next, []);
  assert.deepEqual(search().searchDocs({ tags: 'oauth AND redis' }, { next: false }).next, []);
});

test('words that name a tag lead to its notes and its other names', () => {
  const { next } = search().searchDocs({ body: 'please sign in now' });
  assert.deepEqual(next[0], { conditions: { tags: 'authentication' }, total: 2, because: 'authentication is a tag' });
  const items = [...notes, note('c.md', [], null, 'how to sign in')];
  assert.deepEqual(search(undefined, items).searchDocs({ body: 'authentication' }).next.slice(0, 2).map(item => item.because), ['authentication is a tag', 'other names of authentication']);
  assert.ok(!search().searchDocs({ body: 'nothing here' }).next.some(item => item.because.endsWith('is a tag')));
});

test('tag names that need quoting survive in next searches', () => {
  const dict = { 'security topics': { description: '', broader: [] }, authentication: { description: '', broader: ['security topics'] } };
  const odd = [note('1.md', ['a(b)', '=x'], null, 'q'), note('2.md', ['a(b)', '=x'], null, 'q'), note('3.md', ['authentication'], null, 'q'), note('4.md', ['OR', 'say"it'], null, 'z'), note('5.md', ['OR', 'say"it'], null, 'q')];
  const engine = search({}, odd, dict);
  for (const given of [{ tags: 'authentication' }, { body: 'q' }, { path: '**' }, { body: 'q', tags: 'NOT authentication' }]) {
    for (const item of engine.searchDocs(given, { limit: 1 }).next) assert.equal(engine.searchDocs(item.conditions).total, item.total);
  }
  assert.equal(engine.searchDocs({ tags: '"=x" AND "a(b)"' }).total, 2);
  assert.equal(engine.searchDocs({ tags: '"OR"' }).total, 2);
});

test('a tag name that starts with # is found, and # before a name is ignored', () => {
  const dict = { '#security': { description: '', broader: [] }, auth: { description: '', broader: ['#security'] } };
  const engine = search({}, [note('1.md', ['auth'], null, 'q'), note('2.md', ['#security'], null, 'q'), note('3.md', ['#security'], null, 'z')], dict);
  assert.deepEqual(['#security', '#auth', 'auth'].map(tags => engine.searchDocs({ tags }).total), [3, 1, 1]);
  assert.deepEqual(engine.searchDocs({ tags: 'auth' }).next.map(item => item.total), [3]);
});

test('a tag with no name is not a tag', () => {
  const engine = search({}, [note('1.md', ['', 'work'], null, 'q'), note('2.md', ['', 'work'], null, 'q'), note('3.md', [], null, 'q')], { '': { description: '', broader: [] }, work: { description: '', broader: [''] } });
  assert.deepEqual(engine.searchDocs({ body: 'q' }).next.map(item => item.conditions), [{ tags: 'work' }]);
  assert.deepEqual(engine.searchDocs({ tags: 'work' }).next, []);
});

test('a note tagged with an alias matches its canonical tag, parent, =tag, counts, about and next without ghost tags', () => {
  const security = {
    security: { description: 'Security', broader: [] },
    ...dictionary,
    authentication: { ...dictionary.authentication, broader: ['security'] },
  };
  const withAlias = [...notes, note('c.md', ['인증'], null, 'how to sign in')];
  const engine = search({}, withAlias, security);
  for (const tags of ['authentication', '인증', 'security']) {
    assert.deepEqual(engine.searchDocs({ tags }).documents.map(item => item.path).sort(), ['a/oauth.md', 'a/timeout.md', 'c.md'], tags);
  }
  assert.deepEqual(engine.searchDocs({ tags: '=authentication' }).documents.map(item => item.path), ['c.md']);
  assert.deepEqual(engine.searchDocs({ tags: '=인증' }).documents.map(item => item.path), ['c.md']);
  assert.equal(engine.searchTags('authentication').tags[0]?.documents, 3);
  assert.deepEqual(engine.searchTags('인증').tags.map(item => item.tag), ['authentication']);
  assert.deepEqual(
    engine.searchDocs({ body: 'authentication' }).next.slice(0, 2).map(item => [item.because, item.conditions.tags, item.total]),
    [['authentication is a tag', 'authentication', 3], ['other names of authentication', undefined, 1]],
  );
  assert.deepEqual(search({ about: ['aliases'] }, withAlias, security).searchDocs({ about: 'authentication' }).documents.map(item => item.path), ['c.md']);
  assert.deepEqual(search({ about: ['aliases'] }, withAlias, security).searchDocs({ about: 'sign in' }).documents.map(item => item.path), ['c.md']);
});

test('titles that are numbers, in capitals or not text are kept', () => {
  const odd = [note('1.md', [], { title: 1984 }, ''), note('2.md', [], { Title: 'Capital', Description: 'Said' }, ''), note('3.md', [], { title: { a: 1 } }, '')];
  const cards = search({}, odd).searchDocs({ path: '**' }).documents.map(item => [item.title, item.description, item.properties]);
  assert.deepEqual(cards, [['1984', undefined, {}], ['Capital', 'Said', {}], ['3', undefined, { title: { a: 1 } }]]);
  assert.deepEqual(paths({ title: '1984' }, {}, odd), ['1.md']);
});

test('paths follow the globs of --exclude, and decomposed Hangul is found', () => {
  const some = [note('README.md', [], null, ''), note('notes/x/README.md', [], null, ''), note('세션.md'.normalize('NFD'), [], null, '')];
  assert.deepEqual(paths({ path: '**/README.md' }, {}, some), ['README.md', 'notes/x/README.md']);
  assert.deepEqual(paths({ path: './notes' }, {}, some), ['notes/x/README.md']);
  for (const given of [{ title: '세션' }, { about: '세션' }, { path: '세션.md' }]) assert.equal(search({}, some).searchDocs(given).total, 1);
});

test('a word of one syllable is found with its particle', () => {
  const some = [note('1.md', [], { title: '책을 읽는 법' }, ''), note('2.md', [], { title: '책' }, ''), note('3.md', [], { title: '공책' }, '')];
  assert.deepEqual(paths({ about: '책' }, {}, some).sort(), ['1.md', '2.md']);
  assert.deepEqual(paths({ about: '책을' }, {}, some).sort(), ['1.md', '2.md']);
});

test('an English plural and its singular are one word', () => {
  const some = [note('1.md', [], { title: 'Physicists of two countries' }, ''), note('2.md', [], { title: 'A class on the virus' }, '')];
  for (const about of ['physicist', 'Country', 'countries']) assert.deepEqual(paths({ about }, {}, some), ['1.md'], about);
  assert.deepEqual(paths({ about: 'classes viru' }, {}, some), []);
  assert.deepEqual(paths({ about: 'virus' }, {}, some), ['2.md']);
  const dict = Object.fromEntries(['french-physicists', 'physicists', 'bakers'].map(tag => [tag, { description: '', broader: [] }]));
  assert.deepEqual(search({}, [], dict).searchTags('physicist').tags.map(item => item.tag), ['physicists', 'french-physicists']);
});

test('narrower tags are listed by the notes they bring', () => {
  const leaves = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`leaf-${i}`, { description: '', broader: ['top'] }]));
  const dict = { top: { description: '', broader: [] }, zoo: { description: '', broader: ['top'] }, deep: { description: '', broader: ['zoo'] }, ...leaves };
  const some = [...Object.keys(leaves).map(tag => note(`${tag}.md`, [tag], null, '')), note('d1.md', ['deep'], null, ''), note('d2.md', ['deep'], null, '')];
  assert.deepEqual(search({}, some, dict).searchTags('top').tags[0]?.narrower[0], { tag: 'zoo', documents: 2 });
});

function vault(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), 'tag-ontology-search-'));
  t.after(() => { rmSync(root, { recursive: true, force: true }); });
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  return root;
}

test('the commands read the files as they are now', t => {
  const root = vault(t), tags = join(root, 'Tag-Dictionary.json');
  // No dictionary yet: tags on notes still work.
  assert.equal(json(['search-docs', '--tags', 'redis'], root).doc.total, 2);
  assert.equal(cli(['search-docs', '--tags', 'redis', '--dictionary', 'none.json'], root).code, 2);
  writeFileSync(tags, JSON.stringify(dictionary));
  const run = json(['search-docs', '--tags', 'authentication', '--about', '로그인 풀리는', '--limit', '1'], root);
  assert.deepEqual([run.code, run.doc.command, run.doc.total, (run.doc.documents as { path: string }[])[0]?.path], [0, 'search-docs', 2, 'a/timeout.md']);
  writeFileSync(join(root, 'a/oauth.md'), '---\ntags: [redis]\n---\nretry rule');
  assert.equal(json(['search-docs', '--tags', 'oauth'], root).doc.total, 0);
  assert.equal(json(['search-docs', '--body', 'retry'], root).doc.total, 1);
  assert.deepEqual((json(['search-tags', '세션', '만료'], root).doc.tags as { tag: string }[])[0]?.tag, 'session-expiry');
  assert.equal(json(['search-tags', '--depth', '0', 'authentication'], root).code, 0);
});

test('only the notes in --files are read', t => {
  const root = vault(t), list = join(root, 'list.json');
  writeFileSync(list, JSON.stringify(['a/oauth.md', 'b/plain.md']));
  const found = (...args: string[]) => json(['search-docs', '--path', '**', '--files', list, ...args], root).doc;
  assert.deepEqual((found().documents as { path: string }[]).map(item => item.path), ['a/oauth.md', 'b/plain.md']);
  assert.equal(found('--exclude', 'b').total, 1);
  assert.equal(json(['search-tags', 'redis', '--files', list], root).doc.total, 0);
  writeFileSync(list, '[]');
  assert.equal(found().total, 0);
  for (const wrong of ['{}', '[1]', 'x', '["../x.md"]', '["gone.md"]']) {
    writeFileSync(list, wrong);
    assert.equal(cli(['search-docs', '--path', '**', '--files', list], root).code, 2, wrong);
  }
  assert.equal(cli(['search-docs', '--path', '**', '--files', 'gone.json'], root).code, 2);
  const piped = cli(['search-docs', '--path', '**', '--files', '-', '--json'], root, '["b/plain.md"]');
  assert.equal((JSON.parse(piped.stdout) as { total: number }).total, 1);
  assert.match(cli(['search-docs', '--path', '**', '--files', '-'], root).stderr, /Standard input isn't valid JSON/);
  writeFileSync(list, '["a"]');
  assert.match(cli(['search-docs', '--path', '**', '--files', list], root).stderr, /a is a folder/);
  assert.equal(json(['search-docs', '--where', 'type=note', '--where', 'title!=x'], root).doc.total, 1);
});

test('the commands tell wrong usage and unreadable frontmatter from no result', t => {
  const root = vault(t);
  writeFileSync(join(root, 'Tag-Dictionary.json'), JSON.stringify(dictionary));
  for (const args of [['--tags', 'session'], ['--tags', '(redis'], [], ['--limit', '0', '--tags', 'redis'], ['--offset', '-1', '--tags', 'redis'], ['redis']]) {
    const run = cli(['search-docs', ...args, '--json'], root);
    assert.deepEqual([run.code, run.stdout], [2, ''], args.join(' '));
  }
  assert.match(cli(['search-docs', '--tags', 'session'], root).stderr, /Unknown tag session\. Try: session-expiry/);
  assert.match(cli(['search-docs', '--tags', 'authentcation'], root).stderr, /Unknown tag authentcation\. Try: authentication/);
  assert.deepEqual((json(['search-tags', 'authentcation'], root).doc.tags as { tag: string }[]).map(item => item.tag), ['authentication']);
  assert.equal(json(['search-tags', 'qzxvw'], root).doc.total, 0);
  const short = search(undefined, notes, { algorithm: { description: '', broader: [] }, go: { description: '', broader: [] } });
  assert.deepEqual(short.searchTags('algortihm').tags.map(item => item.tag), ['algorithm', 'go']);
  assert.equal(search().searchDocs({ about: 'oauth', body: 'qzxvw' }).next[0]?.because, 'oauth is a tag');
  assert.equal(cli(['suggest', 'redis', '--about', 'x'], root).code, 2);
  writeFileSync(join(root, 'broken.md'), '---\ntitle: [\n---\nfindable');
  const broken = json(['search-docs', '--body', 'findable'], root);
  assert.deepEqual([broken.code, broken.doc.total, (broken.doc.issues as { code: string }[])[0]?.code], [0, 1, 'invalid-frontmatter']);
  assert.match(cli(['search-docs', '--body', 'findable'], root).stdout, /warning: broken\.md/);
  assert.match(cli(['search-docs', '--tags', '', '--body', 'x'], root).stderr, /tags condition is empty/);
  assert.match(cli(['search-docs', '--tags', 'redis'], root).stdout, /a\/timeout\.md {2}세션 만료 시간 조정/);
  assert.match(cli(['search-tags', 'nothing-like-it-xyz'], root).stdout, /No matching tags/);
});

test('quoted phrases keep exact matches for Hangul, arrows, mid-word phrases, and NFC properties', () => {
  const custom = [
    note('a.md', [], { ['제목'.normalize('NFD')]: '가나다' }, 'submachine learning pipeline -> step 한글입니다 책'),
    note('b.md', [], { title: 'Other' }, 'completely unrelated note'),
  ];
  assert.deepEqual(paths({ body: '"machine learning"' }, undefined, custom), ['a.md']);
  assert.deepEqual(paths({ body: '"->"' }, undefined, custom), ['a.md']);
  assert.deepEqual(paths({ body: '"책"' }, undefined, custom), ['a.md']);
  assert.deepEqual(paths({ body: '"한글"' }, undefined, custom), ['a.md']);
  assert.deepEqual(paths({ where: ['제목=가나다'] }, undefined, custom), ['a.md']);
  assert.deepEqual(paths({ body: '"absent phrase"' }, undefined, custom), []);
});

test('globToRegExp collapses repeated wildcard segments without hanging', () => {
  const many = Array.from({ length: 24 }, () => '**').join('/') + '/target.md';
  const custom = [
    note('a/b/c/target.md', [], null, 'hit'),
    note('a/b/c/other.md', [], null, 'miss'),
  ];
  assert.deepEqual(paths({ path: many }, undefined, custom), ['a/b/c/target.md']);
});
