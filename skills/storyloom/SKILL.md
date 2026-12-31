---
name: storyloom
description: Operate Storyloom projects, episodes, characters, storyboards, shots, canvas, and Colab render queue via the `storyloom` CLI. Use when the user wants an AI Agent to read, write, edit, or sync scripts/storyboards/shots in Storyloom, manage characters or assets, or control rendering and video stitching.
---

# Storyloom CLI

Use the `storyloom` CLI to inspect and modify Storyloom data through the local Storyloom API (`http://127.0.0.1:17321` by default, overridable via `STORYLOOM_API_URL`, `STORYLOOM_API_PORT`, or `--api-url`).

When stdout is non-TTY (such as an AI Agent shell), `storyloom` automatically outputs structured JSON. Pass `--json` to force JSON in a TTY.

## Prerequisite Check

Before running operations, verify the local API is reachable:

```bash
storyloom health
```

If `storyloom` is not found in `PATH`, install it from the Storyloom repo with `mise run cli:install`. If the API is unreachable (exit code 2), ask the user to start it (`mise run api:dev` or `mise run dev`).

## Safety Rule: Irreversible Operations

The CLI refuses destructive or overwrite operations in non-interactive mode (exit code `3`, `CONFIRMATION_REQUIRED`) unless `--yes` (`-y`) is explicitly passed.

**HARD RULE for AI Agents:**
- **NEVER** pass `--yes` / `-y` on your own initiative.
- Before running any irreversible command below, either inspect the affected resource (`get` / `list`) or run the command **once without `--yes`** to get the structured exit code `3` (`CONFIRMATION_REQUIRED`) summary (`action`, `target`, `summary`), show the user **what will be deleted or overwritten**, and wait for explicit user confirmation.
- Only pass `--yes` **after** the user explicitly approves.

Irreversible commands requiring user confirmation:
- `storyloom project delete <id>`
- `storyloom project-asset delete <id>`
- `storyloom project-asset image delete <projectAssetId> <imageId>`
- `storyloom episode delete <id>`
- `storyloom episode canvas set <episodeId>`
- `storyloom episode storyboard set <episodeId>` (when existing draft has shots)
- `storyloom episode storyboard generate <episodeId>` (when existing draft has shots)
- `storyloom shot delete <id>`
- `storyloom generation purge-discarded`
- `storyloom character delete <id>`
- `storyloom character generate-prompts <id>` (when prompts already exist)
- `storyloom character image delete <characterId> <imageId>`
- `storyloom session stop`
- `storyloom session stop-external <name>`

## Common Agent Workflows

### 1. Discover Projects, Episodes, and Characters

```bash
storyloom project list
storyloom character list
storyloom character create --name "林晓" --project <projectId>
storyloom project cast add <projectId> <characterId>
storyloom project cast remove <projectId> <characterId>
storyloom episode get <episodeId>
```

### 2. Edit a Script / Storyboard & Sync to Canvas

> **Important (Manual Shot Creation vs Canvas Sync):**
> - `storyloom episode storyboard set <episodeId>` (`PUT /api/episodes/:id/storyboard`) only saves storyboard metadata (`story`, `characterIds`, `projectAssetIds`, `styleHint`, etc.); it does **not** create `shots` rows or populate `canvasJson`.
> - `storyloom shot create <episodeId>` (`POST /api/shots`) inserts rows into the `shots` table, which appear in the Storyboard panel, but does **not** automatically lay out React Flow nodes/edges on the Canvas.
> - When creating shots manually via CLI/API (instead of `episode storyboard generate`), always also sync the canvas using `buildStoryboardCanvasSync` from `@storyloom/shared` and write it via `storyloom episode canvas set <episodeId>` (confirming with the user first if the canvas is non-empty), otherwise the Storyboard panel will list the shots while the Canvas appears empty.

Read the current storyboard, modify it, and pipe JSON via stdin (`-`) or `--file`:

```bash
storyloom episode storyboard get <episodeId>

# Write updated storyboard JSON via stdin (ask user before adding --yes if overwriting)
cat <<'EOF' | storyloom episode storyboard set <episodeId> -f -
{
  "story": "...",
  "durationSec": 30,
  "modeStrategy": "i2v",
  "keyframeStrategy": "balanced",
  "longTakeStrategy": "auto",
  "characterIds": ["chr_xxx"],
  "characterImageMap": {},
  "styleHint": "",
  "shots": [
    {
      "id": "sb_1",
      "order": 1,
      "title": "开场",
      "durationSec": 5,
      "mode": "i2v",
      "characterIds": ["chr_xxx"],
      "imagePrompt": "...",
      "videoPrompt": "Medium shot. 小林 (S1) asks weakly: <d>[Chinese] ...</d> SFX: ...",
      "subtitle": "..."
    }
  ],
  "updatedAt": "2026-12-22T00:00:00.000Z"
}
EOF
```

Changes made through the CLI automatically trigger live refresh in any open Storyloom Web tab via `/api/events`.

## Storyboard & Prompt Authoring (MANDATORY GATE)

**BEFORE** drafting, rewriting, or editing any `imagePrompt`, `videoPrompt`, `keyframes`, or `subtitle` — or running `storyloom episode storyboard set`, `storyloom shot create`, or `storyloom shot update` — you **MUST** read `references/prompt-authoring.md` (inside this skill directory) and complete its 6-item pre-submit checklist.

Fallback red lines (never violate even on quick single-shot edits):
1. **English description, Chinese dialogue for H3**: Everything outside `<d>` is plain English (camera, action, expression, delivery, SFX); only `<d>[Chinese] ...</d>` holds Chinese, plus the speaker's Chinese name before `(S1)`. Chinese description outside `<d>` gets read aloud by H3. No similes, onomatopoeia, inline fixed voice profiles, lighting/color-temp words, or `<action>`/`<emotion>` custom tags; never rely on backend compile-time sanitization.
2. **Positive phrasing + explicit SFX slot**: H3 runs at cfg 1 with no negative branch, so never write "no X / without X / silent / 无对白". End every `videoPrompt` with `SFX: <objective physical/ambient sounds in English>` so `resolve.ts` splits it into `overall_soundscape:` (legacy `音效：` still parses).
3. **Spoken dialogue & voiceover**: Wrap speech in `<d>[Chinese] ...</d>` (never quotes; match `subtitle` verbatim; spoken shots ≥ 5s). For on-screen character voiceover, use `The person on screen stays still with lips closed throughout. Voiceover (S1): <d>[Chinese] ...</d>` (omit the lips sentence on empty/prop shots).
4. **Gemini keyframe lock (`balanced` default)**: Same-shot `first`/`middle`/`last` frames MUST lock the exact same camera axis, perspective, and background layout — split into a new shot for angle/cut changes.
5. **Chained long takes**: Keep every shot 3–10s; for `continueFromPrev: true` segments, rely on the previous shot's `last` frame handoff (no independent first keyframe).

### 3. Edit & Polish Individual Shots

```bash
storyloom shot list <episodeId>
storyloom shot list <episodeId> --review-status needs_rerun
storyloom shot create <episodeId> --name "镜 1" --mode i2v --prompt "..." --subtitle "..."
storyloom shot update <shotId> --review-status needs_rerun --review-note "手部穿帮，改慢一点"
storyloom shot update <shotId> --prompt-file - <<< "Updated long prompt..."
storyloom shot accept-version <shotId> --generation-id <genId>
storyloom shot extract-last-frame <shotId> --action attach_next
```

### 4. Render Queue, Session, Versions, and Export

```bash
storyloom queue status
storyloom queue enqueue --episode <episodeId> --filter needs_rerun
storyloom session start --gpu A100,L4 --budget 20
storyloom generation list <episodeId>
storyloom generation update <genId> --discard --note "动作崩坏"
storyloom generation update <genId> --restore
storyloom generation purge-discarded --episode <episodeId>   # asks confirmation (or --yes after user approval)
storyloom episode stitch <episodeId> --transition none --burn-subtitles
storyloom episode export-bundle <episodeId> -o episode.zip
storyloom episode import-bundle <projectId> episode.zip
```

## Command Reference

| Domain          | Subcommands                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| `health`        | `storyloom health`                                                                                           |
| `project`       | `list`, `get`, `create`, `update`, `delete`, `cast add\|remove`                                              |
| `project-asset` | `list`, `get`, `create`, `update`, `delete`, `image upload\|set-default\|delete`                             |
| `episode`       | `list`, `get`, `create`, `update`, `delete`, `plan-scenes`, `stitch`, `export-bundle`, `import-bundle`       |
| `episode *`     | `canvas get\|set`, `storyboard get\|set\|generate\|extract-assets`, `subtitles generate`                     |
| `scene`         | `list`, `get`, `create`, `update`, `reorder`, `delete`, `generate-storyboard`                                |
| `shot`          | `list`, `create`, `update`, `reorder`, `accept-version`, `refine`, `extract-last-frame`, `delete`            |
| `character`     | `list`, `get`, `create`, `update`, `reorder`, `delete`, `generate-prompts`                                   |
| `character *`   | `prompt set`, `image add\|update\|delete`                                                                    |
| `asset`         | `upload`, `get`, `download`                                                                                  |
| `storage`       | `status`, `push`, `pull`                                                                                     |
| `queue`         | `status`, `sync`, `balance`, `enqueue`, `start`, `stop`, `remove-task`, `clear-finished`                     |
| `session`       | `start`, `extend`, `auto-stop`, `stop`, `stop-external`                                                      |
| `generation`    | `list`, `update`, `purge-discarded`                                                                          |

Run `storyloom <command> --help` for exact flags on any subcommand.
