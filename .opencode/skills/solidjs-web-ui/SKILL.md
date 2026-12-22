---
name: solidjs-web-ui
description: Use when working on this fork's web UI to locate the independent SolidJS repository instead of upstream Rune.
---

# SolidJS web UI

This fork serves SolidJS, not Rune.

- `production` (`opencode/`): CLI, server, and TUI. Leave upstream Rune (`packages/desktop`) untouched.
- `../opencode-solid/` ([tumenbaev/opencode-solid](https://github.com/tumenbaev/opencode-solid), `main`): browser app (`packages/app`), session rendering (`packages/session-ui`), and terminal (`packages/gui-plugins`). Make UI changes in that repository. The fork's `solid` branch is a historical archive.
- From `opencode/`, run `bun script/rebuild.ts --web` to build the UI served from `../opencode-solid/packages/app/dist`.
