import assert from 'node:assert/strict';
import test from 'node:test';
import { Ontology, draftOf, emptyDraft, type RawDictionary } from '../src/index.ts';
import { setLocale } from '../src/view/i18n/index.ts';
import {
  INITIAL_HISTORY,
  aliasCollisionMessages,
  aliasCollisions,
  aliasTaggedNotes,
  ancestorsToExpand,
  coerceLayout,
  currentView,
  deleteLines,
  dropTagFromHistory,
  fitInsets,
  goView,
  letterGroups,
  nameProblem,
  nameSuggestions,
  pickerExclusion,
  pickerExclusionHint,
  pickerSuggestions,
  pruneExpanded,
  renameTagInHistory,
  searchSuggestions,
  stepHistory,
  toggleExpandedList,
  unsavedChanges,
} from '../src/view/sidebar-model.ts';

test('sidebar history handles navigation, NFC-aware rename, and deletion deduplication', () => {
  const nfd = '한글'.normalize('NFD');
  let history = INITIAL_HISTORY;
  history = goView(history, { kind: 'tag', tag: '한글' });
  assert.equal(goView(history, { kind: 'tag', tag: nfd }), history);
  history = goView(history, { kind: 'group', tag: '한글' });
  history = goView(history, { kind: 'note', path: '문서/a.md' });
  assert.equal(goView(history, { kind: 'note', path: '문서/a.md'.normalize('NFD') }), history);
  history = stepHistory(history, -1);
  assert.deepEqual(currentView(history), { kind: 'group', tag: '한글' });
  const renamed = renameTagInHistory(history, nfd, 'korean');
  assert.deepEqual(currentView(renamed), { kind: 'group', tag: 'korean' });
  assert.deepEqual(renamed.views[1], { kind: 'tag', tag: 'korean' });
  const dropped = dropTagFromHistory(renamed, 'KOREAN');
  assert.deepEqual(dropped, INITIAL_HISTORY);
});

test('graph-sync helpers expand ancestors, toggle, prune, and coerce disabled layouts', () => {
  const dict: RawDictionary = {
    ai: { description: '', broader: [] },
    ml: { description: '', broader: ['ai'] },
    llm: { description: '', broader: ['ml'] },
  };
  const model = new Ontology(dict, []);
  assert.deepEqual(ancestorsToExpand(model, ['other'], 'llm'), ['other', 'llm', 'ml', 'ai']);
  assert.deepEqual(ancestorsToExpand(model, ['other'], 'missing'), ['other']);
  assert.deepEqual(toggleExpandedList(['a', 'b'], 'b'), ['a']);
  assert.deepEqual(toggleExpandedList(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(pruneExpanded(model, ['ai', 'gone', 'llm']), ['ai', 'llm']);
  assert.equal(coerceLayout('tree', { enableTree: false, enableTreeHorizontal: true, enable3d: true, enableExplorer: true }), 'force');
  assert.equal(coerceLayout('tree-horizontal', { enableTree: true, enableTreeHorizontal: false, enable3d: true, enableExplorer: true }), 'force');
  assert.equal(coerceLayout('3d', { enableTree: true, enableTreeHorizontal: true, enable3d: false, enableExplorer: true }), 'force');
  assert.equal(coerceLayout('explorer', { enableTree: true, enableTreeHorizontal: true, enable3d: true, enableExplorer: false }), 'force');
  assert.equal(coerceLayout('3d', { enableTree: true, enableTreeHorizontal: true, enable3d: true, enableExplorer: true }), '3d');
});

test('suggestion, grouping, form, and fitInsets helpers work with NFC and locales', () => {
  const dict: RawDictionary = {
    ai: { description: '', broader: [], aliases: ['인공지능'] },
    ml: { description: '', broader: ['ai'] },
    '101': { description: '', broader: [] },
  };
  const model = new Ontology(dict, [
    { path: 'a.md', tags: ['ai', '한글'.normalize('NFD')] },
    { path: 'b.md', tags: ['한글'] },
  ]);
  assert.deepEqual(searchSuggestions(model, 'ai')[0], { tag: 'ai', notes: 1 });
  assert.deepEqual(nameSuggestions(model, '한글').map(item => item.tag.normalize('NFC')), ['한글', '한글']);
  assert.deepEqual(pickerSuggestions(model, dict, 'ai', draftOf(dict, 'ai'), 'parents', 'ml'), []);
  assert.deepEqual(letterGroups(['ml', 'ai', '9lives', '101']), [['0–9', ['101', '9lives']], ['A', ['ai']], ['M', ['ml']]]);
  setLocale('en');
  assert.ok(nameProblem('BadTag', dict, true));
  assert.equal(nameProblem('good-tag', dict, true), undefined);
  assert.equal(unsavedChanges(dict, 'ai', { ...draftOf(dict, 'ai'), description: 'updated' }), 1);
  assert.ok(deleteLines(dict, 'ai', 1).length >= 2);
  assert.deepEqual(fitInsets({ compact: false, legendHidden: false, toolsHeight: 0, statusHeight: 0, actionsHeight: 0 }), { top: 52, right: 88, bottom: 122, left: 92 });
  assert.deepEqual(fitInsets({ compact: true, legendHidden: true, toolsHeight: 40, statusHeight: 20, actionsHeight: 50 }), { top: 76, right: 88, bottom: 128, left: 48 });
});

test('nameSuggestions excludes aliases while aliasTaggedNotes reports notes using them', () => {
  const dict: RawDictionary = {
    cat: { description: '', broader: ['mammal'], aliases: ['feline', '고양이'] },
    mammal: { description: '', broader: [] },
  };
  const model = new Ontology(dict, [
    { path: 'a.md', tags: ['feline', 'FELINE', 'new-tag'] },
    { path: 'b.md', tags: ['고양이'.normalize('NFD'), 'new-tag'] },
    { path: 'c.md', tags: ['cat', 'feline'] },
  ]);
  assert.deepEqual(nameSuggestions(model, ''), [{ tag: 'new-tag', notes: 2 }]);
  assert.deepEqual(nameSuggestions(model, 'fel'), []);
  assert.deepEqual(aliasTaggedNotes(model, 'cat'), ['a.md', 'b.md']);
  assert.deepEqual(aliasTaggedNotes(model, 'mammal'), []);
});

test('aliasCollisions matches validate name-collision rules without false positives on edits or renames', () => {
  const dict: RawDictionary = {
    cat: { description: '', broader: ['mammal'], aliases: ['feline', '한글'] },
    dog: { description: '', broader: ['mammal'], aliases: ['canine'] },
    mammal: { description: '', broader: [] },
  };
  setLocale('en');
  assert.deepEqual(aliasCollisions(dict, draftOf(dict, 'cat'), 'cat'), []);
  assert.deepEqual(
    aliasCollisions(dict, { ...draftOf(dict, 'cat'), aliases: ['feline', 'dog'] }, 'cat'),
    [{ alias: 'dog', kind: 'tag', target: 'dog' }],
  );
  assert.deepEqual(
    aliasCollisions(dict, { ...draftOf(dict, 'cat'), aliases: ['cat'] }, 'cat'),
    [{ alias: 'cat', kind: 'tag', target: 'cat' }],
  );
  assert.deepEqual(
    aliasCollisions(dict, { ...draftOf(dict, 'cat'), aliases: ['CANINE', '한글'.normalize('NFD'), '한글'] }, 'cat'),
    [
      { alias: 'CANINE', kind: 'alias', target: 'dog' },
      { alias: '한글', kind: 'duplicate', target: 'cat' },
    ],
  );
  assert.deepEqual(
    aliasCollisions(dict, { ...draftOf(dict, 'cat'), name: 'kitty', aliases: ['cat', 'feline'] }, 'cat'),
    [],
  );
  const messages = aliasCollisionMessages(dict, { ...draftOf(dict, 'cat'), aliases: ['dog'] }, 'cat');
  assert.equal(messages.length, 1);
  assert.match(messages[0]!, /#dog/);
});

test('pickerExclusion explains cycle, self, and already-added exclusions', () => {
  const dict: RawDictionary = {
    animal: { description: '', broader: [] },
    mammal: { description: '', broader: ['animal'] },
    cat: { description: '', broader: ['mammal'], aliases: ['kitty'] },
    catalog: { description: '', broader: [] },
  };
  const model = new Ontology(dict, []);
  setLocale('en');
  assert.deepEqual(pickerExclusion(model, dict, 'mammal', draftOf(dict, 'mammal'), 'parents', 'cat'), { tag: 'cat', reason: 'cycle-parent' });
  assert.deepEqual(pickerExclusion(model, dict, 'mammal', draftOf(dict, 'mammal'), 'parents', 'kitty'), { tag: 'cat', reason: 'cycle-parent' });
  assert.deepEqual(pickerExclusion(model, dict, 'mammal', draftOf(dict, 'mammal'), 'children', 'animal'), { tag: 'animal', reason: 'cycle-child' });
  assert.deepEqual(
    pickerExclusion(model, dict, undefined, { ...emptyDraft(['mammal']) }, 'children', 'animal'),
    { tag: 'animal', reason: 'cycle-child' },
  );
  assert.deepEqual(pickerExclusion(model, dict, 'mammal', draftOf(dict, 'mammal'), 'parents', 'mammal'), { tag: 'mammal', reason: 'self' });
  assert.deepEqual(pickerExclusion(model, dict, 'cat', draftOf(dict, 'cat'), 'parents', 'mammal'), { tag: 'mammal', reason: 'already-added' });
  assert.equal(pickerExclusion(model, dict, 'mammal', draftOf(dict, 'mammal'), 'parents', 'missing'), undefined);
  assert.equal(pickerExclusion(model, dict, 'mammal', draftOf(dict, 'mammal'), 'parents', 'catalog'), undefined);
  assert.match(pickerExclusionHint(model, dict, 'mammal', draftOf(dict, 'mammal'), 'parents', 'cat') ?? '', /cycle/i);
  assert.match(pickerExclusionHint(model, dict, 'mammal', draftOf(dict, 'mammal'), 'children', 'animal') ?? '', /cycle/i);

  // Exact alias match on excluded tag must not be masked by an earlier prefix alias or truncated past 50 suggest hits.
  const multiAlias: RawDictionary = {
    mammal: { description: '', broader: [] },
    cat: { description: '', broader: ['mammal'], aliases: ['feline-old', 'feline', 'kitty'] },
    'feline-food': { description: '', broader: [] },
  };
  assert.deepEqual(
    pickerExclusion(new Ontology(multiAlias, []), multiAlias, 'mammal', draftOf(multiAlias, 'mammal'), 'parents', 'feline'),
    { tag: 'cat', reason: 'cycle-parent' },
  );
  const big: RawDictionary = { root: { description: '', broader: [] } };
  for (let i = 0; i < 60; i++) {
    big[`zz-${String(i).padStart(2, '0')}`] = { description: '', broader: [] };
  }
  big['zz-target'] = { description: '', broader: ['root'], aliases: ['zz'] };
  assert.deepEqual(
    pickerExclusion(new Ontology(big, []), big, 'root', draftOf(big, 'root'), 'parents', 'zz'),
    { tag: 'zz-target', reason: 'cycle-parent' },
  );
});
