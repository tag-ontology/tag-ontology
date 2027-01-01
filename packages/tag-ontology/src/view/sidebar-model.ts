import { changedFields, deletionPreview, excluded, nameError, normalizeName, type Draft, type RawDictionary } from '../core/dictionary.ts';
import { fold } from '../core/guards.ts';
import type { Ontology, Suggestion } from '../core/ontology.ts';
import { isKebabName } from '../core/validate.ts';
import type { FitInsets, GraphMode } from './graph2d-model.ts';
import { t, tPlural, translateTagNameError } from './i18n/index.ts';
import type { ViewSettings } from './settings.ts';

export type PanelView =
  | { kind: 'home' }
  | { kind: 'tag'; tag: string }
  | { kind: 'check' }
  | { kind: 'note'; path: string }
  | { kind: 'group'; tag: string };

export interface History {
  views: PanelView[];
  at: number;
}

export const INITIAL_HISTORY: History = { views: [{ kind: 'home' }], at: 0 };

const sameView = (a: PanelView, b: PanelView): boolean => {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'tag' && b.kind === 'tag') return fold(a.tag) === fold(b.tag);
  if (a.kind === 'note' && b.kind === 'note') return a.path.normalize('NFC') === b.path.normalize('NFC');
  if (a.kind === 'group' && b.kind === 'group') return fold(a.tag) === fold(b.tag);
  return true;
};

export const currentView = (history: History): PanelView => history.views[history.at]!;

/** Like a browser: a new view drops the forward entries; the view already shown changes nothing. */
export function goView(history: History, view: PanelView): History {
  if (sameView(currentView(history), view)) return history;
  return { views: [...history.views.slice(0, history.at + 1), view], at: history.at + 1 };
}

export function stepHistory(history: History, by: -1 | 1): History {
  const at = history.at + by;
  return at < 0 || at >= history.views.length ? history : { ...history, at };
}

export function renameTagInHistory(history: History, from: string, to: string): History {
  const target = fold(from);
  return {
    ...history,
    views: history.views.map(view =>
      (view.kind === 'tag' || view.kind === 'group') && fold(view.tag) === target
        ? { ...view, tag: to }
        : view,
    ),
  };
}

/** A deleted tag leaves the history up to the current view, and so do the neighbors that would then repeat. */
export function dropTagFromHistory(history: History, tag: string): History {
  const target = fold(tag);
  const kept = history.views
    .slice(0, history.at + 1)
    .filter(view => !((view.kind === 'tag' || view.kind === 'group') && fold(view.tag) === target));
  const views = kept.filter((view, i) => i === 0 || !sameView(view, kept[i - 1]!));
  return views.length ? { views, at: views.length - 1 } : INITIAL_HISTORY;
}

/** Add `tag` and all of its `broader` ancestors to the expanded set, preserving existing order. */
export function ancestorsToExpand(model: Ontology, expanded: readonly string[], tag: string): string[] {
  if (!model.entries.has(tag)) return [...expanded];
  const result = new Set(expanded);
  const pending = [tag];
  const seen = new Set<string>();
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (seen.has(current) || !model.entries.has(current)) continue;
    seen.add(current);
    result.add(current);
    for (const parent of model.entries.get(current)?.broader ?? []) {
      pending.push(parent);
    }
  }
  return [...result];
}

/** Toggle a single tag in the expanded list without affecting other expanded tags. */
export function toggleExpandedList(expanded: readonly string[], tag: string): string[] {
  return expanded.includes(tag) ? expanded.filter(item => item !== tag) : [...expanded, tag];
}

/** Drop expanded tags that are no longer present in the loaded ontology. */
export function pruneExpanded(model: Ontology, expanded: readonly string[]): string[] {
  return expanded.filter(tag => model.entries.has(tag));
}

/** Fall back to `force` when the selected graph mode is turned off in settings. */
export function coerceLayout(
  layout: GraphMode,
  settings: Pick<ViewSettings, 'enableTree' | 'enableTreeHorizontal' | 'enable3d' | 'enableExplorer'>,
): GraphMode {
  if (layout === 'tree' && !settings.enableTree) return 'force';
  if (layout === 'tree-horizontal' && !settings.enableTreeHorizontal) return 'force';
  if (layout === '3d' && !settings.enable3d) return 'force';
  if (layout === 'explorer' && !settings.enableExplorer) return 'force';
  return layout;
}

export type ListKey = 'parents' | 'children' | 'related';

export function searchSuggestions(model: Ontology, query: string, limit?: number): Suggestion[] {
  return model.suggest(query, limit).map(s => s.alias === undefined ? { ...s, notes: model.counts(s.tag).direct } : s);
}

/** Tags used in notes that match neither a dictionary tag nor any alias: the most used first. */
export function nameSuggestions(model: Ontology, query: string): Suggestion[] {
  const q = fold(query.trim());
  const aliases = new Set<string>();
  for (const entry of model.entries.values()) {
    for (const alias of entry.aliases) aliases.add(fold(alias));
  }
  return [...model.unregistered]
    .filter(([tag]) => !aliases.has(fold(tag)) && fold(tag).includes(q))
    .sort(([a, left], [b, right]) => right.length - left.length || a.localeCompare(b))
    .slice(0, 10)
    .map(([tag, notes]) => ({ tag, notes: notes.length }));
}

/** Notes currently tagged with one of `tag`'s aliases and not with `tag` itself (excluded from `tag`'s direct count). */
export function aliasTaggedNotes(model: Ontology, tag: string): string[] {
  const entry = model.entries.get(tag);
  if (!entry || entry.aliases.length === 0) return [];
  const aliases = new Set(entry.aliases.map(fold));
  const direct = new Set(model.direct.get(tag) ?? []);
  const found = new Set<string>();
  for (const [raw, paths] of model.unregistered) {
    if (aliases.has(fold(raw))) {
      for (const path of paths) {
        if (!direct.has(path)) found.add(path);
      }
    }
  }
  return [...found].sort();
}

export interface AliasCollision {
  alias: string;
  kind: 'tag' | 'alias' | 'duplicate';
  target: string;
}

/** Alias collisions matching `validate()`'s `name-collision` rule (NFC + case-insensitive), tags taking precedence over aliases. */
export function aliasCollisions(base: RawDictionary, draft: Draft, current?: string): AliasCollision[] {
  const tagHolders = new Map<string, string>();
  const aliasHolders = new Map<string, string>();
  const keys = Object.keys(base).sort();
  for (const key of keys) {
    if (key === current) continue;
    const folded = fold(key);
    if (!tagHolders.has(folded)) tagHolders.set(folded, key);
  }
  const draftName = draft.name.trim();
  if (draftName) {
    const folded = fold(draftName);
    if (!tagHolders.has(folded)) tagHolders.set(folded, draftName);
  }
  for (const key of keys) {
    if (key === current) continue;
    for (const alias of base[key]?.aliases ?? []) {
      const folded = fold(alias);
      if (!aliasHolders.has(folded)) aliasHolders.set(folded, key);
    }
  }
  const collisions: AliasCollision[] = [];
  const seenOnDraft = new Set<string>();
  for (const rawAlias of draft.aliases) {
    const alias = rawAlias.trim();
    if (!alias) continue;
    const folded = fold(alias);
    const tagTarget = tagHolders.get(folded);
    if (tagTarget !== undefined) {
      collisions.push({ alias, kind: 'tag', target: tagTarget });
    } else if (seenOnDraft.has(folded)) {
      collisions.push({ alias, kind: 'duplicate', target: draftName || current || '' });
    } else {
      const aliasTarget = aliasHolders.get(folded);
      if (aliasTarget !== undefined) collisions.push({ alias, kind: 'alias', target: aliasTarget });
    }
    seenOnDraft.add(folded);
  }
  return collisions;
}

export function aliasCollisionMessages(base: RawDictionary, draft: Draft, current?: string): string[] {
  return aliasCollisions(base, draft, current).map(({ alias, kind, target }) => {
    if (kind === 'tag') return t('sidebar.aliasCollisionTag', { alias, tag: target });
    if (kind === 'alias') return t('sidebar.aliasCollisionAlias', { alias, tag: target });
    return t('sidebar.aliasCollisionDuplicate', { alias });
  });
}

export type PickerExclusionReason = 'self' | 'already-added' | 'cycle-parent' | 'cycle-child';
export interface PickerExclusion { tag: string; reason: PickerExclusionReason }

/** Explain why a searched tag is excluded from a parent/child/related picker. */
export function pickerExclusion(
  model: Ontology,
  base: RawDictionary,
  editing: string | undefined,
  draft: Draft,
  kind: ListKey,
  query: string,
): PickerExclusion | undefined {
  const trimmed = normalizeName(query);
  if (!trimmed) return undefined;
  const skip = excluded(base, editing, draft, kind);
  const q = fold(trimmed);
  let hit: string | undefined;
  // Check excluded tags directly first so exact tag/alias matches are never truncated or masked by another prefix alias.
  for (const candidate of skip) {
    if (!Object.hasOwn(base, candidate)) continue;
    const aliases = model.entries.get(candidate)?.aliases ?? [];
    if (fold(candidate) === q || aliases.some(alias => fold(alias) === q)) {
      hit = candidate;
      break;
    }
  }
  if (hit === undefined) {
    const matches = model.suggest(trimmed, 50).filter(s => Object.hasOwn(base, s.tag));
    const available = matches.filter(s => !skip.has(s.tag));
    if (available.length === 0) hit = matches.find(s => skip.has(s.tag))?.tag;
  }
  if (hit === undefined) return undefined;
  if (editing !== undefined && hit === editing) return { tag: hit, reason: 'self' };
  if (draft[kind].includes(hit)) return { tag: hit, reason: 'already-added' };
  if (kind === 'parents') return { tag: hit, reason: 'cycle-parent' };
  if (kind === 'children') return { tag: hit, reason: 'cycle-child' };
  return undefined;
}

export function pickerExclusionHint(
  model: Ontology,
  base: RawDictionary,
  editing: string | undefined,
  draft: Draft,
  kind: ListKey,
  query: string,
): string | undefined {
  const hit = pickerExclusion(model, base, editing, draft, kind, query);
  if (!hit) return undefined;
  switch (hit.reason) {
    case 'self': return t('sidebar.pickerSelf', { tag: hit.tag });
    case 'already-added': return t('sidebar.pickerAlreadyAdded', { tag: hit.tag });
    case 'cycle-parent': return t('sidebar.pickerCycleParent', { tag: hit.tag });
    case 'cycle-child': return t('sidebar.pickerCycleChild', { tag: hit.tag });
  }
}

/** The model can already hold tags added to the file after the form opened; the draft only knows `base`. */
export function pickerSuggestions(
  model: Ontology,
  base: RawDictionary,
  editing: string | undefined,
  draft: Draft,
  kind: ListKey,
  query: string,
): Suggestion[] {
  const skip = excluded(base, editing, draft, kind);
  return model.suggest(query, 50).filter(s => Object.hasOwn(base, s.tag) && !skip.has(s.tag)).slice(0, 10);
}

/** Digits share one group; anything else that is not a-z (another script) goes under its own first letter. */
export function letterGroups(tags: readonly string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const tag of [...tags].sort((a, b) => a.localeCompare(b))) {
    // An empty name loads with only a warning, so there may be no first character.
    const first = Array.from(tag)[0] ?? '';
    const letter = /\d/.test(first) ? '0–9' : first.toUpperCase();
    let group = groups.get(letter);
    if (!group) groups.set(letter, group = []);
    group.push(tag);
  }
  return [...groups];
}

/** Obsidian's tag rules, plus kebab-case names while that setting is on. */
export function nameProblem(name: string, base: RawDictionary, kebab: boolean, current?: string): string | undefined {
  const baseError = nameError(name, base, current);
  if (baseError) return translateTagNameError(baseError);
  return kebab && !isKebabName(name) ? t('sidebar.errKebabCase') : undefined;
}

/** Count of unsaved form changes when editing a tag. */
export function unsavedChanges(base: RawDictionary, tag: string, draft: Draft): number {
  return changedFields(base, tag, draft);
}

/** What deleting `tag` does to its children, related tags and notes. */
export function deleteLines(base: RawDictionary, tag: string, notes: number): string[] {
  const { parents, children, roots, related } = deletionPreview(base, tag);
  const tags = (list: string[]) => list.map(item => '#' + item).join(', ');
  return [
    ...children.length && parents.length ? [tPlural('sidebar.deleteChildrenMove', children.length, { parents: tags(parents) })] : [],
    ...roots.length && !parents.length ? [tPlural('sidebar.deleteChildrenRoots', roots.length)] : [],
    ...related.length ? [t('sidebar.deleteRemovedRelated', { tags: tags(related) })] : [],
    ...notes ? [tPlural('sidebar.deleteNotesKeep', notes, { tag })] : [],
  ];
}

/** Compute overlay-safe graph fit padding shared by Obsidian and VS Code graph views. */
export function fitInsets({
  compact,
  legendHidden,
  toolsHeight,
  statusHeight,
  actionsHeight,
}: {
  compact: boolean;
  legendHidden: boolean;
  toolsHeight: number;
  statusHeight: number;
  actionsHeight: number;
}): FitInsets {
  const left = compact && legendHidden ? 48 : 92;
  const right = 88;
  const top = compact ? (toolsHeight || 34) + 36 : 52;
  const bottom = 12 + (statusHeight || 18) + 12 + (actionsHeight || 46) + 34;
  return { top, right, bottom, left };
}
