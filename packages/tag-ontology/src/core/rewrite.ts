// Surgical Markdown tag rewriter shared by Obsidian, VS Code, and CLI/TOW tools.
// Finds the matching entries of frontmatter `tags` (via yaml.parseDocument) and body inline `#tag` spans (via
// `findBodyTagSpans`), and replaces only their characters. Everything else in the note stays byte for byte: writing the
// parsed YAML back out would change other values (`zip: 01234` becomes `1234`) and formatting.
import { isMap, isScalar, isSeq, parseDocument, stringify, type Scalar } from 'yaml';
import { findBodyTagSpans } from './body.ts';

export interface NoteTagRewriteResult {
  text: string;
  changed: boolean;
  frontmatterChanges: number;
  bodyChanges: number;
}

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#/, '');
}

/** Replace the characters from `start` to `end` with `text`. */
interface Edit { start: number; end: number; text: string }

function applyEdits(source: string, edits: readonly Edit[]): string {
  let out = '';
  let at = 0;
  for (const { start, end, text } of edits) {
    out += source.slice(at, start) + text;
    at = end;
  }
  return out + source.slice(at);
}

/** `value` as YAML, in the quotes `node` has, or in some where a plain word would mean something else (`true`, `a,b`). */
function scalarSource(value: string, node: Scalar, source: string): string {
  const quotes = node.type === 'QUOTE_DOUBLE' || node.type === 'QUOTE_SINGLE' ? node.type : 'PLAIN';
  const list = stringify([value], { collectionStyle: 'flow', flowCollectionPadding: false, lineWidth: 0, defaultStringType: quotes });
  // A block scalar (`|`) ends with a line break that belongs to the list.
  return list.trim().slice(1, -1) + (source.endsWith('\n') ? '\n' : '');
}

/** The `tags` entries after `edits`, or null when the YAML no longer parses. */
function tagsAfter(yamlSource: string, edits: readonly Edit[]): string | null {
  const doc = parseDocument(applyEdits(yamlSource, edits));
  if (doc.errors.length > 0 || !isMap(doc.contents)) return null;
  const value = findTags(doc.contents.items)?.value;
  const entries = isSeq(value) ? value.items : [value];
  return JSON.stringify(entries.map(entry => isScalar(entry) ? entry.value : String(entry)));
}

function findTags<T extends { key: unknown }>(items: readonly T[]): T | undefined {
  return items.find(item => isScalar(item.key) && typeof item.key.value === 'string' && /^tags$/i.test(item.key.value));
}

function frontmatterEdits(yamlSource: string, fromLower: string, toTag: string): { edits: Edit[]; changes: number } {
  const none = { edits: [], changes: 0 };
  let doc;
  try {
    doc = parseDocument(yamlSource);
  } catch {
    return none;
  }
  if (doc.errors.length > 0 || !isMap(doc.contents)) return none;
  const value = findTags(doc.contents.items)?.value;
  const entries: unknown[] = isSeq(value) ? value.items : [value];

  /** The tag an entry holds, or null when it isn't one word of text. */
  const tagOf = (entry: unknown): { node: Scalar; hash: string; name: string } | null => {
    if (!isScalar(entry) || typeof entry.value !== 'string') return null;
    const raw = entry.value.trim();
    if (!raw || raw.includes(' ')) return null;
    const hash = raw.startsWith('#') ? '#' : '';
    return { node: entry, hash, name: raw.slice(hash.length) };
  };
  const tags = entries.map(tagOf);
  const matches = tags.map(tag => tag !== null && tag.name.toLowerCase() === fromLower && tag.name !== toTag);
  const caseOnly = fromLower === toTag.toLowerCase();
  let present = tags.some(tag => tag !== null && (caseOnly ? tag.name === toTag : tag.name.toLowerCase() === toTag.toLowerCase()));

  const edits: Edit[] = [];
  const expected: unknown[] = [];
  let keptEnd = -1;
  let changes = 0;
  for (const [i, entry] of entries.entries()) {
    const tag = tags[i];
    const range = tag?.node.range;
    if (!matches[i] || !tag || !range) {
      expected.push(isScalar(entry) ? entry.value : String(entry));
      if (isScalar(entry) && entry.range) keptEnd = entry.range[1];
      continue;
    }
    // Another field repeats this entry (`*a`), and would change or break with it.
    if (tag.node.anchor && yamlSource.includes(`*${tag.node.anchor}`)) return none;
    const [start, end] = range;
    changes++;
    if (!present) {
      present = true;
      expected.push(tag.hash + toTag);
      edits.push({ start, end, text: scalarSource(tag.hash + toTag, tag.node, yamlSource.slice(start, end)) });
      keptEnd = end;
    } else if (isSeq(value) && value.flow) {
      // With its comma: the one after it, or for the last entry the one before. A comment stays where it is.
      const comma = /^\s*,(?:\s*(?![\s#]))?/.exec(yamlSource.slice(end));
      if (comma) edits.push({ start, end: end + comma[0].length, text: '' });
      else if (!/\s#/.test(yamlSource.slice(keptEnd, start))) edits.push({ start: keptEnd, end, text: '' });
      else {
        const lineBreak = yamlSource.lastIndexOf('\n', start);
        edits.push({ start: /^[ \t]*\n/.test(yamlSource.slice(end)) ? lineBreak : lineBreak + 1, end, text: '' });
      }
    } else {
      // The whole line, with its line break: the one before it when this is the last line.
      const lineStart = yamlSource.lastIndexOf('\n', start - 1) + 1;
      const lineEnd = yamlSource.indexOf('\n', end - 1);
      edits.push(lineEnd === -1 ? { start: lineStart - 1, end: yamlSource.length, text: '' } : { start: lineStart, end: lineEnd + 1, text: '' });
    }
  }
  if (changes === 0) return none;

  // Neighbouring removals can overlap.
  const merged: Edit[] = [];
  for (const edit of edits) {
    const last = merged.at(-1);
    if (last && edit.start < last.end) {
      if (last.text || edit.text) return none;
      merged[merged.length - 1] = { start: Math.min(last.start, edit.start), end: Math.max(last.end, edit.end), text: '' };
    } else {
      merged.push(edit);
    }
  }
  // Leave rare YAML alone rather than damage it.
  return tagsAfter(yamlSource, merged) === JSON.stringify(expected) ? { edits: merged, changes } : none;
}

/** Rewrite all frontmatter and body occurrences of `from` to `to` in a single Markdown note. */
export function rewriteNoteTag(text: string, from: string, to: string): NoteTagRewriteResult {
  const fromTag = normalizeTag(from);
  const toTag = normalizeTag(to);
  if (!fromTag || !toTag || fromTag === toTag || /\s/.test(fromTag) || /\s/.test(toTag)) {
    return { text, changed: false, frontmatterChanges: 0, bodyChanges: 0 };
  }
  const fromLower = fromTag.toLowerCase();
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  // Positions are found with \n line endings, then applied to the note as it is.
  const original = text.slice(bom);
  const note = original.replace(/\r\n?/g, '\n');

  const edits: Edit[] = [];
  let bodyStart = 0;
  let frontmatterChanges = 0;
  let end = note.startsWith('---\n') ? note.indexOf('---', 3) : -1;
  while (end !== -1 && note[end - 1] !== '\n') end = note.indexOf('---', end + 3);
  if (end !== -1) {
    const closeLineEnd = note.indexOf('\n', end + 3);
    bodyStart = closeLineEnd === -1 ? note.length : closeLineEnd + 1;
    if (end > 4) {
      const frontmatter = frontmatterEdits(note.slice(4, end - 1), fromLower, toTag);
      frontmatterChanges = frontmatter.changes;
      for (const edit of frontmatter.edits) edits.push({ ...edit, start: edit.start + 4, end: edit.end + 4 });
    }
  }
  let bodyChanges = 0;
  for (const span of findBodyTagSpans(note.slice(bodyStart))) {
    if (span.tag.toLowerCase() !== fromLower || span.tag === toTag) continue;
    bodyChanges++;
    edits.push({ start: span.start + bodyStart, end: span.end + bodyStart, text: `#${toTag}` });
  }
  if (edits.length === 0) return { text, changed: false, frontmatterChanges: 0, bodyChanges: 0 };

  // Each \r\n before a position moves it by one.
  const breaks = [...original.matchAll(/\r\n/g)].map((match, i) => match.index - i);
  let passed = 0;
  const toOriginal = (position: number): number => {
    while (passed < breaks.length && breaks[passed]! < position) passed++;
    return position + passed;
  };
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const moved = edits.map(edit => ({ start: toOriginal(edit.start), end: toOriginal(edit.end), text: edit.text.replaceAll('\n', eol) }));
  return { text: text.slice(0, bom) + applyEdits(original, moved), changed: true, frontmatterChanges, bodyChanges };
}
