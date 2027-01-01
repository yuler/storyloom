# Storyloom

[English](./README.md) | 简体中文

本地优先（Local-first）的无限画布 AI 分镜与视频制作工作室。覆盖从剧本角色策划、Gemini 关键帧批量采集、节点式无限画布精修、Colab MiniMax H3 视频渲染到成片拼接导出的完整链路，支持 Web Studio、浏览器扩展与 CLI / AI Agent Skill 协同工作。

## 界面预览

![Storyloom Website Studio](./docs/shots/web-studio.png)

| 浏览器扩展（Gemini 双向同步侧边栏）                        | CLI 终端与 AI Agent Skill                       |
| ---------------------------------------------------------- | ----------------------------------------------- |
| ![Storyloom Browser Extension](./docs/shots/extension.jpg) | ![Storyloom CLI Terminal](./docs/shots/cli.png) |

## 工作原理

```mermaid
flowchart LR
  Script["1. 剧本与分镜策划\n(DeepSeek / Gemini)"]
  Ext["2. 关键帧采集\n(Gemini + 扩展打包 ZIP)"]
  Studio["3. 无限画布精修\n(Web Studio)"]
  CLI["CLI 与 Agent Skill\n(storyloom)"]
  API["4. 本地 API 与存储\n(Hono + SQLite / Turso + S3)"]
  Colab["5. Colab GPU 渲染\n(ComfyUI + MiniMax H3)"]
  Export["6. 拼接与导出\n(FFmpeg MP4 / SRT)"]

  Script --> Ext --> Studio
  Studio <--> API
  CLI <--> API
  API <--> Colab
  API --> Export
```

1. **策划**：在 Web Studio 或通过 CLI 调用 DeepSeek / Gemini 文本模型生成剧本、角色设定与分镜草稿。
2. **采集关键帧**：在 Gemini 对话中生成角色与场景关键帧，使用 Chromium 扩展一键按顺序下载原图 ZIP。
3. **画布精修**：在无限画布上编排镜头、绑定角色/场景参考图，并自动编译与清洗 MiniMax H3 提示词（`resolveShot`）。
4. **渲染与成片**：将镜头派发至 Colab GPU 会话（L4 / A100 运行 ComfyUI + MiniMax H3），渲染回传后使用 FFmpeg 本地拼接成片与字幕。

## 目录结构

```text
storyloom/
├── apps/
│   ├── web/              # Vite + React + Tailwind + React Flow 无限画布工作室
│   ├── api/              # Hono (Bun) + Drizzle (SQLite / Turso) + 本地/S3 素材存储
│   ├── extension/        # Chromium MV3 浏览器扩展，批量下载 Gemini 生成图片
│   └── cli/              # 独立编译的 `storyloom` CLI，供终端与 AI Agent 调用
├── packages/
│   ├── shared/           # 共享 Zod Schema、类型定义与 H3 提示词解析/清洗逻辑
│   └── colab/            # Colab CLI 调度器与远端 ComfyUI/MiniMax H3 Worker
├── skills/
│   └── storyloom/        # AI Agent SKILL.md 与分镜提示词编写规范
├── docs/                 # 架构设计、开发计划、Colab 实操记录与 H3 对白规范
├── stories/              # 示例剧本与分集大纲
└── storage/              # 本地 SQLite 数据库、素材与临时文件（已 git-ignore）
```

## 快速上手

### 环境要求

- **[mise](https://mise.jdx.dev/)**（推荐，自动安装项目锁定的 `bun 1.4.5`、`python 3.14.1`、`gum`），或手动安装 **Bun**（`>= 1.4`）与 **Python**（`>= 3.11`）
- **FFmpeg**（`brew install ffmpeg`），用于本地视频拼接与抽帧
- *（可选）* **Colab CLI**（`colab`）与 Google Colab 付费账号，用于真机 GPU 视频渲染
- *（可选）* **Chromium 内核浏览器**（Chrome / Arc / Brave / Edge），用于安装 Gemini 图片下载扩展

### 1. 安装依赖

```bash
mise install      # 安装锁定的 bun / python / gum 版本
mise run setup    # 或直接执行：bun install
```

### 2. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env` 按需填写密钥：

- **AI 文本模型**（`TEXT_MODEL_PROVIDER=deepseek` 或 `google`）：填写 `DEEPSEEK_API_KEY` 或 `GEMINI_API_KEY`
- **Colab H3 权重下载**：填写 `HF_TOKEN`（Hugging Face Token）
- *（可选）* 云端同步：配置 `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` 及 `S3_*` 变量（详见 `.env.example`）

### 3. 启动 Storyloom Studio

```bash
mise run dev
```

- **Web Studio**：`http://127.0.0.1:5173`（自动代理 `/api` 到本地 API）
- **本地 API**：`http://127.0.0.1:17321`（可通过 `STORYLOOM_API_PORT` 改端口、`STORYLOOM_HOME` 改数据目录）

> **无 GPU 离线体验**：开启 dry-run 模式，无需 Colab 与算力单元即可演练渲染队列：
>
> ```bash
> STORYLOOM_COLAB_DRY_RUN=1 mise run dev
> ```

### 4. 可选组件

#### 浏览器扩展（Gemini 双向同步侧边栏）

Storyloom 与 `gemini.google.com` 双向同步侧边栏：一键投喂镜头提示词与角色参考图、抓图回传至对应镜头，或按 DOM 顺序批量下载原图（`=s0`）打包为 `yyyymmdd-<chat-title>-images.zip`。

```bash
mise run extension:install   # 构建 apps/extension/dist 并复制路径到剪贴板
```

1. 打开 `chrome://extensions`，开启右上角 **开发者模式**。
2. 点击 **加载已解压的扩展程序**，按 `Cmd+Shift+G`（macOS）粘贴路径并选择目录。
3. 打开 Gemini 对话页（长对话先向上滚动加载历史消息），点击扩展图标即可下载 ZIP。

*（也可以直接运行 `mise run extension:launch` 启动预装好扩展的隔离 Chrome 配置文件。）*

#### CLI 与 AI Agent Skill

将独立二进制 `storyloom` 安装到 `~/.local/bin/storyloom`，并将 `skills/storyloom` 软链到 `~/.agents/skills/storyloom`：

```bash
mise run cli:install
storyloom health
```

## 常用命令

| 命令                         | 说明                                       |
| ---------------------------- | ------------------------------------------ |
| `mise run dev`               | 并行启动 API 与 Web Studio 开发服务        |
| `mise run test`              | 运行全部 workspace 单元测试                |
| `mise run typecheck`         | 对全部 workspace 执行类型检查              |
| `mise run build`             | 构建全部应用                               |
| `mise run cli:install`       | 编译 `storyloom` CLI 并软链 Agent Skill    |
| `mise run extension:install` | 构建浏览器扩展并复制 `dist` 路径           |
| `mise run extension:dev`     | 监听源码变更并自动重新构建扩展             |
| `mise run storage:status`    | 查看当前本地与 Turso/S3 存储驱动配置状态   |

## 进阶文档

- [Colab GPU 抢卡规律与实操记录](./docs/colab-practice.md) — L4/A100 闲高峰时段、Session 复用建议与真实耗时记录
- [MiniMax H3 对白标签与防烧录字幕规范](./docs/h3-prompting.md) — `<d>` 标签写法，保留原声对白并避免画面烧录模糊字幕
- [架构设计](./docs/design.md) 与 [开发计划](./docs/plan.md)
- [Storyloom Agent Skill](./skills/storyloom/SKILL.md)
