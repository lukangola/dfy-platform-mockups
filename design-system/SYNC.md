# Keeping the hosted design system in sync

The hosted reference is a claude.ai artifact made from the Design System type:
https://claude.ai/artifact/Nb21Qs5KHZ7torwPE4yhJw (slug `aecfd218-4da2-4a94-81cd-a0d2c53da440`).
This repo is the source. The page is a mirror and is only ever updated from here.

## When to sync

- A brand value changed in `client/src/index.css` (`:root`, `.dark`, `@theme inline`).
- A shared component was added to or changed in `client/src/components/ui/`.
- `DESIGN.md` changed.

## How to sync (for Claude)

1. Read the page's index and the files you will change: `list_files` on the slug, then `read_file` for `project/design-system.json` and each file to edit. People may have edited the page, so never start from an older copy.
2. Mirror the repo into the page's own files, all under `project/`:
   - `DESIGN.md` becomes `project/README.md`.
   - `design-system/tokens.json` becomes `project/tokens.json`. If a value changed in `index.css`, update `tokens.json` first, then regenerate `design-system/tokens.css` from it.
   - Each folder in `design-system/components/<Name>/` (a `preview.html` and a `README.md`) becomes `project/components/<Name>/`. A new element gets a new folder there first: line 1 of the preview is `<!-- @dsCard group="..." height=N -->`, then a small static HTML document showing the element in a few states with the token variables and hex fallbacks; the README's first sentence is the summary and its last bullet names the app code it replaces. Class names inside a preview must not reuse `.g`, `.p`, `.d`, `.sm` or `.lg`, which are button variants.
   - `design-system/index.html` is a local gallery of all previews; add the new element's frame to it.
3. Send only the changed files with `publish_files` in patch mode, with the index `project/design-system.json` last and its `lastChange` set.
4. Tell the user what changed on the page. Sharing is changed only by the user, from the page's Share menu.

Write only under `project/`. The page's type files are fixed.
