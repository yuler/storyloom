import { memo, useEffect, useState } from "react";
import type { Character } from "@storyloom/shared";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { CommandPaletteContextGroups } from "@/components/command/CommandPaletteContextGroups";
import { CommandPaletteNavigationGroups } from "@/components/command/CommandPaletteNavigationGroups";
import {
  BatchEnqueueSubpage,
  CharactersSubpage,
  palettePageLabel,
  palettePlaceholder,
  ReviewStatusSubpage,
  SwitchSceneSubpage,
  type PalettePage,
} from "@/components/command/CommandPaletteSubpages";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandList,
} from "@/components/ui/command";
import { ShortcutToken } from "@/components/ui/kbd";
import {
  hasBlockingModalDialog,
  readCommandPaletteContext,
  useCommandPaletteOpen,
  type CommandPaletteContextSnapshot,
} from "@/hooks/useCommandPaletteStore";
import {
  clearPendingChord,
  getShortcutHelpOpen,
  requestCloseProjectSwitcher,
  setShortcutHelpOpen,
} from "@/hooks/useShortcutStore";
import type { ProjectWithEpisodes } from "@/lib/api";
import type { EpisodeView } from "@/routes/routes";
import { cn } from "@/lib/utils";

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectWithEpisodes[];
  characters: Character[];
  activeProject: ProjectWithEpisodes | null;
  activeEpisodeId: string | null;
  activeEpisodeView: EpisodeView;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onSelectProject: (projectId: string) => void;
  onSelectEpisodeInView: (
    projectId: string,
    episodeId: string,
    view: EpisodeView
  ) => void;
  onSelectProjectCharacter: (projectId: string, characterId: string) => void;
  onSelectGlobalCharacter: (characterId: string) => void;
  onOpenLobby: () => void;
  onOpenProjectAssets: (projectId: string) => void;
  onOpenProjectSettings: (projectId: string) => void;
  onOpenGlobalCharacters: () => void;
  onOpenUsage: () => void;
  onOpenStorage: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  projects,
  characters,
  activeProject,
  activeEpisodeId,
  activeEpisodeView,
  sidebarCollapsed,
  onToggleSidebar,
  onSelectProject,
  onSelectEpisodeInView,
  onSelectProjectCharacter,
  onSelectGlobalCharacter,
  onOpenLobby,
  onOpenProjectAssets,
  onOpenProjectSettings,
  onOpenGlobalCharacters,
  onOpenUsage,
  onOpenStorage,
}: CommandPaletteProps) {
  const [search, setSearch] = useState("");
  const [pages, setPages] = useState<PalettePage[]>([]);
  const [ctx, setCtx] = useState<CommandPaletteContextSnapshot>(() => ({
    episode: null,
    canvas: null,
    storyboard: null,
    review: null,
    reviewStage: null,
  }));

  useEffect(() => {
    if (open) {
      setCtx(readCommandPaletteContext());
    } else {
      setSearch("");
      setPages([]);
    }
  }, [open]);

  const currentPage = pages[pages.length - 1] ?? null;

  const pushPage = (page: PalettePage) => {
    setPages((prev) => [...prev, page]);
    setSearch("");
  };

  const popPage = () => {
    setPages((prev) => prev.slice(0, -1));
    setSearch("");
  };

  const runAndClose = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  const ep = ctx.episode;
  const review = ep?.view === "review" ? ctx.review : null;

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="快速命令面板"
      description="搜索项目、分集、角色或执行当前视图与工作台命令"
    >
      <Command
        loop
        onKeyDown={(e) => {
          if (e.key === "Backspace" && !search && pages.length > 0) {
            e.preventDefault();
            popPage();
          } else if (e.key === "Escape" && pages.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            popPage();
          }
        }}
      >
        {pages.length > 0 ? (
          <div className="flex items-center gap-1.5 border-b border-border/70 px-2.5 py-1.5 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={popPage}
              className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-foreground transition-colors hover:bg-muted"
            >
              <ArrowLeft className="size-3" />
              <span>返回</span>
            </button>
            {pages.map((page, index) => (
              <span
                key={`${page.kind}-${index}`}
                className="inline-flex items-center gap-1"
              >
                <ChevronRight className="size-3 opacity-50" />
                <span
                  className={cn(
                    index === pages.length - 1
                      ? "font-medium text-foreground"
                      : "text-muted-foreground"
                  )}
                >
                  {palettePageLabel(page)}
                </span>
              </span>
            ))}
          </div>
        ) : null}

        <CommandInput
          value={search}
          onValueChange={setSearch}
          placeholder={palettePlaceholder(currentPage)}
          autoFocus
        />

        <CommandList className="min-h-80 max-h-[min(68vh,34rem)] py-1">
          <CommandEmpty className="py-8 text-center text-xs text-muted-foreground">
            没有匹配的项目、分集或命令
          </CommandEmpty>

          {currentPage === null ? (
            <>
              <CommandPaletteContextGroups
                ctx={ctx}
                onPushPage={pushPage}
                onRunAndClose={runAndClose}
              />
              <CommandPaletteNavigationGroups
                search={search}
                projects={projects}
                characters={characters}
                activeProject={activeProject}
                activeEpisodeId={activeEpisodeId}
                activeEpisodeView={activeEpisodeView}
                sidebarCollapsed={sidebarCollapsed}
                onToggleSidebar={onToggleSidebar}
                onSelectProject={onSelectProject}
                onSelectEpisodeInView={onSelectEpisodeInView}
                onOpenLobby={onOpenLobby}
                onOpenProjectAssets={onOpenProjectAssets}
                onOpenProjectSettings={onOpenProjectSettings}
                onOpenGlobalCharacters={onOpenGlobalCharacters}
                onOpenUsage={onOpenUsage}
                onOpenStorage={onOpenStorage}
                onPushPage={pushPage}
                onRunAndClose={runAndClose}
              />
            </>
          ) : null}

          {currentPage?.kind === "switch-scene" && ep ? (
            <SwitchSceneSubpage episode={ep} onRunAndClose={runAndClose} />
          ) : null}

          {currentPage?.kind === "characters" ? (
            <CharactersSubpage
              activeProject={activeProject}
              characters={characters}
              onSelectProjectCharacter={onSelectProjectCharacter}
              onSelectGlobalCharacter={onSelectGlobalCharacter}
              onRunAndClose={runAndClose}
            />
          ) : null}

          {currentPage?.kind === "review-status" && review ? (
            <ReviewStatusSubpage review={review} onRunAndClose={runAndClose} />
          ) : null}

          {currentPage?.kind === "batch-enqueue" && ep ? (
            <BatchEnqueueSubpage episode={ep} onRunAndClose={runAndClose} />
          ) : null}
        </CommandList>

        <div className="flex items-center justify-between gap-3 border-t border-border/70 bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1">
              <ShortcutToken token="arrowup" />
              <ShortcutToken token="arrowdown" />
              <span>选择</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <ShortcutToken token="enter" />
              <span>执行</span>
            </span>
            {pages.length > 0 ? (
              <span className="inline-flex items-center gap-1">
                <ShortcutToken token="backspace" />
                <span>返回</span>
              </span>
            ) : null}
          </div>
          <span className="inline-flex items-center gap-1">
            <ShortcutToken token="esc" />
            <span>{pages.length > 0 ? "上一级" : "关闭"}</span>
          </span>
        </div>
      </Command>
    </CommandDialog>
  );
}

export type CommandPaletteControllerProps = Omit<
  CommandPaletteProps,
  "open" | "onOpenChange"
>;

/** Self-contained ⌘K / Ctrl+K capture listener + dialog controller (zero WorkspaceLayout re-renders). */
export const CommandPaletteController = memo(function CommandPaletteController(
  props: CommandPaletteControllerProps
) {
  const [open, setOpen] = useCommandPaletteOpen();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k"
      ) {
        if (open) {
          event.preventDefault();
          setOpen(false);
          return;
        }
        if (hasBlockingModalDialog()) {
          return;
        }
        event.preventDefault();
        clearPendingChord();
        if (getShortcutHelpOpen()) {
          setShortcutHelpOpen(false);
        }
        requestCloseProjectSwitcher();
        setOpen(true);
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, setOpen]);

  return <CommandPalette {...props} open={open} onOpenChange={setOpen} />;
});
