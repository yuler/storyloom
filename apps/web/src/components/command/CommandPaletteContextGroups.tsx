import { Fragment } from "react";
import {
  BookOpen,
  ChevronRight,
  Clapperboard,
  Copy,
  Eye,
  Image,
  LayoutGrid,
  LayoutList,
  Lock,
  Map as MapIcon,
  Maximize,
  Play,
  Plus,
  Redo2,
  Scissors,
  Settings2,
  Sparkles,
  Tag,
  Undo2,
  Unlock,
  Upload,
  Wand2,
  Workflow,
} from "lucide-react";
import {
  REVIEW_STATUS_BY_KEY,
  type PalettePage,
} from "@/components/command/CommandPaletteSubpages";
import {
  CommandGroup,
  CommandItem,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { ShortcutToken } from "@/components/ui/kbd";
import type { CommandPaletteContextSnapshot } from "@/hooks/useCommandPaletteStore";
import { cn } from "@/lib/utils";

export function CommandShortcutKeys({ tokens }: { tokens: string | string[] }) {
  const list = Array.isArray(tokens) ? tokens : [tokens];
  return (
    <span className="inline-flex items-center gap-0.5">
      {list.map((token, idx) => (
        <Fragment key={`${token}-${idx}`}>
          {idx > 0 ? (
            <span className="text-[10px] text-muted-foreground/60">→</span>
          ) : null}
          <ShortcutToken token={token} />
        </Fragment>
      ))}
    </span>
  );
}

interface CommandPaletteContextGroupsProps {
  ctx: CommandPaletteContextSnapshot;
  onPushPage: (page: PalettePage) => void;
  onRunAndClose: (action: () => void) => void;
}

export function CommandPaletteContextGroups({
  ctx,
  onPushPage,
  onRunAndClose,
}: CommandPaletteContextGroupsProps) {
  const ep = ctx.episode;
  if (!ep) return null;

  const canvas = ep.view === "canvas" ? ctx.canvas : null;
  const storyboard = ep.view === "storyboard" ? ctx.storyboard : null;
  const review = ep.view === "review" ? ctx.review : null;
  const reviewStage = ep.view === "review" ? ctx.reviewStage : null;
  const currentReviewStatusMeta = review?.selectedShot
    ? REVIEW_STATUS_BY_KEY.get(review.selectedShot.reviewStatus)
    : undefined;

  return (
    <>
      <CommandGroup heading={`当前集视图 · ${ep.episodeName}`}>
        <CommandItem
          value="view-canvas"
          keywords={["canvas", "画布", "节点", "连线"]}
          onSelect={() => onRunAndClose(() => ep.switchView("canvas"))}
        >
          <Workflow className="size-4 text-muted-foreground" />
          <span>画布视图</span>
          {ep.view === "canvas" ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              当前
            </span>
          ) : null}
          <CommandShortcut>
            <CommandShortcutKeys tokens="alt+1" />
          </CommandShortcut>
        </CommandItem>

        <CommandItem
          value="view-storyboard"
          keywords={["storyboard", "分镜", "规划", "策划"]}
          onSelect={() => onRunAndClose(() => ep.switchView("storyboard"))}
        >
          <LayoutGrid className="size-4 text-muted-foreground" />
          <span>分镜规划</span>
          {ep.view === "storyboard" ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              当前
            </span>
          ) : null}
          <CommandShortcut>
            <CommandShortcutKeys tokens="alt+2" />
          </CommandShortcut>
        </CommandItem>

        <CommandItem
          value="view-review"
          keywords={["review", "polish", "审片", "剪辑", "预览"]}
          onSelect={() => onRunAndClose(() => ep.switchView("review"))}
        >
          <Eye className="size-4 text-muted-foreground" />
          <span>审片工作区</span>
          {ep.view === "review" ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              当前
            </span>
          ) : null}
          <CommandShortcut>
            <CommandShortcutKeys tokens="alt+3" />
          </CommandShortcut>
        </CommandItem>

        {ep.scenes.length > 1 ? (
          <CommandItem
            value="drill-switch-scene"
            keywords={["scene", "场次", "切换场次", "分场"]}
            onSelect={() => onPushPage({ kind: "switch-scene" })}
          >
            <Clapperboard className="size-4 text-muted-foreground" />
            <span>切换场次...</span>
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
              {ep.scenes.length} 场
            </span>
            <CommandShortcut>
              <ChevronRight className="size-3.5 opacity-60" />
            </CommandShortcut>
          </CommandItem>
        ) : null}
      </CommandGroup>

      <CommandSeparator />

      <CommandGroup
        heading={
          ep.view === "canvas"
            ? "画布操作"
            : ep.view === "storyboard"
              ? "分镜操作"
              : "审片操作"
        }
      >
        {canvas ? (
          <>
            {canvas.hasArrange ? (
              <CommandItem
                value="canvas-arrange"
                keywords={["arrange", "layout", "自动整理", "整理画布", "排布"]}
                onSelect={() => onRunAndClose(canvas.arrangeCanvas)}
              >
                <Wand2 className="size-4 text-muted-foreground" />
                <span>自动整理画布布局</span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="shift+A" />
                </CommandShortcut>
              </CommandItem>
            ) : null}

            <CommandItem
              value="canvas-fit-view"
              keywords={["fit", "zoom", "适配", "适应画布", "视口"]}
              onSelect={() => onRunAndClose(canvas.fitView)}
            >
              <Maximize className="size-4 text-muted-foreground" />
              <span>适配整张画布到视口</span>
              <CommandShortcut>
                <CommandShortcutKeys tokens="shift+1" />
              </CommandShortcut>
            </CommandItem>

            <CommandItem
              value="canvas-toggle-minimap"
              keywords={["minimap", "map", "小地图", "缩略图"]}
              onSelect={() => onRunAndClose(canvas.toggleMap)}
            >
              <MapIcon className="size-4 text-muted-foreground" />
              <span>{canvas.showMap ? "隐藏小地图" : "显示小地图"}</span>
              <CommandShortcut>
                <CommandShortcutKeys tokens="M" />
              </CommandShortcut>
            </CommandItem>

            <CommandItem
              value="canvas-toggle-lock"
              keywords={["lock", "unlock", "锁定", "解锁", "画布"]}
              onSelect={() => onRunAndClose(canvas.toggleLock)}
            >
              {canvas.locked ? (
                <Unlock className="size-4 text-muted-foreground" />
              ) : (
                <Lock className="size-4 text-muted-foreground" />
              )}
              <span>{canvas.locked ? "解锁画布拖拽" : "锁定画布拖拽"}</span>
              <CommandShortcut>
                <CommandShortcutKeys tokens="shift+L" />
              </CommandShortcut>
            </CommandItem>

            <CommandItem
              value="canvas-open-inspector"
              keywords={["inspector", "属性", "检查器", "分集设置"]}
              onSelect={() => onRunAndClose(canvas.openInspector)}
            >
              <Settings2 className="size-4 text-muted-foreground" />
              <span>打开本集属性检查器</span>
              <CommandShortcut>
                <CommandShortcutKeys tokens="I" />
              </CommandShortcut>
            </CommandItem>

            {canvas.canUndo ? (
              <CommandItem
                value="canvas-undo"
                keywords={["undo", "撤销"]}
                onSelect={() => onRunAndClose(canvas.undo)}
              >
                <Undo2 className="size-4 text-muted-foreground" />
                <span>撤销画布操作</span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="mod+Z" />
                </CommandShortcut>
              </CommandItem>
            ) : null}

            {canvas.canRedo ? (
              <CommandItem
                value="canvas-redo"
                keywords={["redo", "重做"]}
                onSelect={() => onRunAndClose(canvas.redo)}
              >
                <Redo2 className="size-4 text-muted-foreground" />
                <span>重做画布操作</span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="mod+shift+Z" />
                </CommandShortcut>
              </CommandItem>
            ) : null}
          </>
        ) : null}

        {storyboard ? (
          <>
            <CommandItem
              value="sb-add-shot"
              keywords={["new shot", "add", "新增分镜", "添加镜头"]}
              onSelect={() => onRunAndClose(storyboard.addShot)}
            >
              <Plus className="size-4 text-muted-foreground" />
              <span>新增分镜</span>
              <CommandShortcut>
                <CommandShortcutKeys tokens="N" />
              </CommandShortcut>
            </CommandItem>

            {storyboard.shotCount > 0 ? (
              <CommandItem
                value="sb-toggle-layout"
                keywords={["grid", "list", "网格", "列表", "布局"]}
                onSelect={() => onRunAndClose(storyboard.toggleLayout)}
              >
                {storyboard.listLayout ? (
                  <LayoutGrid className="size-4 text-muted-foreground" />
                ) : (
                  <LayoutList className="size-4 text-muted-foreground" />
                )}
                <span>
                  切换为{storyboard.listLayout ? "网格" : "列表"}布局
                </span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="V" />
                </CommandShortcut>
              </CommandItem>
            ) : null}

            {storyboard.canCopyRefs ? (
              <CommandItem
                value="sb-copy-refs"
                keywords={["copy", "refs", "参考图", "复制参考图"]}
                onSelect={() => onRunAndClose(storyboard.copyRefs)}
              >
                <Image className="size-4 text-muted-foreground" />
                <span>一键复制参考图</span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="C" />
                </CommandShortcut>
              </CommandItem>
            ) : null}

            {storyboard.canCopyPrompts ? (
              <CommandItem
                value="sb-copy-prompts"
                keywords={["copy", "prompt", "提示词", "分镜prompt", "gemini"]}
                onSelect={() => onRunAndClose(storyboard.copyPrompts)}
              >
                <Copy className="size-4 text-muted-foreground" />
                <span>一键复制分镜 Prompt</span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="P" />
                </CommandShortcut>
              </CommandItem>
            ) : null}

            {storyboard.canBackfill ? (
              <CommandItem
                value="sb-open-backfill"
                keywords={["backfill", "upload", "回填", "批量回填", "首帧"]}
                onSelect={() => onRunAndClose(storyboard.openBackfill)}
              >
                <Upload className="size-4 text-muted-foreground" />
                <span>打开批量回填弹窗</span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="U" />
                </CommandShortcut>
              </CommandItem>
            ) : null}
          </>
        ) : null}

        {review ? (
          <>
            {reviewStage?.canPlay ? (
              <CommandItem
                value="review-toggle-play"
                keywords={["play", "pause", "播放", "暂停"]}
                onSelect={() => onRunAndClose(reviewStage.togglePlay)}
              >
                <Play className="size-4 text-muted-foreground" />
                <span>播放 / 暂停当前镜头</span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="space" />
                </CommandShortcut>
              </CommandItem>
            ) : null}

            {review.selectedShot ? (
              <CommandItem
                value="review-change-status"
                keywords={[
                  "status",
                  "review",
                  "状态",
                  "打标",
                  "审片状态",
                  "ok",
                  "待重跑",
                  "待定",
                ]}
                onSelect={() => onPushPage({ kind: "review-status" })}
              >
                <Tag className="size-4 text-muted-foreground" />
                <span>修改当前镜头审片状态...</span>
                {currentReviewStatusMeta ? (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-medium",
                      currentReviewStatusMeta.pillClass
                    )}
                  >
                    {currentReviewStatusMeta.label}
                  </span>
                ) : null}
                <CommandShortcut>
                  <ChevronRight className="size-3.5 opacity-60" />
                </CommandShortcut>
              </CommandItem>
            ) : null}

            {reviewStage?.canCompare ? (
              <CommandItem
                value="review-toggle-compare"
                keywords={["compare", "对比", "版本对比", "双屏"]}
                onSelect={() => onRunAndClose(reviewStage.toggleCompare)}
              >
                <Sparkles className="size-4 text-muted-foreground" />
                <span>
                  {reviewStage.compareMode
                    ? "退出版本对比模式"
                    : "进入版本对比模式"}
                </span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="C" />
                </CommandShortcut>
              </CommandItem>
            ) : null}

            {review.selectedShot ? (
              <CommandItem
                value="review-enqueue-shot"
                keywords={["enqueue", "rerun", "入队", "重跑", "当前镜头"]}
                onSelect={() => onRunAndClose(review.enqueueCurrentShot)}
              >
                <Play className="size-4 text-muted-foreground" />
                <span>当前镜头加入渲染队列（{review.selectedShot.name}）</span>
                <CommandShortcut>
                  <CommandShortcutKeys tokens="R" />
                </CommandShortcut>
              </CommandItem>
            ) : null}
          </>
        ) : null}

        <CommandItem
          value="episode-open-story"
          keywords={["story", "剧情", "概要", "剧本", "大纲"]}
          onSelect={() => onRunAndClose(ep.openStory)}
        >
          <BookOpen className="size-4 text-muted-foreground" />
          <span>查看 / 编辑本集剧情概要</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens="S" />
          </CommandShortcut>
        </CommandItem>

        {ep.shotCount > 0 ? (
          <CommandItem
            value="episode-batch-enqueue"
            keywords={[
              "batch",
              "enqueue",
              "queue",
              "render",
              "批量",
              "入队",
              "渲染队列",
              "生成",
            ]}
            onSelect={() => onPushPage({ kind: "batch-enqueue" })}
          >
            <Play className="size-4 text-muted-foreground" />
            <span>批量加入渲染队列...</span>
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
              {ep.shotCount} 镜
            </span>
            <CommandShortcut>
              <CommandShortcutKeys tokens="B" />
              <ChevronRight className="size-3.5 opacity-60" />
            </CommandShortcut>
          </CommandItem>
        ) : null}

        <CommandItem
          value="episode-open-stitch"
          keywords={["stitch", "export", "拼接", "成片", "导出", "合成"]}
          onSelect={() => onRunAndClose(ep.openStitch)}
        >
          <Scissors className="size-4 text-muted-foreground" />
          <span>打开拼接成片弹窗</span>
          <CommandShortcut>
            <CommandShortcutKeys tokens="E" />
          </CommandShortcut>
        </CommandItem>
      </CommandGroup>

      <CommandSeparator />
    </>
  );
}
