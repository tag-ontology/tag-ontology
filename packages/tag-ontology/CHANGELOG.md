# Changelog

Changes to the `tag-ontology` package (library and CLI). The [CLI contract](https://github.com/tag-ontology/tag-ontology/blob/main/docs/cli.md) defines every command, field and exit code.

## 0.11.0 — 2027-01-02

### Added

- **Sidebar guidance helpers (`tag-ontology/view`):** Added `aliasCollisions`, `aliasCollisionMessages`, `aliasTaggedNotes`, `pickerExclusion`, and `pickerExclusionHint`, plus matching localized strings across all 11 locales so editors can warn about colliding aliases, explain alias search-only note counts, and show why cyclic/self/duplicate links are excluded.

### Changed

- **Unregistered tag suggestions:** `nameSuggestions` now excludes note tags that match an existing dictionary tag's alias (case- and NFC-insensitive).
- **Kebab-case validation message:** Clarified `sidebar.errKebabCase` across all 11 locales to specify ASCII `a–z`, `0–9`, `-` and how to turn off the setting for other scripts.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.10.0...tag-ontology-0.11.0)

## 0.10.0 — 2026-12-29

### Breaking Changes

- Removed unused `tag-ontology/view` exports `focusIds` / `FocusScope` (use `focusIdsForMode`), `focusLinkTone` (use `linkTone`), and `plural` (use `tPlural`). `TOW_DICTIONARY` and `linkStyle2D` are kept for editor compatibility.
- `planOverlayRename` now rejects symlinked overlay files (`.tow/documents*.json`) with `LinkError` instead of reading through the symlink and replacing it, preventing external file contents from being copied into the project.

### Added

- **Indexed link resolution (`tag-ontology/vault`):** `createLinkResolver(paths)` pre-indexes vault paths by exact path, NFC form, and folded basename for fast repeated Obsidian wikilink resolution with NFC fallback.
- **Shared sidebar view-model (`tag-ontology/view`):** Added `sidebar-model.ts` exporting NFC-aware history helpers (`INITIAL_HISTORY`, `currentView`, `goView`, `stepHistory`, `renameTagInHistory`, `dropTagFromHistory`), graph-sync helpers (`ancestorsToExpand`, `toggleExpandedList`, `pruneExpanded`, `coerceLayout`), sidebar suggestions/grouping (`searchSuggestions`, `nameSuggestions`, `pickerSuggestions`, `letterGroups`, `ListKey`), form helpers (`nameProblem`, `unsavedChanges`, `deleteLines`), and `fitInsets`.

### Changed & Performance

- **Inverted search indexing:** `DocumentSearch` caches per-note metadata and folded text and uses lazy inverted `TokenIndex` posting lists for `about`, `body`, and `tag` BM25 scoring and quoted-phrase candidate narrowing, preserving exact ranking scores.
- **Descendant caching:** `usage` and `computeTagWeights` cache subtree descendants and pre-fold tag pools to avoid repeated graph walks.
- **GitHub Actions pinning:** CI and package publish workflows pin `actions/checkout` and `actions/setup-node` to full commit SHAs (`# v7`).

### Fixed

- **Path, symlink, and settings safety:** `parseVaultSettings` rejects `\` and Windows drive prefixes (`C:`); `isValidDictionaryPath` checks `configDir` and `.git` case-insensitively; `pathWithin`/`isInside` fail closed on circular symlinks (while `realPlace` still returns a string); `requireInside` compares roots with `isSamePlace`; `planOverlayRename` rejects symlinked overlay files and `overlayIssues` refuses symlinks leading outside the root (or dangling/looping); `replaceFile` reads permissions with `lstatSync` (never copying a symlink target's mode), `overwrite` rejects symlinks, and restores moved/deleted notes inside `StuckError`; CLI `plan`/`apply` validate `changesFile` and `apply` validates relative/default `dictionary` via `isInside`, and `readPaths` enforces vault boundary and symlink checks; `globToRegExp` collapses repeated `**`/`**/` segments to prevent catastrophic backtracking; `cardImage` escapes SVG color/stroke attributes.
- **NFC and prototype guards:** Normalized comparisons via `fold()` in `core/dictionary.ts`, `core/search.ts` property lookups, `view/layer.ts`, `view/vault-data.ts`, `view/filter3d.ts`, `view/palettes.ts`, and `view/settings.ts`. Guarded `__proto__` and `Object.hasOwn` in `vaultData`, `palettes`, and `node-sizing`. Fixed `scan` to check `wanted === '..' || wanted.startsWith('../')` and use `statSync(root)` so symlinked roots scan cleanly.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.9.2...tag-ontology-0.10.0)

## 0.9.2 — 2026-12-29

### Fixed

- **Alias-tagged notes in `DocumentSearch`:** `search-docs` and `search-tags` indexed alias-tagged notes under the raw alias string instead of the dictionary tag, so querying a canonical tag or its parent missed them and `search-tags` showed ghost unregistered tags. Alias-tagged notes now match symmetrically under their canonical tag(s) across `--tags`, broader tags, `=tag`, `search-tags`, `about` (`aliases`), and `next` suggestions. `usage` and `Ontology` continue to flag aliases as non-canonical to match Obsidian.
- **Unicode NFC/NFD tag matching:** `Ontology`, `usage`, `validate`, `show`, `rewriteNoteTag`, and `planOverlayRename` now normalize comparisons to NFC alongside lowercase (via a shared `fold()` helper), matching `DocumentSearch` so macOS NFD Korean and accented tags agree with NFC dictionary entries.
- **Whitespace-only `--where` property names:** `search-docs --where " =ok"` and `" !=ok"` now throw `SearchError` instead of returning zero matches.
- **Case-only `planOverlayRename` no-ops:** Overlay entries whose tags already match the target spelling are no longer rewritten or reported as updated.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.9.1...tag-ontology-0.9.2)

## 0.9.1 — 2026-12-29

### Fixed

- **Vault settings that can't be read:** `findVault` passed over a vault whose `config.json` is not UTF-8, is broken, or lacks `"kind": "vault"`, and answered with the user's other vault. It now stops and names the file, when that folder is known to be a vault by `"kind": "vault"` or by the dictionaries and rules beside the settings. The command line was not affected.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.9.0...tag-ontology-0.9.1)

## 0.9.0 — 2026-12-29

Moves the file code that TOW and the VS Code extension shared into `tag-ontology/vault`, and works on USB disks and network drives. The CLI's commands and exit codes are unchanged.

### Added

- **Vault and project settings:** `findVault`, `readVaultSettings`, `readProjectSettings` and `vaultLayout` read what TOW keeps in `tow/` and `.tow/`. The CLI doesn't use them.
- **Where a path leads:** `isInside`, `isSamePlace`, `pathWithin` and `requireInside` follow links and know a folder by every name it has, such as `d:` and `D:` or a network drive and its server.
- **Writing files:** `writeAll` writes several files or none, `noteWrite` changes a note in place, `replaceFile` and `createFile` never leave half a file, and `planOverlayRename` renames a tag in `.tow/`.

### Fixed

- **Korean and accented file names on USB disks:** macOS lists them there in another form, so tags in `.tow/` and paths given by name didn't match the notes. `scan`, `readNotes` and `readOverlay` now use one form wherever it names the same file, and `--exclude` leaves out a folder by either form.
- **Read-only and private dictionaries:** `writeDictionary` keeps the permissions of the file it replaces.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.8.0...tag-ontology-0.9.0)

## 0.8.0 — 2026-12-28

Adds experimental commands that search notes from the files as they are, with no index. Existing commands, fields and exit codes are unchanged.

### Added

- **Document search (experimental):** `search-tags` finds tags by name, alias or description, and `search-docs` finds notes by tag expression, words in the title and description, any frontmatter property, path, or words in the text, the best matches first. Both read the files as they are, with no index and no embeddings, and return frontmatter instead of text. `--files` limits them to the notes a caller allows, from a file or from standard input (`-`). `next` lists other searches worth trying, such as the tag that a word names. The library exports `DocumentSearch`, and `readNotes` from `tag-ontology/vault`.

### Changed & Performance

- **Opening a large dictionary:** building `Ontology` checks only for errors and no longer computes warnings it then drops. `validate()` takes `errorsOnly` for the same.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.7.2...tag-ontology-0.8.0)

## 0.7.2 — 2026-12-28

### Fixed

- **Changing a tag in a note could change other frontmatter:** `rewriteNoteTag` wrote the whole frontmatter back out, so a long number or one with a leading zero lost digits (`zip: 01234` became `1234`) and spacing changed. It now replaces only the characters of the matching `tags` entries, and keeps mixed line endings.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.7.1...tag-ontology-0.7.2)

## 0.7.1 — 2026-12-24

### Fixed

- **Graph center force default:** Match the default strength of Obsidian's built-in Graph view.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.7.0...tag-ontology-0.7.1)

## 0.7.0 — 2026-12-20

Adds safe Markdown note tag rewriting to the shared core/vault/view layers and switches the ecosystem license to Apache-2.0.

### Added

- **Safe Markdown note tag rewriter (`rewriteNoteTag`, `findBodyTagSpans`):** Added pure note tag span extraction and rewriting to `tag-ontology/vault` and `tag-ontology/view`—rewriting YAML frontmatter `tags` (preserving comments, formatting, `#` prefix, and deduplicating) and body inline `#tag` tokens (protecting code blocks, math, links, HTML, slash tags, BOM, and CRLF/LF).
- **11-language UI strings:** Added localized labels and notices for opt-in note tag updates on rename and Dictionary check quick actions.

### Changed & Performance

- **License:** Switched `tag-ontology` from MIT to **Apache-2.0** with a `NOTICE` file included in the published package.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.6.1...tag-ontology-0.7.0)

## 0.6.1 — 2026-12-20

### Fixed

- **CSS color parsing:** Extended `cssColorToHex()` to parse 3/4/8-digit hex (`#fff`, `#abc8`, `#11223380`) and `color(srgb r g b)` strings used by modern themes and computed styles.
- **3D zoomed-out focus labels:** Added `isCenter` support to `computeLabelOpacity3D()` so only the active focused/hovered node stays visible when zoomed far out while lit neighbors follow the distance fade threshold.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-0.6.0...tag-ontology-0.6.1)

## 0.6.0 — 2026-12-18

- `tag-ontology/view` adds the editor-shared view models moved out of the VS Code extension: 2D graph (`buildGraph2D`, `computeHighlight`, `labelOpacity2D`, `computeFitTransform`, `GraphMode`, …), 3D graph (`buildGraph3D`, `computeHighlight3D`, `computeFlyDestination`, …), mind map (`buildMindMapData`, `computeMindMapBright`, `mindmapAncestorsToExpand`) and explorer cards (`explorerTagCard`, `explorerNoteCard`, `explorerStatusLine`, …). The [`@tag-ontology/ui`](https://www.npmjs.com/package/@tag-ontology/ui) package draws them.
- Default view settings change: `nodeSize`, `linkThickness` and `labelSize` default to 1 (was 0.8), `tagSizeMode` to `cumulative` (was `visible`) and `tagSizeBasis` to `tag` (was `tag+link`). Saved settings keep their values.
- New UI strings in all 11 languages: `views.graph2dTitle` and `settings.views.integrateCoreGraph.name`/`.desc`.
- The source moved to `packages/tag-ontology` in a workspace with `@tag-ontology/ui`. The published entry points (`.`, `./vault`, `./view`), the CLI and its contract are unchanged.

## 0.5.0 — 2026-12-14

- `tag-ontology/view` adds shared tag/note node sizing (`computeTagWeights`, `isDefaultTagSizing`, `TagSizeMode`, `TagSizeBasis`) and unified 6-option Focus mode (`focusIdsForMode`, `focusModeFromLegacy`, `focusFlagsFromMode`, `FocusMode`) with `ViewSettings` persistence/migration and 11-language UI strings.
- `linkTone` in `tag-ontology/view` now fades non-hovered links whose endpoint is outside `lit` even when touching `center`, and accents all links whose endpoints are both inside `lit`.

## 0.4.1 — 2026-12-09

- Share the empty dictionary sidebar guide across editors in all 11 supported languages.

## 0.4.0 — 2026-12-09

- Releases 0.4.0-next.1 on `latest` with no further changes.
- New `tag-ontology/view` entry point with the editor-shared graph, layout, color, i18n and settings code from the Obsidian plugin, under the same names.
- `tag-ontology/vault` exports `readOverlay` and `overlayIssues`, the `--tags-file` reader, with `OverlayError` for malformed files. CLI output and exit codes are unchanged.
- `writeDictionary` takes `{ eol: '\r\n' }` to write CRLF line endings; the default stays LF.
- `scan` reports each note's `links`: wikilink and relative Markdown link targets in the body. The library adds `resolveLink`, which finds the note a target names by Obsidian's rules (docs/cli.md lists where it differs).

## 0.4.0-next.1 — 2026-12-08

- Prerelease on the `next` dist-tag for the plugin and the VS Code extension; `latest` stays 0.3.3.
- New `tag-ontology/view` entry point with the editor-shared graph, layout, color, i18n and settings code from the Obsidian plugin, under the same names.
- `tag-ontology/vault` exports `readOverlay` and `overlayIssues`, the `--tags-file` reader, with `OverlayError` for malformed files. CLI output and exit codes are unchanged.
- `writeDictionary` takes `{ eol: '\r\n' }` to write CRLF line endings; the default stays LF.
- `scan` reports each note's `links`: wikilink and relative Markdown link targets in the body. The library adds `resolveLink`, which finds the note a target names by Obsidian's rules (docs/cli.md lists where it differs).

## 0.3.3 — 2026-12-08

- `Ontology.related()` answers from an index built once, instead of scanning the dictionary on every call. New `Ontology.tagsOf(path)` returns a note's registered tags in dictionary order.
- The package moved from `packages/tag-ontology` in the Obsidian plugin repository to its own repository, with its history.

## 0.3.2 — 2026-11-12

- `add` writes `facet` after `related`, as in hand-written entries and edits. Values and validation are unchanged.

## 0.3.1 — 2026-11-11

- `suggest` shortens a term with no match one character at a time, down to three characters, so a misspelled tag still gets suggestions in one run. The JSON output adds `matched`: the term the suggestions came from, or `null`.

## 0.3.0 — 2026-11-11

- New `suggest <term>` command with `--limit`, using the same ranking as the plugin's sidebar search.
- `facet` can be set, changed or removed through the `draft` of `add` and `edit` changes.
- Without `--dictionary`, the CLI uses the first dictionary it finds: `tow/tag-dictionary.json`, `.tow/tag-dictionary.json`, then `Tag-Dictionary.json`. The library exports this order as `DICTIONARY_LOCATIONS` and `findDictionary`.

## 0.2.1 — 2026-11-11

- Exports `isKebabName` for the kebab-case tag name option.

Earlier versions are in the [commit history](https://github.com/tag-ontology/tag-ontology/commits/main).
