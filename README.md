# Storyloom

Local-first infinite-canvas AI storyboard and video production tool.

## Architecture

- `apps/web` — Vite + React + TypeScript + Tailwind + shadcn (Base UI) + `@xyflow/react`
- `apps/api` — Hono on Bun + Drizzle (`bun:sqlite`) + local asset storage (`~/.storyloom/`)
- `packages/shared` — Shared Zod schemas, TypeScript types, and `resolveShot` inheritance helpers
- `adapters/colab-h3` — Python Colab H3 video adapter (M3)

## Development

```bash
bun install
mise run dev
```

- Web UI: `http://127.0.0.1:5173` (proxies `/api` to API)
- API: `http://127.0.0.1:3001` (override data dir via `STORYLOOM_HOME`)

## Tasks

```bash
mise run dev        # run api:dev + web:dev (*:dev)
mise run test       # run api:test + web:test + shared:test (*:test)
mise run build      # run api:build + web:build (*:build)
mise run clean      # run api:clean + web:clean (*:clean)
mise run typecheck  # run api:typecheck + web:typecheck + shared:typecheck (*:typecheck)
```
