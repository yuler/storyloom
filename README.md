# Storyloom

Local-first infinite-canvas AI storyboard and video production tool.

## Architecture

- `apps/web` — Vite + React + TypeScript + Tailwind + shadcn (Base UI) + `@xyflow/react`
- `apps/api` — Hono on Bun + Drizzle (`bun:sqlite`) + local asset storage (`storage/`, committed to git)
- `packages/shared` — Shared Zod schemas, TypeScript types, and `resolveShot` inheritance helpers
- `packages/colab` — Colab runner: drives the `colab` CLI to run a job (GPU fallback, events, dry-run); `remote/remote_worker.py` runs on the VM

## Development

```bash
bun install
mise run dev
```

- Web UI: `http://127.0.0.1:5173` (proxies `/api` to API)
- API: `http://127.0.0.1:3001` (override data dir via `STORYLOOM_HOME`)
- Offline queue demo (no Colab, no CU): `STORYLOOM_COLAB_DRY_RUN=1 mise run dev`
- Run a job.json directly: `bun run --cwd packages/colab colab <job.json> [--dry-run] [--gpu L4,A100] [--budget 5]`

## Tasks

```bash
mise run dev        # run api:dev + web:dev (*:dev)
mise run test       # run api:test + web:test + shared:test + colab:test (*:test)
mise run build      # run api:build + web:build (*:build)
mise run clean      # run api:clean + web:clean (*:clean)
mise run typecheck  # run api:typecheck + web:typecheck + shared:typecheck + colab:typecheck (*:typecheck)
```
