# Knowledge: zenless-optimizer

Zenless Zone Zero (ZZZ) optimizer web app — fork/frankenstein of [hsr-optimizer](https://github.com/fribbels/hsr-optimizer) and [genshin-optimizer](https://github.com/frzyc/genshin-optimizer). Version 10.34.0, MIT.

## Stack

- React 19 + TypeScript (strict), **Nx 24** monorepo, **Vite 8** build
- UI: **Mantine v9** (`@mantine/*`, postcss-preset-mantine), Tabler icons, ag-grid, recharts
- State: Zustand v5; validation: zod; i18n: i18next (browser language detection)
- Extras: tesseract.js (disc scanner OCR), WebGPU solver (`packages/game-opt/solver-webgpu`) with the `app/webgpu-harness.html` parity harness and the `app/tests/playwright/webgpu-e2e.ts` script. Cypress is installed but has no test project.
- Package manager: **bun** (`bun.lock`). Never use npm/yarn.

## Layout

- `app/` — frontend app, Nx project `zzz-frontend` (Vite + React + Mantine)
- `app/src/` — shell and pages: `app/` (router, layout, nav), `page-characters/`, `page-discs/`, `page-optimize/`, `goonCorner/`
- `packages/zzz/` — ZZZ domain libs: `db`, `formula`, `formula-ui`, `solver`, `stats`, `consts`, `schema`, `assets`, `dm`, `ui`, `page-*`
- `packages/zzz/dm/src/NanokaData` — **git submodule** (datamine data)
- `packages/common/` — shared utilities (database, UI, pipeline, localization, Nx plugin)
- `packages/game-opt/` — optimizer logic (engine, formula, solver, sheet-ui)
- `packages/pando/engine/` — Pando calculation engine
- Path aliases: `@zenless-optimizer/<scope>/<name>` → `packages/<scope>/<name>/src/index.ts` (`tsconfig.base.json`)

## Commands (run via bun / npx nx)

```bash
bun run mini-ci                    # Local CI: biome format+organize-imports (write) → nx affected eslint:lint → test → typecheck
bun nx serve zzz-frontend          # Dev server on :4200
bun nx build zzz-frontend          # Build frontend
bun run test                       # nx run-many -t test (all)
npx nx run-many --target=typecheck
npx nx run-many --target=eslint:lint --max-warnings=0
npx nx run-many -t gen-file        # Regenerate generated files (needs submodule data)
bun biome ci                       # Format check only (read-only)
bun biome format --write           # Auto-format
bun run reload-dm                  # git submodule update --init
bun run update-dm                  # git submodule update --remote
```

Single package: `npx nx test <project>`, `npx nx typecheck <project>`, `npx nx eslint:lint <project>`. Some app sub-projects lack a typecheck target (e.g. `zzz-dm`) — typecheck `zzz-frontend` instead.

## Conventions

- **Formatter: Biome** — single quotes, `asNeeded` semicolons, trailing commas es5, 2-space indent, LF, 80-char width. Biome **linter is disabled**.
- **Linter: ESLint** — `@nx/typescript`, `unused-imports` (unused imports are errors), `@nx/enforce-module-boundaries`.
- **TypeScript strict** with `exactOptionalPropertyTypes`, `noImplicitReturns`, `noPropertyAccessFromIndexSignature`.
- **Tests**: `bun test` only. Specs may `import { describe, expect, it } from 'vitest'` because `bun test` aliases `vitest` to `bun:test`, and only inside the runner. Files are `*.spec.ts` / `*.test.ts`.
- Docs: `doc/architecture.md`, `doc/character-sheet-description-guide.md`, `docs/updating-for-a-new-zzz-version.md`, `docs/dev/`, `packages/pando/engine/doc/`, `packages/pando/doc/`, `packages/game-opt/doc/overview.md`.
- Full agent-conventions doc (subagents, skills, routing rules) lives in `AGENTS.md`.

## Gotchas

- `gen-file` depends on the NanokaData submodule. Run `bun run reload-dm` first if submodules are empty/not initialized.
- `zzz-frontend` build implicitly depends on `common-localization` and `zzz-localization` (`project.json`).
- `mini-ci` uses `nx affected` (only checks what changed since `master`); CI (`.github/workflows/ci.yml`) uses `nx run-many` over everything. For a full local check use `run-many`.
- Biome format check and ESLint lint are separate and both must pass. Biome ignores: data submodule dirs, `*_gen.json`, coverage, dist, `.nx/cache`, locale JSON files.
- Default base branch is `master`. Nx Cloud is disabled. `.envrc` sets up direnv with `layout node`.
