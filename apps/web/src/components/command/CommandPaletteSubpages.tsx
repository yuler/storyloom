import type { Character, ShotReviewStatus } from "@storyloom/shared";
import {
  Check,
  Clapperboard,
  Film,
  Play,
  RotateCcw,
  User,
} from "lucide-react";
import {
  CommandGroup,
  CommandItem,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { ShortcutToken } from "@/components/ui/kbd";
import type {
  CommandPaletteEpisodeContext,
  CommandPaletteReviewContext,
} from "@/hooks/useCommandPaletteStore";
import type { ProjectWithEpisodes } from "@/lib/api";
import { cn } from "@/lib/utils";

export type PalettePage =
  | { kind: "switch-scene" }
  | { kind: "characters" }
  | { kind: "review-status" }
  | { kind: "batch-enqueue" };

export interface ReviewStatusMeta {
  status: ShotReviewStatus;
  label: string;
  keyToken: string;
  dotClass: string;
  pillClass: string;
  keywords: string[];
}

export const REVIEW_STATUS_LIST: readonly ReviewStatusMeta[] = [
  {
    status: "ok",
    label: "已通过 OK",
    keyToken: "1",
    dotClass: "bg-emerald-500",
    pillClass: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
    keywords: ["ok", "pass", "通过", "定稿", "满意"],
  },
  {
    status: "needs_rerun",
    label: "待重跑",
    keyToken: "2",
    dotClass: "bg-rose-500",
    pillClass: "bg-rose-500/12 text-rose-700 dark:text-rose-400",
    keywords: ["rerun", "needs_rerun", "重跑", "待改", "重做", "退回"],
  },
  {
    status: "pending",
    label: "待定",
    keyToken: "3",
    dotClass: "bg-amber-500",
    pillClass: "bg-amber-500/12 text-amber-700 dark:text-amber-400",
    keywords: ["pending", "待定", "暂定", "观察"],
  },
  {
    status: "unreviewed",
    label: "未审",
    keyToken: "0",
    dotClass: "bg-muted-foreground/50",
    pillClass: "bg-secondary text-muted-foreground",
    keywords: ["unreviewed", "未审", "重置", "清除状态"],
  },
];

export const REVIEW_STATUS_BY_KEY = new Map<ShotReviewStatus, ReviewStatusMeta>(
  REVIEW_STATUS_LIST.map((item) => [item.status, item])
);

export function palettePageLabel(page: PalettePage): string {
  switch (page.kind) {
    case "switch-scene":
      return "切换场次";
    case "characters":
      return "搜索角色";
    case "review-status":
      return "修改镜头审片状态";
    case "batch-enqueue":
      return "批量加入渲染队列";
  }
}

export function palettePlaceholder(page: PalettePage | null): string {
  if (!page) return "搜索项目、分集或输入命令...";
  switch (page.kind) {
    case "switch-scene":
      return "搜索并选择要切换的场次...";
    case "characters":
      return "搜索本项目角色或全局角色库...";
    case "review-status":
      return "选择当前镜头的审片状态...";
    case "batch-enqueue":
      return "选择要批量入队的镜头范围...";
  }
}

interface SwitchSceneSubpageProps {
  episode: CommandPaletteEpisodeContext;
  onRunAndClose: (action: () => void) => void;
}

export function SwitchSceneSubpage({
  episode,
  onRunAndClose,
}: SwitchSceneSubpageProps) {
  const isReview = episode.view === "review";
  return (
    <CommandGroup heading={`「${episode.episodeName}」场次 (${episode.scenes.length})`}>
      {isReview ? (
        <CommandItem
          value="scene-all"
          keywords={["all", "全部", "整集", "连播"]}
          onSelect={() => onRunAndClose(() => episode.selectScene(null))}
        >
          <Film className="size-4 text-muted-foreground" />
          <span className="flex-1 font-medium">整集连播（全部场次）</span>
          {episode.reviewSceneId === null ? (
            <Check className="size-3.5 shrink-0 text-primary" />
          ) : null}
        </CommandItem>
      ) : null}
      {episode.scenes.map((scene, index) => {
        const isCurrent = isReview
          ? episode.reviewSceneId === scene.id
          : episode.activeSceneId === scene.id;
        return (
          <CommandItem
            key={scene.id}
            value={`scene-${scene.id}-${scene.name}`}
            keywords={[scene.name, `第${index + 1}场`, `scene ${index + 1}`]}
            onSelect={() => onRunAndClose(() => episode.selectScene(scene.id))}
          >
            <Clapperboard className="size-4 text-muted-foreground" />
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
              #{index + 1}
            </span>
            <span className="flex-1 truncate font-medium">{scene.name}</span>
            {isCurrent ? (
              <Check className="size-3.5 shrink-0 text-primary" />
            ) : null}
          </CommandItem>
        );
      })}
    </CommandGroup>
  );
}

interface CharactersSubpageProps {
  activeProject: ProjectWithEpisodes | null;
  characters: Character[];
  onSelectProjectCharacter: (projectId: string, characterId: string) => void;
  onSelectGlobalCharacter: (characterId: string) => void;
  onRunAndClose: (action: () => void) => void;
}

export function CharactersSubpage({
  activeProject,
  characters,
  onSelectProjectCharacter,
  onSelectGlobalCharacter,
  onRunAndClose,
}: CharactersSubpageProps) {
  const projectCastIds = new Set(
    (activeProject?.cast ?? []).map((member) => member.characterId)
  );
  const projectCharacters = activeProject
    ? characters.filter((c) => projectCastIds.has(c.id))
    : [];
  const otherCharacters = activeProject
    ? characters.filter((c) => !projectCastIds.has(c.id))
    : characters;

  return (
    <>
      {activeProject && projectCharacters.length > 0 ? (
        <>
          <CommandGroup
            heading={`本项目角色 · ${activeProject.name} (${projectCharacters.length})`}
          >
            {projectCharacters.map((ch) => (
              <CommandItem
                key={ch.id}
                value={`project-char-${ch.id}-${ch.name}`}
                keywords={[
                  ch.name,
                  ch.description ?? "",
                  "角色",
                  "character",
                  activeProject.name,
                ]}
                onSelect={() =>
                  onRunAndClose(() =>
                    onSelectProjectCharacter(activeProject.id, ch.id)
                  )
                }
              >
                <User className="size-4 text-muted-foreground" />
                <span className="truncate font-medium">{ch.name}</span>
                {ch.description ? (
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                    {ch.description}
                  </span>
                ) : null}
                <span className="ml-auto shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                  本项目
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
          {otherCharacters.length > 0 ? <CommandSeparator /> : null}
        </>
      ) : null}

      {otherCharacters.length > 0 ? (
        <CommandGroup
          heading={`${activeProject ? "其他全局角色" : "全局角色库"} (${otherCharacters.length})`}
        >
          {otherCharacters.map((ch) => (
            <CommandItem
              key={ch.id}
              value={`global-char-${ch.id}-${ch.name}`}
              keywords={[ch.name, ch.description ?? "", "角色", "character", "全局"]}
              onSelect={() =>
                onRunAndClose(() => onSelectGlobalCharacter(ch.id))
              }
            >
              <User className="size-4 text-muted-foreground" />
              <span className="truncate font-medium">{ch.name}</span>
              {ch.description ? (
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {ch.description}
                </span>
              ) : null}
            </CommandItem>
          ))}
        </CommandGroup>
      ) : null}
    </>
  );
}

interface ReviewStatusSubpageProps {
  review: CommandPaletteReviewContext;
  onRunAndClose: (action: () => void) => void;
}

export function ReviewStatusSubpage({
  review,
  onRunAndClose,
}: ReviewStatusSubpageProps) {
  const shot = review.selectedShot;
  if (!shot) return null;

  return (
    <CommandGroup heading={`修改「${shot.name}」的审片状态`}>
      {REVIEW_STATUS_LIST.map((item) => {
        const isCurrent = shot.reviewStatus === item.status;
        return (
          <CommandItem
            key={item.status}
            value={`review-status-${item.status}`}
            keywords={[item.label, item.status, ...item.keywords]}
            onSelect={() =>
              onRunAndClose(() => review.setReviewStatus(item.status))
            }
          >
            <span
              className={cn("size-2 shrink-0 rounded-full", item.dotClass)}
            />
            <span className="flex-1">{item.label}</span>
            {isCurrent ? (
              <Check className="size-3.5 shrink-0 text-primary" />
            ) : null}
            <CommandShortcut>
              <ShortcutToken token={item.keyToken} />
            </CommandShortcut>
          </CommandItem>
        );
      })}
    </CommandGroup>
  );
}

interface BatchEnqueueSubpageProps {
  episode: CommandPaletteEpisodeContext;
  onRunAndClose: (action: () => void) => void;
}

export function BatchEnqueueSubpage({
  episode,
  onRunAndClose,
}: BatchEnqueueSubpageProps) {
  return (
    <CommandGroup heading={`批量加入渲染队列 · ${episode.episodeName}`}>
      {episode.batchEnqueueOptions.map((opt) => {
        const disabled = opt.count === 0;
        const isPrimary = opt.filter === episode.primaryBatchFilter;
        const Icon = opt.filter === "needs_rerun" ? RotateCcw : Play;
        return (
          <CommandItem
            key={opt.filter}
            value={`batch-enqueue-${opt.filter}-${opt.label}`}
            keywords={[opt.label, opt.desc, opt.filter, "入队", "渲染", "队列"]}
            disabled={disabled}
            onSelect={() =>
              onRunAndClose(() => episode.enqueueBatch(opt.filter))
            }
          >
            <Icon className="size-4 text-muted-foreground" />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-center gap-1.5">
                <span className="font-medium">{opt.label}</span>
                {isPrimary && !disabled ? (
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    推荐
                  </span>
                ) : null}
              </div>
              <span className="truncate text-[11px] text-muted-foreground">
                {opt.desc}
              </span>
            </div>
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              {opt.count}
            </span>
          </CommandItem>
        );
      })}
    </CommandGroup>
  );
}
