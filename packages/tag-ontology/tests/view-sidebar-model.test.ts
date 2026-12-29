import assert from 'node:assert/strict';
import test from 'node:test';
import { Ontology, draftOf, type RawDictionary } from '../src/index.ts';
import { setLocale } from '../src/view/i18n/index.ts';
import {
  INITIAL_HISTORY,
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
