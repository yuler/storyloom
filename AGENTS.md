# AGENTS.md

Guidelines for coding agents working in this repository.

## Rules

### Git

- **Commit only on request**: Do not commit or push unless the user explicitly asks.
- **Commit title format**: `emoji [scope] The main change` — example: `✨ [web] Add shot node inspector`.
- **No agent trailers**: Do not add agent trailers to commits (`Made-with:`, `Co-Authored-By:`, etc.). Add a message body only when it provides real context.

### Code & Architecture

- **Simplicity first**: Keep design and implementation as simple as possible. Avoid speculative over-engineering (no turbo, no unnecessary global state libraries — use React Flow store + TanStack Query).
- **File size limit**: Keep each agent-authored file under 5,000 tokens (bytes ÷ 4). Lockfiles and generated code sit outside this limit. Split files by responsibility if they grow near the limit.
- **Design reference**: Architectural decisions live in `docs/design.md` and milestones in `docs/plan.md`. Follow confirmed decisions; ask the user when something is not covered.

### Agent Behavior & Formatting

- **Clarify before assuming**: If something is unclear, ask questions.
- **Table alignment**: Markdown tables must be auto-aligned (pad columns so pipes line up).

### Operating Storyloom via CLI

- **Use `storyloom` CLI**: When asked to read, edit, or sync Storyloom data (projects, episodes, characters, storyboards, shots, canvas, assets, render queue, or video stitching), use the `storyloom` CLI instead of mutating `storage/db.sqlite` directly. Run `mise run cli:install` if `storyloom` is not in `PATH`, and check `storyloom health` first.
- **Skill reference**: See `skills/storyloom/SKILL.md` for workflows and command reference, and `skills/storyloom/references/prompt-authoring.md` for storyboard/prompt authoring rules. Output is JSON automatically in non-TTY shells.
- **Keep prompt authoring skill in sync**: When changing H3 prompt compilation/sanitization, Gemini keyframe rules, or chained long-take rules (`packages/shared/src/h3Sanitize.ts`, `packages/shared/src/resolve.ts`, `apps/api/src/lib/deepseekStoryboard.ts`, `apps/api/src/lib/shotRefine.ts`, `apps/api/src/lib/h3VideoRules.ts`), update `skills/storyloom/references/prompt-authoring.md` accordingly.
- **Confirm irreversible operations**: Never pass `--yes` / `-y` to destructive or overwrite commands (`delete`, `canvas set`, `storyboard set/generate` over existing drafts, `generate-prompts` over existing prompts, `session stop*`) without first showing the affected data (you can run the command once without `--yes` to get the exit code `3` summary) and getting explicit user confirmation.
