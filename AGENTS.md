<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## ui-sdk

Before using ui-sdk, follow the `ui-sdk` skill if installed and read `node_modules/@ui-sdk/react/docs/llms.txt`. When building a custom primitive, also find the relevant section in `node_modules/@ui-sdk/react/docs/core.md` and read `rendering.md` in the same directory.

## Design

Read [design.md](design.md) before adding or changing user-facing UI, shared styles, or theme tokens.

## Lint and formatting

Use oxlint (`pnpm lint`, `pnpm lint:fix`) and oxfmt (`pnpm format`, `pnpm format:check`). The project does not use ESLint or Prettier.

## Language

- **English:** code identifiers, source file and directory names, `package.json` scripts, database tables and columns, `AGENTS.md`, and `design.md`.
- **Spanish:** site URLs (including route directories such as `app/anecdotas/[id]`), UI copy, CLI messages, LLM prompts, comments, other project documentation, commits, and pull requests.
- Keep stored values shown in the UI in Spanish, using the [glossary](GLOSSARY.md) for story types (`principal`, `bonus`) and themes.

## GitHub

- This repository belongs to `SantiagoZarate`. Use that account for issues, pull requests, and pushes; never use `santiagoims`.
- If `gh` is active as another account, prefix commands with `GH_TOKEN=$(gh auth token --user SantiagoZarate)`.

## Local database

`pnpm db:migrate` creates or updates `.datos/local.db`, and `pnpm save-results .datos/muestra/*.json` loads the sample data. Without `TURSO_DATABASE_URL`, the app and scripts read the file directly. To test over HTTP as in production, run `pnpm db:dev` to start a Turso server on the same file, then set `TURSO_DATABASE_URL=http://127.0.0.1:8080` in `.env.local`.

## Dev server

Runs on port 3011 (`pnpm dev -p 3011`); a second instance fails because Next detects the running one.

After a branch switch, a dependency change, or a CSS edit, Turbopack's persistent cache can serve stale output — old styles in the page, or even a `ReferenceError` naming a module that no longer exists in any source file. When the served page disagrees with the sources, kill the server, `rm -rf .next`, and restart.

## Worktrees

`pnpm worktree <branch>` creates a worktree under `~/worktrees/<repo>/<branch>` with its own `.env.local`, installed dependencies, applied migrations, and SQLite database in `.datos/local.db`. By default it snapshots the main worktree's local database so the sample data is available; pass `--empty` for a migrated empty database.

The port is deterministic per branch (`3100 + sha256(branch) % 800`, probing upward if taken) and stored in `.datos/dev-port`. The script opens a Rex tab with OpenCode on the left and a shell on the right; that shell has `PORT` set, so `pnpm dev` runs on the worktree's port. The main worktree stays on 3011. Use `--no-rex` to only prepare the files.

`PORT` cannot be set in `.env` because Next starts its HTTP server before loading env files; pass it with `-p` or in the process environment.

## Subagents

Dispatch background subagents to `opencode-go/deepseek-v4.1-flash#max` (cheaper), keeping exploration, planning, and integration on the main model. While other files are being edited concurrently, give subagents file-scoped check commands (`pnpm exec oxlint <files>`) instead of repo-wide ones.
