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
- `storyloom generation purge-discarded`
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
storyloom character create --name "林晓" --project <projectId>
storyloom project cast add <projectId> <characterId>
storyloom project cast remove <projectId> <characterId>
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

## Storyboard & Prompt Authoring Guidelines

When drafting, rewriting, or editing storyboards/shots directly (instead of calling `episode storyboard generate`), follow the same rules used by Storyloom's built-in AI storyboard generator (`apps/api/src/lib/deepseekStoryboard.ts`) so MiniMax H3 video + audio and Gemini keyframes stay stable and well-paced:

### 1. Shot Duration, Pacing & Chained Long Takes (`durationSec`, `continueFromPrev`)

- Every shot MUST be **3–10 seconds** (never exceed 10s; H3 single-pass sweet spot is ≤10s, and `steps` stays at the Turbo LoRA sweet spot: `8` for `i2v`/`t2v`, `4` for `ref2va`).
- **Vary durations by rhythm & protect spoken dialogue**:
  - **3–5s**: **silent** quick reactions, visual gags, cutaways, transitions, single small actions.
  - **5–10s (spoken dialogue floor)**: Any shot with spoken dialogue MUST be **≥ 5s** (`≥ 124 frames`), floored by `ceil(spokenChars / 3.5 + 1.2s breathing room)` (capped at `10s / 243 frames`), and aligned upward to H3's `17k + 5` frame grid so durations never silently shrink.
- **Chained Long Takes (16–30s continuous takes via `continueFromPrev: true`)**:
  - For episodes ≥ 90s (or when the script requests a long take), plan 1 core/climax beat as **2–3 consecutive 8–10s sub-shots**: Segment 1 has `continueFromPrev: false` with a `last` handoff keyframe; Segments 2–3 have `continueFromPrev: true` reusing the previous segment's `last` frame as their `first` frame (or extracted from the rendered video via `storyloom shot extract-last-frame <shotId>`).
  - During `episode stitch`, default transition is hard cut (`none`), and any `continueFromPrev` boundary ALWAYS forces a 0s hard cut with 1-frame handoff deduplication.
- If the user's script already marks explicit per-shot durations, preserve them (splitting into chained sub-shots if > 10s).

### 2. Mode Strategy (`mode`: `i2v` vs `ref2va`)

- **`i2v` (default for dialogue & complex shots)**: Always prefer `i2v` for shots with Chinese spoken dialogue (a clean first keyframe anchors framing and strongly reduces H3 auto-burning subtitles), openings/transitions, scene establishment, complex multi-character framing, precise props/screens, and empty scene shots.
- **`ref2va` (character-ref direct video, `imagePrompt: ""`, `keyframes: []`)**: Best for **silent** 1–2 character medium/close-up reaction or physical acting shots (never empty scenes).

### 3. Multi-Keyframe Strategy (`keyframes`: `first` / `middle` / `last`)

For `i2v` shots, target **rich** keyframing (~60%–75% of `i2v` shots using 2–3 keyframes) to anchor H3 motion:
- **3 keyframes (`first` + `middle` with `position: 40–60` + `last`)**: Use on ≥ 6s shots with 2+ sequential actions, comedic/plot turns, or climax beats (at least ~20%–30% of shots when an episode has ≥ 6 `i2v` shots).
- **2 keyframes (`first` + `last`)**: Default for clear movement, expression/emotion shifts, prop state changes, push/pull framing changes, or precise landing poses (~40%–50%).
- **1 keyframe (`first` only)**: Keep for 3–4s short shots, static atmosphere, single subtle action, or simple empty scenes (~25%–40%).
- Keep `imagePrompt` identical to the `first` keyframe prompt, and order `keyframes` as `first` -> `middle` -> `last`.

**Keyframe prompt rules (Gemini static stills)**:
- Write as a full-bleed, borderless animated/film still frame (matching the project's aspect ratio, e.g., 16:9 or 9:16).
- First frame MUST specify: (1) shot size, camera angle, and foreground/midground/background depth; (2) full environment & lighting mood; (3) characters caught mid-action with natural poses/framing (rule-of-thirds, room for motion/eyelines) and exact hair/outfit/accessories from character sheets.
- Middle / last frames MUST explicitly inherit the same scene, lighting, and character appearance from the first frame, describing only the evolved framing, positions, poses, expressions, and prop states at that beat.
- Never include camera motion, audio/dialogue, or any on-screen text, labels, arrows, color swatches, or watermarks.

### 4. Video Prompt & Audio Rules (`videoPrompt` for MiniMax H3)

- **Motion**: For `i2v`, pick up immediately from the first frame with camera movement, continuous character actions, and expression shifts that smoothly bridge `first -> middle -> last` without contradicting the ending frame. For `ref2va`, establish setting, time of day, shot size, and positions first.
- **No lighting/color-temp words**: Never write lighting or color-temperature terms in `videoPrompt` (e.g., `冷蓝环境光`, `屏幕冷光`, `冷光`, `暖黄灯光`, `自然光`, `晨光`). State time of day (`白天`/`夜晚`/`清晨`) only; keep lighting strictly in `imagePrompt`.
- **Every shot needs concrete audio, not forced dialogue**:
  - **Strict literalism & anti-bleed rules (critical for H3)**: H3 literalizes Chinese metaphors into unwanted background SFX and reads onomatopoeia / long voice descriptions into the speech track.
    - **Ban similes/metaphors**: Never write `像…一样`, `仿佛`, `宛如`, `像泄了气的皮球`, `像弹簧一样`. Replace with camera-visible body amplitude, speed, and facial expressions (e.g., `双肩垮下、软塌塌滑靠在椅背上`, `双脚猛蹬地面瞬间弹身站起`).
    - **Ban Chinese onomatopoeia**: Never write `哗啦`, `砰`, `啪`, `咔嚓`, `扑腾`, `吱呀`, `嗡嗡`, `滋啦`. Describe objective physical motion in the visual clause and objective sound sources at the end (e.g., `转椅被撞得向后急速滑出` + `伴随转椅滚轮快速滑动摩擦声与急促脚步声`).
    - **Ban abstract inner-state narration**: Never write `充满生无可恋`, `心如死灰`; use visible expression/gaze instead (`眼神发直`).
    - **Do NOT inline fixed voice profiles in `videoPrompt`**: `resolveShot` automatically injects each character's `voiceProfile` into `overall_soundscape` (`Speaker voice profiles:`). In `videoPrompt`, only write speaker name, consistent speaker ID `(S1)`/`(S2)`/`(S3)`, and per-shot delivery tone/emotion (`有气无力地问`, `情绪崩溃地大喊`).
    - **Zoned sentence order**: Follow **① pure visual camera/motion → ② `Speaker (S1) + brief delivery tone: <d>[Chinese] ...</d>` → ③ trailing objective physical foley** (for multi-turn dialogue in one shot, alternate visual beat + dialogue, and place physical foley at the end).
    - **Bad → Good**:
      - Bad: `小林像弹簧一样弹起，转椅被撞得哗啦滑开，偏清亮高亢的青年男声大喊：<d>[Chinese] 把你网线拔了！</d> 伴随脚步扑腾声。`
      - Good: `全景镜头中，小林双脚猛蹬地面瞬间弹身站起，身后转椅被撞得向后急速滑出。小林 (S1) 情绪崩溃地大喊：<d>[Chinese] 把你网线拔了！</d> 伴随转椅滚轮快速滑动摩擦声与急促脚步声。`
  - **Spoken dialogue**: Wrap the exact spoken line in `<d>[Chinese] ...</d>` — **NEVER wrap dialogue in quotes** (`“”`, `「」`, `""`), because H3 draws quoted text onto the video (quotes are only for real visible signs/labels). Never use vague placeholders like `张嘴说话` or `聊了几句`.
    - Example: `小林 (S1) 情绪崩溃地大喊：<d>[Chinese] 我这周就改了三个错别字，你给我写成重构底层架构？！</d>`
  - **Line length**: Match `durationSec` at **~3–3.5 Chinese characters per second + 1.2s breathing room** (spoken shots ≥ 5s), plus concrete trailing foley/ambient sounds (keyboard clicks, chair creak, notification chime, etc.).
  - **Silent shots (no dialogue)**: Pure visual action + objective ambient/physical sound effects only (e.g., `室内安静，只有键盘敲击声和空调低鸣。`). Never write negative directives (`无对白`, `无背景音`), subtitle-trigger words (`讲解`, `解说`, `口播`, `旁白`), or spoken onomatopoeia for physical gestures.
- **No subtitle/watermark mentions**: Never mention subtitles, captions, watermarks, or prohibitions like `不要字幕`. Avoid abstract four-character idioms next to phone/screen descriptions (which can trigger floating text bubbles).

### 5. Subtitles (`subtitle`) & Project Assets (`projectAssetIds`)

- `subtitle` MUST match the exact text inside `<d>` tags (`""` for silent shots; never prefix with `角色名：`).
- For 6–10s shots with multiple lines or pauses, use shot-relative timestamps: `[0.2-3.6] 第一句\n[4.0-8.4] 第二句` (within `0~durationSec`).
- Reuse existing project assets (`scene` / `prop` / `element`) via `projectAssetIds` before creating new ones; only create assets for recurring or visually critical scenes/props.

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
| `project`       | `list`, `get`, `create`, `update`, `delete`                                                                  |
| `project-asset` | `list`, `get`, `create`, `update`, `delete`, `image upload/set-default/delete`                               |
| `episode`       | `get`, `create`, `update`, `delete`, `sync-canvas`, `stitch`, `export-bundle`, `import-bundle`               |
| `episode *`     | `canvas get\|set`, `storyboard get\|set\|generate\|extract-assets`, `subtitles generate`                     |
| `shot`          | `list`, `create`, `update`, `accept-version`, `refine`, `extract-last-frame`, `delete`                       |
| `character`     | `list`, `get`, `create`, `update`, `reorder`, `delete`, `generate-prompts`                                   |
| `character *`   | `prompt set`, `image add\|update\|delete`, `outfit add\|update\|delete\|generate-prompt`                     |
| `asset`         | `upload`, `get`, `download`                                                                                  |
| `queue`         | `status`, `sync`, `balance`, `enqueue`, `start`, `stop`, `remove-task`, `clear-finished`                     |
| `session`       | `start`, `extend`, `auto-stop`, `stop`, `stop-external`                                                      |
| `generation`    | `list`, `update`, `purge-discarded`                                                                          |

Run `storyloom <command> --help` for exact flags on any subcommand.
