# Changelog

Changes to the `@tag-ontology/ui` package, the browser graph views shared by the Tag Ontology editors.

## 0.2.1 — 2027-01-02

Built on `tag-ontology` `0.11.0`.

### Changed

- **Aligned core dependency:** Updated `tag-ontology` to `0.11.0` so editors receive the new sidebar guidance helpers and updated 11-locale messages without installing duplicate copies of `tag-ontology`.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.2.0...tag-ontology-ui-0.2.1)

## 0.2.0 — 2026-12-29

Built on `tag-ontology` `0.10.0`.

### Added

- **Adapter-delegated legend menus:** `ContextMenuItem` adds `heading?: boolean`, and `GraphLegend` accepts `{ useAdapterMenu?: boolean }` with `adapter.showContextMenu` so hosts like Obsidian can render the palette picker with native menus.

### Changed & Performance

- **3D renderer efficiency:** `ForceGraph3DCanvas` allocates thick link cylinders lazily only when `linkThickness > 1`, updates dashed `lineDistance` attributes in place instead of reallocating every frame, avoids extra `SpriteText` Canvas2D repaints when both font face and size differ from defaults, and caps hidden cached labels at `400`.
- **Explorer batching:** `ExplorerGraphCanvas.update` runs pruning, style sync, and card redraws inside `cy.batch()`.

### Fixed

- **3D lifecycle & events:** `ForceGraph3DCanvas.update` sets `hasShape` only after the WebGL graph exists (preventing blank graphs after hidden updates), `resetData` clears stale link/dot buffers and status state, and the capture `pointerup` handler ignores events while hidden.
- **Explorer theme & renames:** `readExplorerTheme` prefers `--to-graph-*` and `--to-color-accent` variables to match `readDefaultGraphTheme`, and `replace` removes any colliding target ID before adding the renamed card.
- **Controls debounce:** `GraphControls` tracks slider debounce timers per slider key so dragging two sliders quickly no longer drops the first patch.
- **Popout-safe legend observer:** `GraphLegend` uses `overlay.ownerDocument.defaultView.ResizeObserver` so popout windows observe resizes correctly.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.9...tag-ontology-ui-0.2.0)

## 0.1.9 — 2026-12-29

### Fixed

- **Core update:** Built on `tag-ontology` `0.9.2`. The graph views are the same as in 0.1.8.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.8...tag-ontology-ui-0.1.9)

## 0.1.8 — 2026-12-29

### Fixed

- **Core update:** Built on `tag-ontology` `0.9.1`. The graph views are the same as in 0.1.7.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.7...tag-ontology-ui-0.1.8)

## 0.1.7 — 2026-12-29

### Changed & Performance

- **Core update:** Built on `tag-ontology` `0.9.0`. The graph views are the same as in 0.1.6.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.6...tag-ontology-ui-0.1.7)

## 0.1.6 — 2026-12-28

### Fixed

- **Core update:** Built on `tag-ontology` `0.7.2`, which no longer changes other frontmatter when a tag in a note is changed. The graph views are the same as in 0.1.5.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.5...tag-ontology-ui-0.1.6)

## 0.1.5 — 2026-12-24

### Fixed

- **Graph center force:** Use Obsidian's nonlinear center-force slider in 2D and 3D. Built on `tag-ontology` `0.7.1`.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.4...tag-ontology-ui-0.1.5)

## 0.1.4 — 2026-12-20

### Fixed

- **3D drag focus preservation:** Locked hover/focus highlighting onto the dragged node in 3D graph until release (across both drag-tension ON and OFF modes), matching 2D behavior so unfocused nodes stay dimmed while dragging.

### Changed & Performance

- **License:** Switched `@tag-ontology/ui` from MIT to **Apache-2.0** with a `NOTICE` file included in the published package (depends on `tag-ontology` `0.7.0`).

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.3...tag-ontology-ui-0.1.4)

## 0.1.3 — 2026-12-20

### Fixed

- **Light & community theme backgrounds:** Resolved arbitrary CSS theme expressions (`#fff`, `white`, `hsl(... calc(...))`, `oklch()`, `color-mix()`, `light-dark()`) via browser-computed probe fallback, guarded disconnected containers with `doc.body`, and added `.theme-light` / `.vscode-light` fallback palettes across 2D, 3D, and Explorer views.
- **3D zoomed-out focus labels:** Restricted forced zoomed-out labels in 3D graph to the active focused/hovered node (`isCenter`), matching 2D behavior so distant neighbors follow the text fade threshold.
- **2D focus draw order:** Reordered 2D batched rendering so unfocused (faded) nodes render behind highlighted edges while focused/center nodes remain on top, matching Obsidian's native Graph view.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.2...tag-ontology-ui-0.1.3)

## 0.1.2 — 2026-12-18

### Added

- **Compact section-header reset icons.** Moved Display and Forces restore-defaults actions into compact `↺` icon buttons inside their section headers (keeping Filters' top-level reset) without collapsing sections on click.

### Changed & Performance

- **Mobile touch & GPU hardening.** Added 10px movement tolerance, multi-touch pinch cancellation, zoom-aware hit radius, and click suppression for 2D touch long-press menus; capped 3D WebGL `pixelRatio` at `2`; and declared `touch-action: none` on all four graph stages.

[Full changelog](https://github.com/tag-ontology/tag-ontology/compare/tag-ontology-ui-0.1.1...tag-ontology-ui-0.1.2)

## 0.1.1 — 2026-12-18

- No code changes. The first version published by the release workflow, with npm provenance; 0.1.0 was published by hand.

## 0.1.0 — 2026-12-18

- First release. Graph views for Tag Ontology editors, driven through a small `GraphHostAdapter` (icons, tooltips, context menus, theme, tag search):
  - `./graph2d`: 2D force graph on Canvas, with collision-aware physics, screen-space labels that fade with zoom, and hover and focus highlighting.
  - `./mindmap`, `./explorer`, `./graph3d`: mind map, ontology explorer and 3D graph.
  - `./controls`: graph settings panel (filters, display, forces, sizing and focus), depth legend and tag search suggest.
  - `./styles.css`: shared styles. Themes set the colors through CSS variables.
- Renders only the view models from `tag-ontology/view`; it depends on `tag-ontology` 0.6.0.
