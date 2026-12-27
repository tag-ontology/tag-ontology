# Usage Guide

This guide covers common workflows across the `tag-ontology` CLI, the JavaScript/TypeScript library, and the `@tag-ontology/ui` browser graph views.

For installation see [Installation](installation.md); for full package exports see [Reference](reference.md); for exact CLI flags, JSON schemas, and exit codes see [CLI & Dictionary Contract](cli.md).

## 1. CLI Workflows

### Validate a Vault and Inspect Tag Usage

```sh
# Validate the dictionary: JSON, fields, and relations (notes are not read)
npx tag-ontology check --root /path/to/vault --json

# Compare the tags on notes with the dictionary: unregistered, unused, alias, and redundant tags
npx tag-ontology usage --root /path/to/vault --json

# Inspect a concept and all notes matching it (including descendants)
npx tag-ontology show machine-learning --notes --root /path/to/vault --json

# Find tags whose name or alias contains a word
npx tag-ontology suggest neural --root /path/to/vault --json
```

### Safe Two-Step Dictionary Edits (`plan` → `apply`)

Edits use optimistic concurrency so external changes are never overwritten and Markdown notes are never modified:

```sh
# 1. Preview changes and capture the current dictionary hash
npx tag-ontology plan changes.json --root /path/to/vault --json

# 2. Apply only if the file hash still matches
npx tag-ontology apply changes.json --root /path/to/vault --base sha256:... --json
```

## 2. Core Library (`tag-ontology` & `tag-ontology/vault`)

### Pure In-Memory Ontology Model (No Node / DOM Dependencies)

```ts
import { Ontology, validate } from 'tag-ontology';

const dictionary = {
  ai: { description: 'Artificial intelligence', broader: [] },
  'machine-learning': { description: 'Learning from data', broader: ['ai'] },
  dropout: { description: 'Regularization by randomly zeroing activations', broader: ['machine-learning'] },
};

const issues = validate(dictionary, { names: 'kebab' });
const model = new Ontology(dictionary, [
  { path: 'Notes/Dropout.md', tags: ['dropout'] },
]);

console.log(issues); // []
console.log(model.notesFor('ai', true)); // ['Notes/Dropout.md'] (includes descendants)
```

### Reading and Scanning a Local Vault (Node.js)

```ts
import { Ontology } from 'tag-ontology';
import { findDictionary, readDictionary, scan } from 'tag-ontology/vault';

const root = '/path/to/vault';
const { raw } = readDictionary(findDictionary(root)); // tow/, then .tow/, then Tag-Dictionary.json
const { notes } = scan(root);

const model = new Ontology(raw, notes); // throws when the dictionary has errors
console.log(model.notesFor('machine-learning', true));
```

## 3. Embedding Shared Graph Views (`@tag-ontology/ui`)

`@tag-ontology/ui` draws the view models produced by `tag-ontology/view`. Supply a `GraphHostAdapter` for host-specific interactions (opening notes, tooltips, context menus, icons, and CSS theme variables):

```ts
import { ForceGraph2DCanvas } from '@tag-ontology/ui/graph2d';
import '@tag-ontology/ui/styles.css';

const graph = new ForceGraph2DCanvas(container, adapter, {
  onClickTag: (tag, double) => { /* select or expand/collapse */ },
  onOpenNote: path => { /* open the note in your host */ },
});

graph.update({ model, base, settings, state });
// When unmounting:
graph.destroy();
```

### Strict CSP Environments (e.g. VS Code Webviews)

`@tag-ontology/ui`'s own code never injects `<style>` tags or uses `new Function`; colors come from CSS variables. When bundling for a strict Content Security Policy, strip runtime `styleInject` calls from `force-graph` and `cytoscape` at build time (see [vscode-tag-ontology's `esbuild.config.mjs`](https://github.com/tag-ontology/vscode-tag-ontology/blob/main/esbuild.config.mjs) for an example).
