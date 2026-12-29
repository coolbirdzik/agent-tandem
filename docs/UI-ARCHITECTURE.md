# UI architecture

AgentTandem's webviews follow [atomic design](https://atomicdesign.bradfrost.com/chapter-2/): small elements combine into larger components, which fill page layouts. Brad Frost describes it as a mental model, not a linear process or rigid dogma, so use the layers to decide where code belongs and what it may depend on.

Atomic design covers the interface only. `src/core/`, `src/providers/` and native VS Code integration in `src/host/` keep their own structure.

## Layers

| Layer | Location | Contains | Examples |
| --- | --- | --- | --- |
| Foundation | `src/ui/foundation/`, `media/theme.css` | Design tokens, DOM helpers and behavior without its own visual component | `dom`, `format`, `keyboard-shortcuts`, `hover-hints`, `scrollbars`, `modal` |
| Atoms | `src/ui/atoms/` | One indivisible visual element | `icon`, `provider-icon`, `skeleton`, `quota-window-label` |
| Molecules | `src/ui/molecules/` | A small group of elements with one purpose | `dropdown`, `date-picker`, `empty-state`, `usage-table`, `chat-message` |
| Organisms | `src/ui/organisms/` | A distinct section of a screen | `chat-queue`, `provider-accounts`, `cli-manager-view`, `quota-cycle-charts` |
| Templates | `src/host/*-html.ts` | Page layout, landmarks, Content Security Policy and empty containers | `panel-html`, `settings-html`, `review-webview-html` |
| Pages | `src/webview.ts`, `src/settings.ts`, `src/review-webview.ts`, `src/image-diff.ts` | Templates filled with real state, plus messaging with the extension host | Chat and review panel, dashboard, review editor, image comparison |

Foundation is an addition to the five original stages; it holds what every stage shares. Templates stay in `src/host/` because the extension host generates the HTML. The image comparison page builds its small template in `src/host/image-diff.ts`.

### Dashboard page

The dashboard is a large page, so its code is split by section in `src/settings/`. `src/settings.ts` remains the entry point: it starts each section and handles messages from the extension host.

- `context` provides VS Code messaging, element lookup and `shared`, the few values that several sections update. Every other variable stays private to its section.
- `labels` and `account-status` hold helpers used by several sections.
- Each remaining module owns one section, such as `filters`, `usage`, `quota`, `accounts`, `storage` or `preferences`. Sections with controls export a `bind…` function that the entry point calls once.
- Sections may call each other's render functions, so some import each other. Do not use another section's exports while a module loads; use them inside functions.

### Chat panel page

The chat panel follows the same pattern in `src/panel/`. `src/webview.ts` remains the entry point: it binds each section, handles messages from the extension host, and its `render` function calls the sections in a fixed order.

- `context` provides VS Code messaging, element lookup, `shared` (the values that several sections update) and `page.render`, which lets a section redraw the panel without importing the entry point.
- `composer-elements`, `dates` and `transcript` hold helpers used by several sections.
- The other modules own one area each: `navigation`, `history`, `conversation`, `message-navigation`, `subagents`, `composer`, `composer-options`, `composer-popovers`, `prompts`, `activity`, `review`, `checkpoint-preview`, `change-preview` and `dialogs`.
- Keep the order of the `bind…` calls and of the steps in `render`. Window key handlers run in that order, and later steps read the DOM that earlier steps update.

## Rules

- A module in `src/ui/` imports only from its own layer or a lower one. It may use `src/core/` and `src/providers/`, but never `vscode`, `src/host/` or a page.
- The extension host imports only `foundation/keyboard-shortcuts` from `src/ui/`. Keep that module free of imports and DOM access.
- Atoms, molecules and organisms receive data and callbacks as arguments. Only pages call `acquireVsCodeApi()`, which VS Code allows once per webview.
- Extract a component when a second screen needs it, or when it can be understood and tested without page state. Render functions that read a page's module state stay in that page.
- Similar buttons are not always the same component. Existing helpers differ in button type, default class and accessible name, so compare them before merging.

`tests/ui/architecture.test.ts` checks the import rules.

## Where a change belongs

1. Does it hold a color, a size, or behavior without markup? Foundation.
2. Is it one element that makes no sense split further? Atom.
3. Does it combine a few elements for one job? Molecule.
4. Is it a section with its own state or several molecules? Organism.
5. Does it change page structure, landmarks or security policy? Template.
6. Does it connect state or messages to components? Page.

## Styles

Each surface loads one stylesheet from `media/`: `panel.css`, `settings.css` or `review-editor.css`. These import the shared files.

| File | Scope |
| --- | --- |
| `theme.css` | Tokens (`--tandem-*`), base controls, reduced motion and forced colors |
| `scroll-overlay.css` | Overlay scrollbars and scroll shadows |
| `hover-hints.css`, `keyboard-shortcuts.css`, `dropdown.css`, `quota-window.css`, `review-icons.css`, `cli-manager.css` | One component each |

Put shared component styles in their own file, and add that file to the asset list in `scripts/preview-panel.mjs` or `scripts/preview-settings.mjs`. Imports load before the surface's own rules, so a surface can override a shared style of equal specificity.

## VS Code requirements

These follow the VS Code [webview UX guidelines](https://code.visualstudio.com/api/ux-guidelines/webviews) and [webview guide](https://code.visualstudio.com/api/extension-guides/webview).

- **Use a webview only when needed.** Prefer native commands, tree views, status bar items and notifications. Do not use webviews for promotions or wizards, or open them on extension updates.
- **Theme every element.** Use `--tandem-*` tokens, which resolve to `--vscode-*` colors. A literal color is only a fallback for a theme variable or a data color with light and dark values.
- **Support high contrast.** The body has `vscode-light`, `vscode-dark` or `vscode-high-contrast`. High contrast light has both `vscode-high-contrast-light` and `vscode-high-contrast`, so write dark rules as `.vscode-high-contrast:not(.vscode-high-contrast-light)`.
- **Respect reduced motion.** VS Code adds `vscode-reduce-motion` from its own setting, which can differ from the system preference. `theme.css` stops CSS animations and transitions for it. Give a component a useful static state, and check the class before scrolling smoothly from script.
- **Stay accessible.** Provide keyboard operation, visible focus, accessible names and sufficient contrast. Decorative icons are hidden from assistive technology.
- **Keep the security policy strict.** Start from `default-src 'none'`, load scripts with a nonce and limit `localResourceRoots`. Assign text with `textContent`; sanitize any HTML, as `chat-message` does.
- **Persist state with `getState` and `setState`.** VS Code recommends them over `retainContextWhenHidden`, which uses more memory. The chat panel, dashboard and review editor currently set `retainContextWhenHidden`; do not add it to a new webview without a reason.

## Tests

Component tests mirror the source layers in `tests/ui/`. Page tests stay in `tests/webview.test.ts`, `tests/settings.test.ts` and `tests/review-webview.test.ts`, where they cover components working together with realistic state.

```powershell
npx vitest run tests/ui
```

These tests use jsdom and do not render CSS. Check visual changes in the browser previews, then in a real Development Host with a light, a dark and both high contrast themes.
