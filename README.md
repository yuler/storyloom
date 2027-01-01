# Storyloom

English | [简体中文](./README.zh.md)

Local-first infinite-canvas AI storyboard and video production studio. Go from script and characters to Gemini keyframes, node-based shot refinement, Colab MiniMax H3 video rendering, and stitched final exports—via the Web Studio, Chrome extension, or CLI / AI Agent skill.

## Preview

![Storyloom Website Studio](./docs/shots/web-studio.png)

| Browser Extension (Gemini Side Panel)                      | CLI Terminal & AI Agent Skill                   |
| ---------------------------------------------------------- | ----------------------------------------------- |
| ![Storyloom Browser Extension](./docs/shots/extension.jpg) | ![Storyloom CLI Terminal](./docs/shots/cli.png) |

## How It Works

```mermaid
flowchart LR
  Script["1. Script & Storyboard\n(DeepSeek / Gemini)"]
  Ext["2. Keyframes\n(Gemini + Extension ZIP)"]
  Studio["3. Infinite Canvas\n(Web Studio)"]
  CLI["CLI & Agent Skill\n(storyloom)"]
  API["4. Local API & Storage\n(Hono + SQLite / Turso + S3)"]
  Colab["5. Colab GPU Render\n(ComfyUI + MiniMax H3)"]
  Export["6. Stitch & Export\n(FFmpeg MP4 / SRT)"]

  Script --> Ext --> Studio
  Studio <--> API
  CLI <--> API
  API <--> Colab
  API --> Export
```

1. **Plan**: Draft scripts, characters, and storyboards in Web Studio or via CLI (backed by DeepSeek or Gemini text models).
2. **Collect Keyframes**: Generate character/scene keyframes in Gemini and batch-download full-resolution numbered ZIPs with the Chromium extension.
3. **Refine on Canvas**: Arrange shots on the infinite canvas, link character/asset references, and resolve H3 prompts (`resolveShot`).
4. **Render & Stitch**: Dispatch shots to a Colab GPU session (L4 / A100 running ComfyUI + MiniMax H3), then stitch clips and subtitles locally with FFmpeg.

## Directory Structure

```text
storyloom/
├── apps/
│   ├── web/              # Vite + React + Tailwind + React Flow infinite-canvas Studio
│   ├── api/              # Hono on Bun + Drizzle (SQLite / Turso) + local/S3 asset storage
│   ├── extension/        # Chromium MV3 extension for batch-downloading Gemini chat images
│   └── cli/              # Standalone `storyloom` CLI for terminal & AI Agent automation
├── packages/
│   ├── shared/           # Shared Zod schemas, types, and H3 prompt/inheritance resolvers
│   └── colab/            # Colab CLI runner + remote ComfyUI/MiniMax H3 worker script
├── skills/
│   └── storyloom/        # Agent SKILL.md and prompt-authoring references
├── docs/                 # Architecture design, roadmap, Colab logs, and H3 prompting guide
├── stories/              # Example story scripts and episode outlines
└── storage/              # Local SQLite DB, assets, and temp files (git-ignored)
```

## Quickstart

### Prerequisites

- **[mise](https://mise.jdx.dev/)** (recommended; automatically installs `bun 1.4.5`, `python 3.14.1`, and `gum`), or install **Bun** (`>= 1.4`) and **Python** (`>= 3.11`) manually
- **FFmpeg** (`brew install ffmpeg`) for local video stitching and frame extraction
- *(Optional)* **Colab CLI** (`colab`) + Google Colab Pro/Pay-As-You-Go account for real GPU rendering
- *(Optional)* **Chromium-based browser** (Chrome / Arc / Brave / Edge) for the Gemini image downloader extension

### 1. Install Dependencies

```bash
mise install      # install pinned bun / python / gum versions
mise run setup    # or: bun install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` and fill in the keys you need:

- **AI text model** (`TEXT_MODEL_PROVIDER=deepseek` or `google`): set `DEEPSEEK_API_KEY` or `GEMINI_API_KEY`
- **Colab H3 weights**: set `HF_TOKEN` (Hugging Face token)
- *(Optional)* Cloud sync: configure `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` and `S3_*` variables (see `.env.example`)

### 3. Start Storyloom Studio

```bash
mise run dev
```

- **Web Studio**: `http://127.0.0.1:5173` (proxies `/api` to the local API)
- **Local API**: `http://127.0.0.1:17321` (override via `STORYLOOM_API_PORT`, data dir via `STORYLOOM_HOME`)

> **No GPU / Offline Demo**: Run with dry-run mode to test the render queue without Colab or compute units:
>
> ```bash
> STORYLOOM_COLAB_DRY_RUN=1 mise run dev
> ```

### 4. Optional Components

#### Browser Extension (Gemini Side Panel)

Bidirectional Storyloom ↔ Gemini side panel: send shot prompts and reference images to `gemini.google.com`, pull generated keyframes back into Storyloom, or batch-download all images at full resolution (`=s0`) into `yyyymmdd-<chat-title>-images.zip`.

```bash
mise run extension:install   # build apps/extension/dist and copy path to clipboard
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked**, press `Cmd+Shift+G` (macOS), paste the copied path, and select the folder.
3. Open a Gemini chat (scroll up first on long chats so history loads) and click the extension icon.

*(Or run `mise run extension:launch` to open an isolated Chrome profile with the extension pre-loaded.)*

#### CLI & AI Agent Skill

Install the standalone `storyloom` binary to `~/.local/bin/storyloom` and symlink `skills/storyloom` into `~/.agents/skills/storyloom`:

```bash
mise run cli:install
storyloom health
```

## Common Tasks

| Command                      | Description                                             |
| ---------------------------- | ------------------------------------------------------- |
| `mise run dev`               | Start API and Web Studio dev servers in parallel        |
| `mise run test`              | Run all workspace unit tests                            |
| `mise run typecheck`         | Typecheck all workspaces                                |
| `mise run build`             | Build all apps                                          |
| `mise run cli:install`       | Compile `storyloom` CLI and link Agent Skill            |
| `mise run extension:install` | Build browser extension and copy `dist` path            |
| `mise run extension:dev`     | Watch and rebuild browser extension on changes          |
| `mise run storage:status`    | Inspect active local vs Turso/S3 storage configuration  |

## Guides & Docs

- [Colab GPU Allocation & Practice Logs](./docs/colab-practice.md) — L4/A100 peak hours, session reuse, and real render timings
- [MiniMax H3 Dialogue & Subtitle Rules](./docs/h3-prompting.md) — `<d>` tag formatting to keep native speech without burned-in captions
- [Architecture Design](./docs/design.md) & [Roadmap](./docs/plan.md)
- [Storyloom Agent Skill](./skills/storyloom/SKILL.md)
