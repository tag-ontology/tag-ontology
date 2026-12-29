// Finding documents through their frontmatter and the tag dictionary (docs/cli.md, search-tags and search-docs).
// Nothing is indexed: the caller passes the notes as they are now, and every answer is computed from them.
import { globToRegExp } from './glob.ts';
import { fold } from './guards.ts';
import type { Ontology } from './ontology.ts';
import { similar } from './usage.ts';

export interface SearchNote {
  path: string;
  frontmatter: Record<string, unknown> | null;
  // Every tag on the note, from any source.
  tags: string[];
  body: string;
  // The headings of the body. A single one of the first level is the title of a note without a `title` property.
  headings?: readonly { level: number; text: string }[];
}

// All given conditions must hold. `about` and `body` also decide the order.
export interface Conditions {
  tags?: string;
  about?: string;
  title?: string;
  // Frontmatter properties: `name=value`, or `name!=value`.
  where?: string[];
  path?: string;
  body?: string;
}
export const CONDITIONS = ['tags', 'about', 'title', 'where', 'path', 'body'] as const satisfies readonly (keyof Conditions)[];

export type AboutField = 'title' | 'description' | 'tags' | 'aliases';
export interface SearchOptions {
  // How many levels of narrower tags a tag brings; all of them when absent.
  depth?: number;
  // Which text `about` is compared with; the title and description when absent. Tags have a condition of their own.
  about?: readonly AboutField[];
}

export interface TagCount { tag: string; documents: number }
export interface TagCard extends TagCount {
  aliases: string[];
  description: string;
  broader: TagCount[];
  narrower: TagCount[];
  related: TagCount[];
}
export interface DocumentCard {
  path: string;
  title: string;
  description?: string;
  // The start of the body, only when there is no description, so it isn't taken for a written one.
  excerpt?: string;
  tags: string[];
  // The rest of the frontmatter.
  properties: Record<string, unknown>;
  // The line that `body` matched best; empty when only the title did.
  match?: string;
  // Characters in the body.
  length: number;
}
export interface NextSearch { conditions: Conditions; total: number; because: string }
export interface Page { limit?: number; offset?: number }
export interface TagResults { total: number; tags: TagCard[] }
export interface DocumentResults { total: number; documents: DocumentCard[]; next: NextSearch[] }

// A condition that can't be read, or names a tag nobody uses: not the same as finding nothing.
export class SearchError extends Error {}

const NARROWER_SHOWN = 10, NEXT_SHOWN = 5;
const byCodeUnit = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
// Text as it is compared: case ignored, and Hangul composed, since macOS file names may hold it decomposed.
const squeeze = (text: string) => fold(text).replace(/[\s_-]+/g, '');
// Words, or "quoted phrases" kept whole.
const phrases = (text: string) => [...new Set([...text.matchAll(/"([^"]+)"|([^\s"]+)/g)].map(found => fold(found[1] ?? found[2] ?? '')))];

// A text query as its loose words and its quoted phrases. One with nothing but signs, such as ->, is a phrase itself.
function parts(query: string): { words: string; quoted: string[] } {
  const quoted = [...new Set([...query.matchAll(/"([^"]+)"/g)].map(found => fold(found[1] ?? '').trim()).filter(Boolean))];
  const words = query.replace(/"[^"]+"/g, ' ').replaceAll('"', ' ').trim();
  return quoted.length || searchTokens(words).length ? { words, quoted } : { words: '', quoted: [fold(words)] };
}

// name=value or name!=value.
const WHERE = /^([^=!]*[^\s=!][^=!]*)(!)?=(.*\S.*)$/s;
const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');

const tagWords = (expression: string): string[] => [...expression.matchAll(/[()]|=?"[^"]+"|[^\s()]+/g)].map(found => found[0]);

// A name that the expression would read as something else is quoted. One with a quote in it can't be written.
const tagWord = (tag: string) => /^[^\s()"=][^\s()"]*$/.test(tag) && !['AND', 'OR', 'NOT'].includes(tag) ? tag : `"${tag}"`;
const isWritable = (tag: string) => tag.trim() !== '' && !tag.includes('"');
const isTagWord = (word: string) => !['(', ')', 'AND', 'OR', 'NOT'].includes(word);

// A property's text, found as Obsidian finds tags: the first key with the name, in any case or Unicode form. YAML reads a title like 1984 as a number.
function property(note: SearchNote | undefined, name: string): string[] {
  const wanted = fold(name);
  const key = Object.keys(note?.frontmatter ?? {}).find(item => fold(item) === wanted), value = key === undefined ? undefined : note?.frontmatter?.[key];
  return (Array.isArray(value) ? value as unknown[] : [value]).filter(item => ['string', 'number', 'boolean'].includes(typeof item)).map(String).filter(item => item.trim());
}

// An English plural as its singular, by the three rules of Harman's S-stemmer; nothing else about a word is changed.
const singular = (word: string) => !/^[a-z]{4,}$/.test(word) ? word
  : /ies$/.test(word) ? /[ae]ies$/.test(word) ? word : word.replace(/ies$/, 'y')
  : /es$/.test(word) ? /[aeo]es$/.test(word) ? word : word.slice(0, -1)
  : /[^us]s$/.test(word) ? word.slice(0, -1) : word;

// Hangul as pairs of syllables, so that a particle doesn't hide a word; other scripts as whole words.
// A word of one syllable has no pair: in a query it also looks for words that start with it (책 finds 책을), and 책을 for 책 alone.
export function searchTokens(text: string, asked = false): string[] {
  return (fold(text).match(/[가-힣]+|(?:(?![가-힣])[\p{L}\p{M}\p{N}])+/gu) ?? []).flatMap(word => {
    if (!/^[가-힣]/.test(word)) return [singular(word)];
    if (word.length === 1) return asked ? [word, `^${word}`] : [word];
    const pairs = Array.from({ length: word.length - 1 }, (_, i) => word.slice(i, i + 2));
    return asked ? word.length === 2 ? [...pairs, word.slice(0, 1)] : pairs : [...pairs, `^${word.slice(0, 1)}`];
  });
}

// English words that say nothing about a note. They count only when the query has no other.
const STOP = new Set('a an and are as at be been by can did do does for from had has have how if in into is it its many much of on or s that the their there these they this to was were what when where which who whom whose why will with would'.split(' '));
function asked(query: string): string[] {
  const words = [...new Set(searchTokens(query, true))], telling = words.filter(word => !STOP.has(word));
  return telling.length ? telling : words;
}

interface TokenIndex {
  size: number;
  average: number;
  lengths: Map<string, number>;
  postings: Map<string, Map<string, number>>;
}

function buildTokenIndex(texts: Iterable<[string, readonly string[]]>): TokenIndex {
  const lengths = new Map<string, number>(), postings = new Map<string, Map<string, number>>();
  let total = 0;
  for (const [key, tokens] of texts) {
    lengths.set(key, tokens.length);
    total += tokens.length;
    for (const token of tokens) {
      let hits = postings.get(token);
      if (!hits) postings.set(token, hits = new Map<string, number>());
      hits.set(key, (hits.get(key) ?? 0) + 1);
    }
  }
  return { size: lengths.size, average: total / lengths.size || 1, lengths, postings };
}

// BM25 over an inverted token index. Only texts with at least one of the words get a score.
// `extra` starts with what was counted another way: how often a quoted phrase is in each text.
function rankIndexed(query: string, index: TokenIndex, extra: readonly Map<string, number>[] = [], k = 1.2, b = 0.75): Map<string, number> {
  const scores = new Map<string, number>(), lists: Map<string, number>[] = [...extra];
  for (const word of new Set(asked(query))) {
    const hits = index.postings.get(word);
    if (hits?.size) lists.push(hits);
  }
  for (const hits of lists) {
    const weight = Math.log(1 + (index.size - hits.size + 0.5) / (hits.size + 0.5));
    for (const [key, n] of hits) {
      scores.set(key, (scores.get(key) ?? 0) + weight * n * (k + 1) / (n + k * (1 - b + b * (index.lengths.get(key) ?? 0) / index.average)));
    }
  }
  return scores;
}

// Tokens guaranteed to appear in `bodyIndex` for every document whose folded text contains `phrase` as a substring:
// any 2-syllable Hangul pair, plus non-Hangul word tokens strictly bounded on both sides inside the phrase.
function phraseTokens(phrase: string): string[] {
  const tokens: string[] = [];
  for (const run of phrase.match(/[가-힣]+/g) ?? []) {
    for (let i = 0; i + 1 < run.length; i++) tokens.push(run.slice(i, i + 2));
  }
  for (const match of phrase.matchAll(/(?<=[^\p{L}\p{M}\p{N}])(?:(?![가-힣])[\p{L}\p{M}\p{N}])+(?=[^\p{L}\p{M}\p{N}])/gu)) {
    tokens.push(singular(match[0]));
  }
  return [...new Set(tokens)];
}

interface DocMeta { title: string; names: string; foldedText: string }

export class DocumentSearch {
  private readonly notes: Map<string, SearchNote>;
  // Tag names by their lower-case form: the dictionary's, then tags only notes use.
  private readonly names = new Map<string, string>();
  private readonly byAlias = new Map<string, string[]>();
  private readonly tagged = new Map<string, Set<string>>();
  private readonly docCache = new Map<string, DocMeta>();
  private aboutIndex: TokenIndex | undefined;
  private bodyIndex: TokenIndex | undefined;
  private tagIndex: TokenIndex | undefined;
  private readonly model: Ontology;
  private readonly depth: number;
  private readonly fields: readonly AboutField[];

  constructor(model: Ontology, notes: readonly SearchNote[], options: SearchOptions = {}) {
    this.model = model;
    this.depth = options.depth ?? Infinity;
    this.fields = options.about ?? ['title', 'description'];
    // A lone # in the frontmatter is read as a tag with no name.
    this.notes = new Map(notes.map(note => [note.path, { ...note, tags: note.tags.filter(tag => tag.trim()) }]));
    for (const [tag, entry] of model.entries) {
      this.names.set(fold(tag), tag);
      for (const alias of entry.aliases) this.byAlias.set(fold(alias), [...new Set([...this.byAlias.get(fold(alias)) ?? [], tag])]);
    }
    for (const note of this.notes.values()) {
      for (const raw of note.tags) {
        const key = fold(raw), known = this.names.get(key), aliased = this.byAlias.get(key);
        if (known !== undefined) this.tagged.set(known, (this.tagged.get(known) ?? new Set()).add(note.path));
        else if (aliased?.length) for (const tag of aliased) this.tagged.set(tag, (this.tagged.get(tag) ?? new Set()).add(note.path));
        else {
          this.names.set(key, raw);
          this.tagged.set(raw, (this.tagged.get(raw) ?? new Set()).add(note.path));
        }
      }
    }
  }

  private noteTargets(raw: string): string[] {
    const key = fold(raw), known = this.names.get(key);
    return known !== undefined ? [known] : this.byAlias.get(key) ?? [raw];
  }

  searchTags(query = '', { limit = 10, offset = 0 }: Page = {}): TagResults {
    const found = this.rankTags(query);
    return { total: found.length, tags: found.slice(offset, offset + limit).map(tag => this.tagCard(tag)) };
  }

  searchDocs(conditions: Conditions, { limit = 10, offset = 0, next = true }: Page & { next?: boolean } = {}): DocumentResults {
    const given: Conditions = {};
    for (const name of CONDITIONS) {
      if (name === 'where') {
        const wrong = conditions.where?.find(item => !WHERE.test(item));
        if (wrong !== undefined) throw new SearchError(`Write the where condition as name=value or name!=value, not ${wrong || 'empty'}.`);
        if (conditions.where?.length) given.where = conditions.where;
        continue;
      }
      const value = conditions[name];
      if (value === undefined) continue;
      if (!value.replaceAll('"', '').trim()) throw new SearchError(`The ${name} condition is empty.`);
      given[name] = value.trim();
    }
    if (!Object.keys(given).length) throw new SearchError(`Give at least one condition: ${CONDITIONS.join(', ')}.`);
    const found = this.match(given), order = [...found.keys()].sort((a, b) => (found.get(b) ?? 0) - (found.get(a) ?? 0) || byCodeUnit(a, b));
    return {
      total: order.length,
      documents: order.slice(offset, offset + limit).map(path => this.documentCard(path, given.body)),
      next: next ? this.nextSearches(given, order, limit) : [],
    };
  }

  // The tag's own notes and those of its narrower tags.
  private documentsOf(tag: string): Set<string> {
    return new Set([tag, ...this.model.descendants(tag, this.depth)].flatMap(name => [...this.tagged.get(name) ?? []]));
  }

  private countOf = (tag: string): TagCount => ({ tag, documents: this.documentsOf(tag).size });

  private tagCard(tag: string): TagCard {
    const entry = this.model.entries.get(tag);
    return {
      ...this.countOf(tag), aliases: [...entry?.aliases ?? []], description: entry?.description ?? '',
      broader: (entry?.broader ?? []).map(this.countOf),
      narrower: [...this.model.children.get(tag) ?? []].map(this.countOf).sort((a, b) => b.documents - a.documents || byCodeUnit(a.tag, b.tag)).slice(0, NARROWER_SHOWN),
      related: this.model.related(tag).map(this.countOf),
    };
  }

  private rankTags(query: string): string[] {
    const tags = [...new Set(this.names.values())], term = squeeze(query.trim().replace(/^#/, ''));
    if (!term) return tags.sort((a, b) => (this.tagged.get(b)?.size ?? 0) - (this.tagged.get(a)?.size ?? 0) || byCodeUnit(a, b));
    if (!this.tagIndex) {
      this.tagIndex = buildTokenIndex(tags.map(tag => {
        const entry = this.model.entries.get(tag);
        return [tag, searchTokens([tag.replaceAll(/[_/-]/g, ' '), ...entry?.aliases ?? [], entry?.description ?? ''].join(' '))];
      }));
    }
    // The name or an alias itself, then a similar one, then one that holds the query or is held by it, then the words of the description.
    const words = rankIndexed(query, this.tagIndex), tiers = new Map<string, number>();
    for (const tag of tags) {
      const keys = [tag, ...this.model.entries.get(tag)?.aliases ?? []].map(squeeze);
      const tier = keys.includes(term) ? 3 : keys.some(key => key.length > 1 && (key.includes(term) || term.includes(key))) ? 1 : 0;
      if (tier || words.has(tag)) tiers.set(tag, tier);
    }
    // No tag has this name: it may be misspelled, and a short tag inside it, such as go in algortihm, says less.
    if (![...tiers.values()].includes(3)) {
      for (const tag of tags) if ([tag, ...this.model.entries.get(tag)?.aliases ?? []].some(key => similar(squeeze(key), term))) tiers.set(tag, 2);
    }
    // Among equals, the shorter name: physicists before 19th-century-french-physicists.
    return [...tiers.keys()].sort((a, b) => (tiers.get(b) ?? 0) - (tiers.get(a) ?? 0) || (words.get(b) ?? 0) - (words.get(a) ?? 0) || a.length - b.length || byCodeUnit(a, b));
  }

  // At most two tags whose name or alias is a run of the words, the longest runs first.
  private tagsNamed(text: string): string[] {
    const words = fold(text).split(/[\s"]+/).filter(Boolean), found: string[] = [], used = new Set<number>();
    if (!words.length) return found;
    const known = new Map<string, string>();
    for (const [alias, tags] of this.byAlias) if (tags[0] !== undefined) known.set(squeeze(alias), tags[0]);
    for (const [name, tag] of this.names) known.set(squeeze(name), tag);
    for (let size = Math.min(words.length, 5); size > 0; size--) {
      for (let from = 0; from + size <= words.length; from++) {
        const at = Array.from({ length: size }, (_, i) => from + i), tag = known.get(squeeze(words.slice(from, from + size).join('')));
        if (tag === undefined || at.some(i => used.has(i))) continue;
        at.forEach(i => used.add(i));
        if (!found.includes(tag)) found.push(tag);
      }
    }
    return found.slice(0, 2);
  }

  // A dictionary tag, or else the tags with that alias, and a tag of that name that only notes use.
  private resolve(raw: string): string[] {
    // A leading # is how people write a tag, but a name can also hold one.
    const exact = fold(raw), key = this.names.has(exact) || this.byAlias.has(exact) ? exact : exact.replace(/^#/, ''), name = this.names.get(key), aliased = this.byAlias.get(key) ?? [];
    if (name !== undefined) return [name];
    if (aliased.length) return aliased;
    const near = this.rankTags(raw).slice(0, 5);
    throw new SearchError(`Unknown tag ${raw}.${near.length ? ` Try: ${near.join(', ')}.` : ''}`);
  }

  // AND, OR, NOT and parentheses; a space means AND. A tag brings its narrower tags; =tag is that tag alone.
  private select(expression: string): Set<string> {
    const words = tagWords(expression);
    const fail = (problem: string): never => { throw new SearchError(`${problem} in the tag condition: ${expression}`); };
    let at = 0;
    const either = (): Set<string> => {
      const found = both();
      while (words[at] === 'OR') { at++; for (const path of both()) found.add(path); }
      return found;
    };
    const both = (): Set<string> => {
      let found = one();
      while (at < words.length && words[at] !== 'OR' && words[at] !== ')') {
        if (words[at] === 'AND') at++;
        const other = one();
        found = new Set([...found].filter(path => other.has(path)));
      }
      return found;
    };
    const one = (): Set<string> => {
      const word = words[at++];
      if (word === undefined || word === 'AND' || word === 'OR' || word === ')') return fail('A tag is missing');
      if (word === 'NOT') {
        const other = one();
        return new Set([...this.notes.keys()].filter(path => !other.has(path)));
      }
      if (word === '(') {
        const found = either();
        return words[at++] === ')' ? found : fail('A ) is missing');
      }
      const alone = word.startsWith('='), tags = this.resolve(word.slice(alone ? 1 : 0).replaceAll('"', ''));
      return new Set(tags.flatMap(tag => [...alone ? this.tagged.get(tag) ?? [] : this.documentsOf(tag)]));
    };
    const found = either();
    return at < words.length ? fail(`Unexpected ${words[at]}`) : found;
  }

  private match(conditions: Conditions): Map<string, number> {
    const { tags, about, title, where, path, body } = conditions;
    let found = tags === undefined ? [...this.notes.keys()] : [...this.select(tags)];
    if (title !== undefined) {
      const words = phrases(title);
      found = found.filter(item => { const name = fold(this.namesOf(item)); return words.every(word => name.includes(word)); });
    }
    for (const condition of where ?? []) {
      const [, name = '', not, wanted = ''] = WHERE.exec(condition)!, value = fold(wanted.trim());
      // A value brings what is below it, as a tag and a folder do: dev finds dev/git.
      const holds = (item: string) => property(this.notes.get(item), name.trim()).map(fold).some(given => given === value || given.startsWith(`${value}/`));
      found = found.filter(item => holds(item) === !not);
    }
    if (path !== undefined) {
      const wanted = path.normalize('NFC').replace(/^\.\//, '').replace(/\/$/, ''), pattern = globToRegExp(wanted);
      found = found.filter(item => { const name = item.normalize('NFC'); return name === wanted || name.startsWith(`${wanted}/`) || pattern.test(name); });
    }
    let scores = new Map(found.map(item => [item, 0]));
    for (const part of [about === undefined ? undefined : this.rankAbout(about), body === undefined ? undefined : this.rankBody(body)]) {
      if (!part) continue;
      // Each is measured against its own best, so neither drowns the other.
      let best = 0;
      for (const item of scores.keys()) best = Math.max(best, part.get(item) ?? 0);
      scores = new Map([...scores].flatMap(([item, score]) => part.has(item) ? [[item, score + (part.get(item) ?? 0) / best]] : []));
    }
    return scores;
  }

  private rankAbout(query: string): Map<string, number> {
    if (!this.aboutIndex) {
      this.aboutIndex = buildTokenIndex([...this.notes].map(([path, note]) => {
        const text: Record<AboutField, () => string[]> = {
          title: () => [this.namesOf(path)], description: () => property(note, 'description'),
          tags: () => note.tags.map(tag => tag.replaceAll(/[_/-]/g, ' ')),
          aliases: () => note.tags.flatMap(raw => {
            const key = fold(raw);
            return this.noteTargets(raw).flatMap(name => {
              const entry = this.model.entries.get(name);
              return entry ? [name, ...entry.aliases].filter(item => fold(item) !== key) : [];
            });
          }),
        };
        return [path, searchTokens(this.fields.flatMap(field => text[field]()).join(' '))];
      }));
    }
    return rankIndexed(query, this.aboutIndex);
  }

  // The title and the text together: a note's title is often only its file name. A quoted phrase is found as it is written.
  private rankBody(query: string): Map<string, number> {
    if (!this.bodyIndex) {
      this.bodyIndex = buildTokenIndex([...this.notes].map(([path]) => [path, searchTokens(this.metaOf(path).foldedText)]));
    }
    const { words, quoted } = parts(query), extra: Map<string, number>[] = [];
    for (const phrase of quoted) {
      const lists = phraseTokens(phrase).map(token => this.bodyIndex!.postings.get(token));
      let candidates: Iterable<string> = this.notes.keys();
      if (lists.length) {
        if (lists.some(list => !list?.size)) continue;
        const sorted = (lists as Map<string, number>[]).sort((a, b) => a.size - b.size);
        const smallest = sorted[0]!, rest = sorted.slice(1);
        candidates = [...smallest.keys()].filter(path => rest.every(list => list.has(path)));
      }
      const hits = new Map<string, number>();
      for (const path of candidates) {
        const times = this.metaOf(path).foldedText.split(phrase).length - 1;
        if (times) hits.set(path, times);
      }
      if (hits.size) extra.push(hits);
    }
    return rankIndexed(words, this.bodyIndex, extra);
  }

  private metaOf(path: string): DocMeta {
    let meta = this.docCache.get(path);
    if (!meta) {
      const note = this.notes.get(path), first = note?.headings?.filter(heading => heading.level === 1) ?? [];
      const title = property(note, 'title').join(' ').trim() || (first.length === 1 ? first[0]!.text.trim() : '') || fileName(path);
      const names = [...new Set([title, fileName(path), ...property(note, 'aliases')])].join('\n');
      meta = { title, names, foldedText: fold(`${names}\n${note?.body ?? ''}`) };
      this.docCache.set(path, meta);
    }
    return meta;
  }

  private titleOf(path: string): string {
    return this.metaOf(path).title;
  }

  // The title, the file name and the note's own aliases, since people remember any of them.
  private namesOf(path: string): string {
    return this.metaOf(path).names;
  }

  private documentCard(path: string, body?: string): DocumentCard {
    const note = this.notes.get(path)!, description = property(note, 'description').join(' ').trim();
    // What the card already shows is left out; a title that isn't text, for one, stays here.
    const shown = new Set(['title', 'description', 'tags'].flatMap(name => name === 'tags' || property(note, name).length
      ? Object.keys(note.frontmatter ?? {}).find(key => fold(key) === name) ?? [] : []));
    const properties = Object.fromEntries(Object.entries(note.frontmatter ?? {}).filter(([key]) => !shown.has(key)));
    return {
      path, title: this.titleOf(path),
      ...description ? { description } : { excerpt: Array.from(note.body.replace(/\s+/g, ' ').trim()).slice(0, 120).join('') },
      tags: note.tags, properties, ...body === undefined ? {} : { match: matchingLine(note.body, body) }, length: note.body.length,
    };
  }

  // Searches worth trying next, by rule. None finds nothing or the same documents again.
  private nextSearches(conditions: Conditions, order: readonly string[], limit: number): NextSearch[] {
    const now = new Set(order), next: NextSearch[] = [];
    const add = (because: string, changed: Conditions) => {
      if (next.length === NEXT_SHOWN || !Object.keys(changed).length || next.some(item => JSON.stringify(item.conditions) === JSON.stringify(changed))) return;
      const found = this.match(changed);
      if (found.size && (found.size !== now.size || [...found.keys()].some(path => !now.has(path)))) next.push({ conditions: changed, total: found.size, because });
    };
    const { tags } = conditions;
    // Words that name a tag: its notes may say it differently, and the text may use the tag's other names.
    if (tags === undefined) {
      const { about, body, ...rest } = conditions;
      for (const tag of this.tagsNamed(`${body ?? ''} ${about ?? ''}`).filter(isWritable)) {
        add(`${tag} is a tag`, { ...rest, tags: tagWord(tag) });
        const others = [tag, ...this.model.entries.get(tag)?.aliases ?? []].filter(name => !name.includes('"'));
        if (others.length > 1) add(`other names of ${tag}`, { ...rest, body: others.map(name => `"${name}"`).join(' ') });
      }
    }
    if (!order.length) {
      const { about, ...rest } = conditions;
      if (about !== undefined && conditions.body === undefined) add('the words may be in the text', { ...rest, body: about });
      for (const name of CONDITIONS) {
        if (conditions[name] !== undefined) add(`without ${name}`, Object.fromEntries(Object.entries(conditions).filter(([key]) => key !== name)));
      }
    }
    if (tags !== undefined && order.length < 3) {
      const words = tagWords(tags);
      for (const [i, word] of words.entries()) {
        if (!isTagWord(word)) continue;
        for (const tag of this.resolve(word.replace(/^=/, '').replaceAll('"', ''))) {
          for (const parent of (this.model.entries.get(tag)?.broader ?? []).filter(item => isWritable(item))) add(`${parent} is broader than ${tag}`, { ...conditions, tags: words.map((item, j) => i === j ? tagWord(parent) : item).join(' ') });
        }
      }
    }
    const shared = new Map<string, number>();
    for (const path of order.slice(0, Math.max(limit, 10))) {
      for (const tag of new Set(this.notes.get(path)?.tags.flatMap(raw => this.noteTargets(raw)))) shared.set(tag, (shared.get(tag) ?? 0) + 1);
    }
    // A tag frequent in this result and rare elsewhere says more than one that is frequent everywhere.
    const weight = (tag: string) => (shared.get(tag) ?? 0) * Math.log(this.notes.size / (this.tagged.get(tag)?.size ?? 1));
    for (const tag of [...shared.keys()].filter(item => (shared.get(item) ?? 0) > 1 && isWritable(item)).sort((a, b) => weight(b) - weight(a) || byCodeUnit(a, b)).slice(0, NEXT_SHOWN + 1)) {
      if (order.length > limit) add(`narrows this result to ${tag}`, { ...conditions, tags: tags === undefined ? tagWord(tag) : `( ${tags} ) AND ${tagWord(tag)}` });
      else add(`${shared.get(tag)} of these are tagged ${tag}`, { tags: tagWord(tag) });
    }
    return next;
  }
}

function matchingLine(body: string, query: string): string {
  const { words, quoted } = parts(query), wanted = asked(words);
  let best = '', most = 0;
  for (const line of body.split('\n')) {
    const tokens = new Set(searchTokens(line)), lower = fold(line);
    const held = wanted.filter(word => tokens.has(word)).length + quoted.filter(phrase => lower.includes(phrase)).length;
    if (held > most) { best = line.normalize('NFC'); most = held; }
  }
  const lower = fold(best), word = [...lower.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].find(found => searchTokens(found[0]).some(token => wanted.includes(token)));
  const at = Math.max(0, Math.min(...quoted.map(phrase => lower.indexOf(phrase)).filter(i => i >= 0), word?.index ?? best.length, best.length) - 60);
  return best.slice(at, at + 160).trim();
}
