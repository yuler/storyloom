# TODO.md

- [ ] 分镜脚本那里再加一个 google flow 的提示词, 可以复制关键帧和提示词去 Flow 那边生成对应的镜头在回传回来
- [ ] 在批量生成剧集关键帧的图片之前, 剧集里面除了任务的定妆照之外, 应该还需要添加一下关键的道具, 场景这些基础的素材, 这样去生成关键帧的图片的时候就不会那么容易错误
- [ ] 有的分镜提示词, gemini 不能多个一起出, 老是提示 涉及第三方内容提供商的权益问题, 这个看看是不是到 extension 里面方便自动有一张图片一张图片的生成
- [ ] 画板接入 Agent Chat 方便直接修改, 镜头等等参数
- [ ] 之前有个语速规则校验的， 现在感觉使用之后语速有点慢了


## 优化 Backlog（2026-12-27 审计）

> 格式：`[模块][工作量 S/M/L]` 描述 — 涉及文件。性能项未实测，标注「待验证」。

### P0 — 高风险 / 低成本

- [x] `[docs][S]` 修正文档偏差：删除已不存在的 `episode sync-canvas`、`character outfit *`；默认端口 3001 → 17321；命令表补 `project cast`、`storage status|push|pull`、`character prompt set`；写明「不带 `--yes` 跑一次拿 exit 3 摘要」的用法 — `skills/storyloom/SKILL.md:8,39,95-96,195`、`AGENTS.md`、`README.md:21`、`docs/design.md`（Q22）、`scripts/finish-when-done.ts`
- [x] `[web][S]` 画布 Backspace/Delete 删除 shot 节点前弹确认框（目前直接删 DB shot + 生成记录，「清空画布」却有确认）— `apps/web/src/components/canvas/StoryCanvas.tsx:441`、`hooks/useEpisodeCanvas.ts:357-361`
- [x] `[web][S]` 画布保存失败对用户可见：toast + 重试 + `beforeunload` 提醒，保存状态徽标更醒目（目前只 `console.error`）— `hooks/useEpisodeCanvas.ts:204-207,565`、`StoryCanvas.tsx:341-346`
- [x] `[extension][S]` 修 `attachFilesViaPaste` 恒真判断（`dt.files.length === files.length`），改为检测 Gemini 附件缩略图 DOM 是否出现，失败再走 file-input / drop 兜底 — `apps/extension/src/lib/injector.ts:109-128`
- [x] `[extension][S]` 回填部分失败时，已成功的槽位移出队列并触发 `onEpisodeMutated`，避免重试重复上传 — `apps/extension/src/lib/patchPanel.ts:670-733`

### P1 — 结构与体验主线

- [x] `[web][L]` 拆分 App.tsx（61KB 上帝组件，19 个 state/query、30 处 invalidate、Sidebar ~30 个 prop）：改 React Router 嵌套路由 + layout `<Outlet/>`，去掉 pathname 正则判断；handler 下沉为 `useProjectActions` / `useEpisodeActions`。**这是「画板接入 Agent Chat」的前置条件** — `apps/web/src/App.tsx:98-151,1118-1172,1653-1687`
- [x] `[web][M]` 统一快捷键层：一个 `useHotkeys`，带作用域（canvas/review/dialog）和统一的输入框/弹窗屏蔽规则（目前 7 处各自 `addEventListener('keydown')`，App 的 Esc 不检查 dialog）；加 `?` 快捷键帮助 — `App.tsx:1084`、`QueuePanel.tsx:157`、`PolishWorkspace.tsx:189`、`PolishStage.tsx:186`、`BatchEnqueueButton.tsx:33`、`ProjectSwitcher.tsx:48`、`CharacterImagePreviewDialog.tsx:43`
- [x] `[web][M]` 顶部统一 Tab「画布 | 分镜 | 审片」（design.md Q33）；选中节点写入 URL `?node=`，去掉跨视图跳转的 `setTimeout(50)` 竞态 — `App.tsx:175-179,1259-1269`
- [x] `[web][M]` 补齐 loading / error / empty：项目、剧集查询失败给错误页 + 重试（目前 `isError` 只在 usage 里用）；空画布给引导卡片（生成分镜 / 拖入角色 / 导入 bundle）— `StoryCanvas.tsx`、`App.tsx`
- [x] `[cli][M]` 面向 agent 改进：destructive 命令加 `--dry-run`（复用 confirm 摘要，exit 0）；布尔参数统一 `--x/--no-x`（`shot create` vs `shot update` 不一致）；列表参数统一格式（`character reorder` 逗号 vs `shot reorder` 变长）；输入文件统一 `-f/--file`；`queue remove-task` 加确认；URL 路径 `encodeURIComponent`；补 `episode list` — `apps/cli/src/commands/shot.ts:76-78,124-126`、`character.ts`、`queue.ts:100`、`project.ts:56,75`、`confirm.ts`、`client.ts`
- [x] `[extension][M]` Gemini 选择器集中到 `geminiSelectors.ts`，侧栏启动时做选择器健康检查并显示告警 — `apps/extension/src/lib/extractor.ts:9-53`、`injector.ts:3-16`
- [x] `[repo][S]` 删除无人维护的 `pnpm-lock.yaml`，根 `package.json` 声明 `"packageManager": "bun@..."`

### P2 — 增强与清理

- [x] `[web][L]` 画布层 undo/redo（只管拖动、连线、布局，nodes/edges 快照栈，⌘Z / ⌘⇧Z）；删除已有确认框兜底
- [x] `[web][M]` SSE 精准失效：按 shotId/episodeId `setQueryData`，不再整体 invalidate `["episode"]`；本地 dirty 时合并远端变更，避免覆盖后台生成结果 — `hooks/useQueue.ts:50-88`、`useEpisodeCanvas.ts:147-180`
- [x] `[shared][M]` Extension / CLI 改用 `@storyloom/shared` 类型与 zod schema，删除 `apps/extension/src/lib/types.ts` 重复定义；抽一份公用 fetch client + 错误解析 — `apps/cli/src/client.ts`、`apps/extension/src/lib/storyloom.ts`
- [x] `[extension][L]` 自动逐张出图循环（对应上面 Gemini 批量被拒）：注入 → 自动发送 → MutationObserver 等出图 → 持久化 baseline（存 `chrome.storage`）抓取 → 回填；订阅 `/api/events` SSE 自动刷新侧栏
- [x] `[test][M]` 补测试：CLI 加 queue / session / character / project-asset / stitch 用例（沿用 `createApp` 进程内集成测试）；extension 用 happy-dom 测 injector 与 patchPanel 流程
- [x] `[repo][M]` 拆分超过 20KB（5k token）的文件：web `StoryboardPlanner.tsx` 47KB、`QueuePanel.tsx` 30KB、`StoryboardFormSidebar.tsx` 25KB、`Sidebar.tsx` 24KB、`StoryboardShotCard.tsx` 23KB、`CharacterProfileCard.tsx` 23KB、`EpisodeStitchDialog.tsx` 22KB、`lib/api.ts` 21KB、`ShotInspector.tsx` 20.5KB；extension `popup.ts` 38KB、`patchPanel.ts` 29KB、`popup.css` 28KB

### 性能风险（待验证，未实测）

- [x] `[web]` App.tsx 任何状态变化都会重渲整棵树（画布 + Inspector + Sidebar），拆分后用 React Profiler 验证
- [x] `[web]` SSE 事件触发整体 invalidate `["episode"]`，大剧集（几十个 shot）下可能频繁全量 refetch

### 备注

- 安全：API 无鉴权、extension `host_permissions` 含 `https://*.google.com/*`，目前仅本机使用，暂不处理。
