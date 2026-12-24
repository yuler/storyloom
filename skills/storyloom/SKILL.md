---
name: storyloom
description: Operate Storyloom projects, episodes, characters, storyboards, shots, canvas, and Colab render queue via the `storyloom` CLI. Use when the user wants an AI Agent to read, write, edit, or sync scripts/storyboards/shots in Storyloom, manage characters or assets, or control rendering and video stitching.
---

# Storyloom CLI

Use the `storyloom` CLI to inspect and modify Storyloom data through the local Storyloom API (`http://127.0.0.1:3001` by default, overridable via `STORYLOOM_API_URL` or `--api-url`).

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
- Before running any irreversible command below, first inspect the affected resource (`get` / `list`), tell the user **what will be deleted or overwritten** (name, ID, item count), and wait for explicit user confirmation.
- Only pass `--yes` **after** the user explicitly approves.

Irreversible commands requiring user confirmation:
- `storyloom project delete <id>`
- `storyloom project-asset delete <id>`
- `storyloom project-asset image delete <projectAssetId> <imageId>`
- `storyloom episode delete <id>`
- `storyloom episode canvas set <episodeId>`
- `storyloom episode storyboard set <episodeId>` (when existing draft has shots)
- `storyloom episode storyboard generate <episodeId>` (when existing draft has shots)
- `storyloom episode sync-canvas <episodeId> --mode replace` (when it would delete shots that have no video and are not in the storyboard draft; shots with a video or still in the draft are kept, missing draft shots are re-inserted; the confirmation lists them)
- `storyloom shot delete <id>`
- `storyloom character delete <id>`
- `storyloom character generate-prompts <id>` (when prompts already exist)
- `storyloom character image delete <characterId> <imageId>`
- `storyloom character outfit delete <characterId> <outfitId>`
- `storyloom session stop`
- `storyloom session stop-external <name>`

## Common Agent Workflows

### 1. Discover Projects, Episodes, and Characters

```bash
storyloom project list
storyloom character list
storyloom episode get <episodeId>
```

### 2. Edit a Script / Storyboard and Sync to Canvas

Read the current storyboard, modify it, and pipe JSON via stdin (`-`) or `--file`:

```bash
storyloom episode storyboard get <episodeId>

# Write updated storyboard JSON via stdin (ask user before adding --yes if overwriting)
cat <<'EOF' | storyloom episode storyboard set <episodeId> -f -
{
  "story": "...",
  "durationSec": 30,
  "modeStrategy": "i2v",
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
      "videoPrompt": "...",
      "subtitle": "..."
    }
  ],
  "updatedAt": "2026-12-22T00:00:00.000Z"
}
EOF

# Sync storyboard shots to canvas nodes & edges (append is non-destructive; replace requires confirmation)
storyloom episode sync-canvas <episodeId> --mode append
```

Changes made through the CLI automatically trigger live refresh in any open Storyloom Web tab via `/api/events`.

### 3. Edit Individual Shots

```bash
storyloom shot list <episodeId>
storyloom shot create <episodeId> --name "镜 1" --mode i2v --prompt "..." --subtitle "..."
storyloom shot update <shotId> --prompt-file - <<< "Updated long prompt..."
```

### 4. Render Queue, Session, and Export

```bash
storyloom queue status
storyloom queue enqueue --episode <episodeId>
storyloom session start --gpu A100,L4 --budget 20
storyloom generation list <episodeId>
storyloom episode stitch <episodeId> --transition fade --burn-subtitles
storyloom episode export-bundle <episodeId> -o episode.zip
storyloom episode import-bundle <projectId> episode.zip
```

## Command Reference

| Domain          | Subcommands                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| `health`        | `storyloom health`                                                                                           |
| `project`       | `list`, `get`, `create`, `update`, `delete`                                                                  |
| `project-asset` | `list`, `get`, `create`, `update`, `delete`, `image upload/set-default/delete`                               |
| `episode`       | `get`, `create`, `update`, `delete`, `sync-canvas`, `stitch`, `export-bundle`, `import-bundle`               |
| `episode *`     | `canvas get\|set`, `storyboard get\|set\|generate\|extract-assets`, `subtitles generate`                     |
| `shot`          | `list`, `create`, `update`, `delete`                                                                         |
| `character`     | `list`, `get`, `create`, `update`, `reorder`, `delete`, `generate-prompts`                                   |
| `character *`   | `image add\|update\|delete`, `outfit add\|update\|delete\|generate-prompt`                                   |
| `asset`         | `upload`, `get`, `download`                                                                                  |
| `queue`         | `status`, `sync`, `balance`, `enqueue`, `start`, `stop`, `remove-task`, `clear-finished`                     |
| `session`       | `start`, `extend`, `auto-stop`, `stop`, `stop-external`                                                      |
| `generation`    | `list`                                                                                                       |

Run `storyloom <command> --help` for exact flags on any subcommand.
