# Storyloom

Local-first infinite-canvas AI storyboard and video production tool.

## Architecture

- `apps/web` — Vite + React + TypeScript + Tailwind + shadcn (Base UI) + `@xyflow/react`
- `apps/api` — Hono on Bun + Drizzle (`bun:sqlite`) + local asset storage (`storage/`, git-ignored)
- `apps/extension` — Chromium MV3 browser extension for batch-downloading model-generated images from Gemini chats as a numbered ZIP archive
- `packages/shared` — Shared Zod schemas, TypeScript types, and `resolveShot` inheritance helpers
- `packages/colab` — Colab runner: drives the `colab` CLI to run a job (GPU fallback, events, dry-run); `remote/remote_worker.py` runs on the VM

## Development

```bash
bun install
mise run dev
```

- Web UI: `http://127.0.0.1:5173` (proxies `/api` to API)
- API: `http://127.0.0.1:17321` (override port via `STORYLOOM_API_PORT`, data dir via `STORYLOOM_HOME`)
- Offline queue demo (no Colab, no CU): `STORYLOOM_COLAB_DRY_RUN=1 mise run dev`
- Run a job.json directly: `bun run --cwd packages/colab colab <job.json> [--dry-run] [--gpu L4,A100] [--budget 20]`

## Colab GPU allocation

Creating a Session allocates a Colab GPU, then pre-warms ComfyUI and the default `fl2va` weights. MiniMax H3 needs L4 or A100 (T4 is blocked). Paid Colab still does not guarantee either card; failed `colab new` attempts return `503` and do not consume CU. Storyloom keeps retrying until a card is allocated or you stop the Session.

Wait time is mostly about time of day (Beijing time):

| GPU      | Off-peak                         | Peak                                         |
| -------- | -------------------------------- | -------------------------------------------- |
| **L4**   | seconds to a few minutes         | tens of minutes, sometimes `503` all evening |
| **A100** | occasionally a few to 15 minutes | often unavailable for hours                  |

Better windows for L4: **05:00–09:00**, then **09:00–12:00**. **17:00–21:00** is the hardest stretch. Weekends, especially Saturday, are a bit easier. A100 stays scarce at every hour; treat it as a lucky extra. Overnight **00:00–05:00** is less empty than it looks.

Practical defaults: if you need a card quickly, pick **L4 only** or **L4 ⇄ A100** in the queue panel (the UI default is **A100 ⇄ L4**). After a Session is ready, batch the day’s shots on that machine; idle timeout is 30 minutes, and reallocating later is usually slower than keeping the session.

Hands-on timings from real Colab runs are in [`docs/colab-practice.md`](./docs/colab-practice.md).

## MiniMax H3 dialogue and burned-in subtitles

H3 generates picture and native speech together. Keep the voice, and keep captions out of the frame. There is no ComfyUI subtitle switch: the current workflow uses `BasicGuider` at `cfg=1`, so the positive prompt is the only control. Ban lists such as `no subtitles` add those concepts to the prompt, so Storyloom leaves them out.

H3 treats quotation marks as **on-screen text**. A line such as `大声问道：“啥？不是早就确定小棉袄了吗？”` often gets painted across the bottom of the shot. Those model-drawn characters are blurry at `960×544` and cannot be used as the finished caption.

Write spoken lines with H3 dialogue tags. Put the speaker, action, and tone outside the tag:

```text
原野 (S1) 从困惑转为惊讶，大声问：<d>[Chinese] 啥？不是早就确定小棉袄了吗，咋突然变卦了？</d>
```

| Write this                                      | H3 reads it as                          |
| ----------------------------------------------- | --------------------------------------- |
| `<d>[Chinese] 原话</d>`                         | spoken dialogue                         |
| `“原话”` / `"原话"` / long `「原话」`           | visible text in the picture             |
| short labels such as `「口福居」` on a sign     | on-screen wording, only if it is a sign |

Rules that keep a take usable:

- Put the exact spoken words in `<d>[Chinese] ...</d>`. Do not wrap dialogue in quotes.
- Give each speaking voice a stable ID such as `(S1)`.
- Use quotes only for text that should actually appear in the scene, such as a shop sign.
- Keep finished captions in the shot `subtitle` field. Stitch / export can burn or export SRT later.
- `resolveShot` rewrites leftover quoted dialogue into `<d>` tags, adds a speaker ID when missing, and wraps the shot in H3's official `integrated_multimodal_description` / `overall_soundscape` / `non_diegetic_music` fields. i2v shots also get the first-frame alignment line.
- After changing a dialogue prompt, regenerate that shot. Older mp4s keep any burned-in text.

## Browser Extension (Gemini Image Downloader)

`apps/extension` is a lightweight Chromium MV3 extension (`TypeScript` + `bun build` + `fflate`) that downloads all model-generated images from a `gemini.google.com` chat in DOM order, numbered `01.<ext>`, `02.<ext>`, … inside `yyyymmdd-<chat-title>-images.zip`.

- Automatically upgrades `googleusercontent.com` image URLs to full resolution (`=s0`), falling back to the original `src` if needed.
- Excludes user-uploaded reference images, avatars, and UI icons; skips failed downloads while preserving original sequence numbers.

```bash
mise run extension:install  # build apps/extension/dist and copy its path to clipboard
mise run extension:launch   # launch an isolated Chrome profile with the extension pre-loaded
mise run extension:dev      # watch src/ and public/ and rebuild dist/ automatically
mise run extension:test     # run extension unit tests
```

To load in your main Chromium browser (Chrome / Arc / Brave / Edge):

1. Run `mise run extension:install` (copies `apps/extension/dist` to clipboard).
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, press `Cmd+Shift+G`, paste the path, and select the folder.
3. Open a Gemini chat page (scroll up first for long chats so history is loaded) and click the extension icon to download the ZIP.

## Tasks

```bash
mise run dev                # run api:dev + web:dev
mise run test               # run all workspace tests (*:test)
mise run build              # build all apps (*:build)
mise run clean              # clean all build artifacts (*:clean)
mise run typecheck          # typecheck all workspaces (*:typecheck)
mise run extension:dev      # watch & rebuild browser extension
mise run extension:install  # build extension & copy dist path for Load unpacked
mise run extension:launch   # launch isolated Chrome profile with extension loaded
```
